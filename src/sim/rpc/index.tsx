import { assertNever } from '../../utils';
import { createSimulation, type Simulation } from '../engine';
import { Node, type NodeAddr } from '../types';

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

type ClientTimer = {
  tag: 'retryRequest';
  seqNum: number;
};

class Client extends Node<PBMsg, ClientTimer> {
  status:
    | { tag: 'idle'; nextSeqNum: number }
    | { tag: 'pending'; command: AMOCommand } = { tag: 'idle', nextSeqNum: 0 };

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
    if (this.status.tag === 'pending') {
      this.log(`Request already outstanding; I can't make another`);
      return;
    }

    const command = {
      client: this.self,
      seqNum: this.status.nextSeqNum,
      text: `${this.self}-${this.status.nextSeqNum}`,
    };
    this.status = { tag: 'pending', command };
    this.sendMessage(this.server, { tag: 'request', command });
    this.setTimer({ tag: 'retryRequest', seqNum: command.seqNum });
  }

  handleMessage(_from: NodeAddr, msg: PBMsg) {
    if (msg.tag === 'response') {
      if (this.status.tag === 'idle') {
        this.log('Ignore: No command pending');
      } else if (this.status.tag === 'pending') {
        if (this.status.command.seqNum === msg.result.seqNum) {
          this.log('Result: ' + msg.result.state.join(', '));
          this.status = { tag: 'idle', nextSeqNum: msg.result.seqNum + 1 };
        } else {
          this.log('Ignore: Wrong sequence number');
        }
      }
    } else {
      this.log('Ignore: Unexpected message');
    }
  }

  onTimer(timer: ClientTimer) {
    if (timer.tag === 'retryRequest') {
      if (this.status.tag !== 'pending') {
        this.log('Ignore: No command pending');
      } else if (this.status.command.seqNum !== timer.seqNum) {
        this.log('Ignore: Wrong sequence number');
      } else {
        this.log('Retrying request');
        this.sendMessage(this.server, {
          tag: 'request',
          command: this.status.command,
        });
        this.setTimer({
          tag: 'retryRequest',
          seqNum: this.status.command.seqNum,
        });
      }
    }
  }

  renderTimer(timer: ClientTimer): string {
    if (timer.tag === 'retryRequest') {
      return `retryRequest(${timer.seqNum})`;
    } else assertNever(timer.tag);
  }
}

// # Server

class Server extends Node<PBMsg> {
  app: AMOApp = { state: [], latestResultByClient: {} };

  handleMessage(from: NodeAddr, msg: PBMsg) {
    if (msg.tag === 'request') {
      const result = executeAMOApp(this.app, msg.command);
      this.sendMessage(from, { tag: 'response', result });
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
    nodes: [new Client('C1', 'S'), new Server('S'), new Client('C2', 'S')],
    renderMessage,
  });
}
