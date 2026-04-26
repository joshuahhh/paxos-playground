import { assertNever } from '../../utils';
import { createSimulation, node, type Simulation } from '../engine';
import type { NodeAddr, NodeType } from '../types';

// # Types

// To keep things simple: every command will just append a string to
// a log and return the log. That's the "free" state machine; lol.

type AMOCommand = {
  seqNum: number;
  client: NodeAddr;
  text: string;
};

type AMOResult = {
  seqNum: number;
  state: string[];
};

type AMOApp = {
  state: string[];
  latestResultByClient: { [client: NodeAddr]: AMOResult };
};

function executeAMOApp(app: AMOApp, command: AMOCommand): AMOResult {
  const latestResult = app.latestResultByClient[command.client];
  if (latestResult && latestResult.seqNum >= command.seqNum) {
    return latestResult;
  } else {
    app.state.push(command.text);
    const result: AMOResult = { seqNum: command.seqNum, state: app.state };
    app.latestResultByClient[command.client] = result;
    return result;
  }
}

function renderAMOAppState(state: string[]): string {
  return `[${state.join(', ')}]`;
}

// # Messages

export type PBMsg =
  | { tag: 'request'; command: AMOCommand }
  | { tag: 'response'; result: AMOResult };

// # Client

type ClientState = {
  server: NodeAddr;
  status:
    | { tag: 'idle'; nextSeqNum: number }
    | { tag: 'pending'; command: AMOCommand };
};

type ClientTimer = {
  tag: 'retryRequest';
  seqNum: number;
};

const clientNode: NodeType<ClientState, PBMsg, ClientTimer> = {
  name: 'client',
  initialState: () => ({
    server: null as unknown as NodeAddr,
    status: {
      tag: 'idle',
      nextSeqNum: 0,
    },
  }),
  autonomousActions: {
    makeRequest: (state, ctx) => {
      if (!state.server) {
        ctx.log(`No server to send request to`);
        return;
      }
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
    }
  },
  renderTimer: (timer) => {
    if (timer.tag === 'retryRequest') {
      return `retryRequest(${timer.seqNum})`;
    } else assertNever(timer.tag);
  },
};

// # Server

type ServerState = {
  app: AMOApp;
};

const serverNode: NodeType<ServerState, PBMsg> = {
  name: 'acceptor',
  initialState: () => ({
    app: {
      state: [],
      latestResultByClient: {},
    },
  }),
  handleMessage: (state, from, msg, ctx) => {
    if (msg.tag === 'request') {
      const result = executeAMOApp(state.app, msg.command);
      ctx.sendMessage(from, { tag: 'response', result });
    } else {
      ctx.log('Ignore: Unexpected message');
    }
  },
  renderState: (s) => (
    <>
      State: [{s.app.state.join(', ')}]
      <br />
      Latest results:
      <ul>
        {Object.entries(s.app.latestResultByClient).map(([client, result]) => (
          <li key={client}>
            {client}: {renderAMOAppState(result.state)}
          </li>
        ))}
        {Object.keys(s.app.latestResultByClient).length === 0 && (
          <li>[nothing yet]</li>
        )}
      </ul>
      {/* HA#: {s.highestProposalAccepted?.proposalNumber ?? -1}
      <br />
      : {s.highestProposalAccepted?.value ?? 'null'} */}
    </>
  ),
};

// # Sim

const renderMessage = (m: PBMsg): string => {
  if (m.tag === 'request') {
    return `request(${m.command.seqNum}, ${m.command.text})`;
  } else if (m.tag === 'response') {
    return `response(${m.result.seqNum}, ${renderAMOAppState(m.result.state)})`;
  } else {
    assertNever(m);
  }
};

export function createRPCSim(): Simulation<PBMsg> {
  return createSimulation<PBMsg>({
    nodes: [
      node('C1', clientNode, { server: 'S' }),
      node('S', serverNode),
      node('C2', clientNode, { server: 'S' }),
    ],
    renderMessage,
  });
}
