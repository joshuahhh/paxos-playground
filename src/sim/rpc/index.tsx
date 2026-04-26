import { assertNever } from '../../utils';
import { createSimulation, type Simulation } from '../engine';
import { Node, type NodeAddr } from '../types';
import {
  executeAMOApp,
  renderAMOAppState,
  type AMOApp,
  type AMOCommand,
  type AMOResult,
} from './amo';

// # Messages

export type PBMsg =
  | { type: 'request'; command: AMOCommand }
  | { type: 'response'; result: AMOResult };

// # Client

type ClientTimer = {
  type: 'retryRequest';
  seqNum: number;
};

class Client extends Node<PBMsg, ClientTimer> {
  status:
    | { type: 'idle'; nextSeqNum: number }
    | { type: 'pending'; command: AMOCommand } = {
    type: 'idle',
    nextSeqNum: 0,
  };

  constructor(
    addr: NodeAddr,
    readonly server: NodeAddr,
  ) {
    super(addr);
  }

  doMakeRequest() {
    if (!this.server) {
      this.log(`No server to send request to`);
      return;
    }
    if (this.status.type === 'pending') {
      this.log(`Request already outstanding; I can't make another`);
      return;
    }

    const command = {
      client: this.self,
      seqNum: this.status.nextSeqNum,
      text: `${this.self}-${this.status.nextSeqNum}`,
    };
    this.status = { type: 'pending', command };
    this.sendMessage(this.server, { type: 'request', command });
    this.setTimer({ type: 'retryRequest', seqNum: command.seqNum });
  }

  handleMessage(_from: NodeAddr, msg: PBMsg) {
    if (msg.type === 'response') {
      if (this.status.type === 'idle') {
        this.log('Ignore: No command pending');
      } else if (this.status.type === 'pending') {
        if (this.status.command.seqNum === msg.result.seqNum) {
          this.log('Result: ' + msg.result.state.join(', '));
          this.status = { type: 'idle', nextSeqNum: msg.result.seqNum + 1 };
        } else {
          this.log('Ignore: Wrong sequence number');
        }
      }
    } else {
      this.log('Ignore: Unexpected message');
    }
  }

  onTimer(timer: ClientTimer) {
    if (timer.type === 'retryRequest') {
      if (this.status.type !== 'pending') {
        this.log('Ignore: No command pending');
      } else if (this.status.command.seqNum !== timer.seqNum) {
        this.log('Ignore: Wrong sequence number');
      } else {
        this.log('Retrying request');
        this.sendMessage(this.server, {
          type: 'request',
          command: this.status.command,
        });
        this.setTimer({
          type: 'retryRequest',
          seqNum: this.status.command.seqNum,
        });
      }
    }
  }

  renderTimer(timer: ClientTimer): string {
    if (timer.type === 'retryRequest') {
      return `retryRequest(${timer.seqNum})`;
    } else assertNever(timer.type);
  }
}

// # Server

class Server extends Node<PBMsg> {
  app: AMOApp = { state: [], latestResultByClient: {} };

  handleMessage(from: NodeAddr, msg: PBMsg) {
    if (msg.type === 'request') {
      const result = executeAMOApp(this.app, msg.command);
      this.sendMessage(from, { type: 'response', result });
    } else {
      this.log('Ignore: Unexpected message');
    }
  }

  renderState() {
    return (
      <>
        State: [{this.app.state.join(', ')}]
        <br />
        Latest results:
        <ul>
          {Object.entries(this.app.latestResultByClient).map(
            ([client, result]) => (
              <li key={client}>
                {client}: {renderAMOAppState(result.state)}
              </li>
            ),
          )}
          {Object.keys(this.app.latestResultByClient).length === 0 && (
            <li>[nothing yet]</li>
          )}
        </ul>
      </>
    );
  }
}

// # Sim

const renderMessage = (m: PBMsg): string => {
  if (m.type === 'request') {
    return `request(${m.command.seqNum}, ${m.command.text})`;
  } else if (m.type === 'response') {
    return `response(${m.result.seqNum}, ${renderAMOAppState(m.result.state)})`;
  } else {
    assertNever(m);
  }
};

export function createRPCSim(): Simulation<PBMsg> {
  return createSimulation<PBMsg>({
    nodes: [new Client('C1', 'S'), new Server('S'), new Client('C2', 'S')],
    renderMessage,
  });
}
