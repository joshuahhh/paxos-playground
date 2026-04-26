import { assertNever } from '../../utils';
import { createSimulation, node, type Simulation } from '../engine';
import type { AMOApp, AMOCommand, AMOResult } from '../rpc/amo';
import type { NodeAddr, NodeType } from '../types';

// # Messages

type View = {
  viewNum: number;
  primary: NodeAddr;
  backup: NodeAddr | null;
};

export type PBMsg =
  // view-server messages
  | { tag: 'ping'; viewNum: number | null }
  | { tag: 'getView' }
  | { tag: 'viewReply'; view: View | null }
  // client-primary messages
  | { tag: 'request'; command: AMOCommand }
  | { tag: 'response'; result: AMOResult }
  // primary-secondary messages
  | { tag: 'stateTransfer'; viewNum: number; app: AMOApp }
  | { tag: 'stateTransferAck'; viewNum: number }
  | { tag: 'forward'; command: AMOCommand }
  | { tag: 'forwardAct'; command: AMOCommand };

// # View server

type ViewServerState = {
  view: View | null;
  acknowledged: boolean;
  pingedLately: Set<NodeAddr>;
};

type ViewServerTimer = { tag: 'pingCheck' };

const viewServerNode: NodeType<ViewServerState, PBMsg, ViewServerTimer> = {
  name: 'viewServer',
  initialState: () => ({
    view: null,
    acknowledged: true, // we start true, which means we're ready to accept a new view
    pingedLately: new Set<NodeAddr>(),
  }),
  init: (state, ctx) => {
    ctx.setTimer({ tag: 'pingCheck' });
  },
  handleMessage: (state, from, msg, ctx) => {
    if (msg.tag === 'ping') {
      state.pingedLately.add(from);
      if (from === state.view?.primary && msg.viewNum === state.view?.viewNum) {
        state.acknowledged = true;
      }

      if (state.view === null) {
        // special case: first view!
        state.view = { viewNum: 0, primary: from, backup: null };
      } else if (state.view.backup === null) {
        const volunteer = [...state.pingedLately].find(
          (addr) => addr !== state.view!.primary,
        );
        if (volunteer) {
          state.view = { ...state.view, backup: volunteer };
        }
      }
    } else {
      ctx.log('Ignored');
      return;
    }
  },
  onTimer: (state, timer, ctx) => {
    if (timer.tag === 'pingCheck') {
      // Handle ping check timer
    } else assertNever(timer.tag);
  },
};

// # Client

type ClientState = {
  viewServer: NodeAddr;
  view: View | null;
  status:
    | { tag: 'idle'; nextSeqNum: number }
    | { tag: 'pending'; command: AMOCommand };
};

type ClientTimer = { tag: 'retryRequest'; seqNum: number } | { tag: 'getView' };

const clientNode: NodeType<ClientState, PBMsg, ClientTimer> = {
  name: 'client',
  initialState: () => ({
    viewServer: null as unknown as NodeAddr,
    view: null,
    status: {
      tag: 'idle',
      nextSeqNum: 0,
    },
  }),
  autonomousActions: {
    makeRequest: (state, ctx) => {
      if (state.status.tag === 'pending') {
        ctx.log(`Request already outstanding; I can't make another`);
        return;
      }

      const command = {
        client: ctx.self,
        seqNum: state.status.nextSeqNum,
        text: `${ctx.self}-${state.status.nextSeqNum}`,
      };
      state.status = { tag: 'pending', command };
      ctx.sendMessage(state.server, { tag: 'request', command });
      ctx.setTimer({ tag: 'retryRequest', seqNum: command.seqNum });
    },
  },
  handleMessage: (state, _from, msg, ctx) => {
    if (msg.tag === 'response') {
      if (state.status.tag === 'idle') {
        ctx.log('Ignore: No command pending');
      } else if (state.status.tag === 'pending') {
        if (state.status.command.seqNum === msg.result.seqNum) {
          ctx.log('Result: ' + msg.result.state.join(', '));
          state.status = { tag: 'idle', nextSeqNum: msg.result.seqNum + 1 };
        } else {
          ctx.log('Ignore: Wrong sequence number');
        }
      }
    } else {
      ctx.log('Ignore: Unexpected message');
    }
  },
  onTimer: (state, timer, ctx) => {
    if (timer.tag === 'retryRequest') {
      if (state.status.tag !== 'pending') {
        ctx.log('Ignore: No command pending');
      } else if (state.status.command.seqNum !== timer.seqNum) {
        ctx.log('Ignore: Wrong sequence number');
      } else {
        ctx.log('Retrying request');
        ctx.sendMessage(state.server, {
          tag: 'request',
          command: state.status.command,
        });
        ctx.setTimer({
          tag: 'retryRequest',
          seqNum: state.status.command.seqNum,
        });
      }
    } else if (timer.tag === 'getView') {
      ctx.sendMessage(state.server, { tag: 'getView' });
      ctx.setTimer(timer);
    } else {
      assertNever(timer);
    }
  },
  renderTimer: (timer) => {
    if (timer.tag === 'retryRequest') {
      return `retryRequest(${timer.seqNum})`;
    } else if (timer.tag === 'getView') {
      return `getView`;
    } else assertNever(timer);
  },
};

// # Sim

const renderMessage = (m: PBMsg): string => {
  if (m.tag === 'getView') {
    return `getView`;
  } else {
    return `idk this one`;
  }
};

export function createPrimaryBackupSim(): Simulation<PBMsg> {
  return createSimulation<PBMsg>({
    nodes: [
      node('C1', clientNode, { viewServer: 'V' }),
      node('V', viewServerNode, {
        acceptors: ['A1', 'A2', 'A3'],
        proposalNumbers: [2, 4, 6],
      }),
    ],
    renderMessage,
  });
}
