import type { NodeAddr } from '../types';

// To keep things simple: every command will just append a string to
// a log and return the log. That's the "free" state machine; lol.

export type AMOCommand = {
  seqNum: number;
  client: NodeAddr;
  text: string;
};

export type AMOResult = {
  seqNum: number;
  state: string[];
};

export type AMOApp = {
  state: string[];
  latestResultByClient: { [client: NodeAddr]: AMOResult };
};

export function executeAMOApp(app: AMOApp, command: AMOCommand): AMOResult {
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

export function renderAMOAppState(state: string[]): string {
  return `[${state.join(', ')}]`;
}
