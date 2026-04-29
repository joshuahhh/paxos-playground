import _ from 'lodash';
import { assert, assertDefined, assertNever } from '../../utils';
import { createSimulation, type Simulation } from '../engine';
import {
  executeAMOApp,
  newAMOApp,
  renderAMOApp,
  renderAMOCommand,
  renderAMOResult,
  type AMOApp,
  type AMOCommand,
  type AMOResult,
} from '../rpc/amo';
import { Node, type NodeAddr } from '../types';

// # Messages

type View = {
  viewNum: number;
  primary: NodeAddr;
  backup: NodeAddr | null;
};
type ViewWithBackup = View & { backup: NodeAddr };

function hasBackup(view: View): view is ViewWithBackup {
  return view.backup !== null;
}

function renderView(view: View | null) {
  if (!view) return 'null';
  return `View(${view.viewNum}, ${view.primary}, ${view.backup ?? 'null'})`;
}

export type PBMsg =
  // view-server messages
  | { type: 'ping'; viewNum: number | null }
  | { type: 'getView' }
  | { type: 'viewReply'; view: View }
  // client-primary messages
  | { type: 'request'; command: AMOCommand }
  | { type: 'response'; result: AMOResult }
  // primary-secondary messages
  | { type: 'stateTransfer'; viewNum: number; app: AMOApp }
  | { type: 'stateTransferAck'; viewNum: number }
  | { type: 'forward'; command: AMOCommand }
  | { type: 'forwardAck'; command: AMOCommand };

// # View server

type ViewServerTimer = { type: 'pingCheck' };

class ViewServer extends Node<PBMsg, ViewServerTimer> {
  view: View | null = null;
  // we start true, which means we're ready to accept a new view
  acknowledged: boolean = true;
  pingedLately: Set<NodeAddr> = new Set();

  init() {
    this.setTimer({ type: 'pingCheck' });
  }

  handleMessage(from: NodeAddr, msg: PBMsg) {
    switch (msg.type) {
      case 'ping': {
        this.pingedLately.add(from);
        if (from === this.view?.primary && msg.viewNum === this.view?.viewNum) {
          this.acknowledged = true;
          this.log(`Primary acknowledged`);
        }

        if (this.view === null) {
          // special case: first view!
          this.maybeUpdateView(from, null);
        } else if (this.view.backup === null) {
          const backup = this.getVolunteer();
          if (backup) {
            this.maybeUpdateView(this.view.primary, backup);
          }
        }

        if (this.view) {
          this.sendMessage(from, { type: 'viewReply', view: this.view });
        }
        return;
      }
      case 'getView': {
        if (this.view) {
          this.sendMessage(from, { type: 'viewReply', view: this.view });
        }
        return;
      }
      default:
        this.log(`Ignore: unexpected msg`);
    }
  }

  onTimer(timer: ViewServerTimer) {
    if (timer.type === 'pingCheck') {
      if (!this.view) {
        this.log('No view established yet');
      } else {
        const { primary, backup } = this.view;
        if (!this.pingedLately.has(primary)) {
          this.log('Primary is not responding');
          if (backup) {
            this.maybeUpdateView(backup, this.getVolunteer());
          } else {
            this.log('Failed without a backup; will hope for the best');
          }
        } else if (backup && !this.pingedLately.has(backup)) {
          this.log('Backup is not responding');
          this.maybeUpdateView(primary, this.getVolunteer());
        }
      }

      this.setTimer(timer);
      this.pingedLately.clear();
    } else assertNever(timer.type);
  }

  renderTimer(timer: ViewServerTimer): string {
    if (timer.type === 'pingCheck') {
      return `pingCheck`;
    } else assertNever(timer.type);
  }

  // Utils

  viewNum() {
    return this.view?.viewNum;
  }

  primary() {
    return this.view?.primary;
  }

  backup() {
    return this.view?.backup;
  }

  maybeUpdateView(primary: NodeAddr, backup: NodeAddr | null) {
    const newView: View = {
      viewNum: this.view ? this.view.viewNum + 1 : 0,
      primary,
      backup,
    };
    if (this.acknowledged) {
      this.view = newView;
      if (newView.backup) {
        this.acknowledged = false;
      }
      this.log(`set view to ${renderView(newView)}`);
    } else {
      this.log(
        `can't update view to ${renderView(newView)}; old view not acknowledged`,
      );
    }
  }

  getVolunteer() {
    return (
      [...this.pingedLately].find(
        (addr) => addr !== this.primary() && addr !== this.backup(),
      ) ?? null
    );
  }
}

// # Client

type ClientTimer =
  | { type: 'retryRequest'; seqNum: number }
  | { type: 'getView' };

class Client extends Node<PBMsg, ClientTimer> {
  view: View | null = null;
  status:
    | { type: 'idle'; nextSeqNum: number }
    | { type: 'pending'; command: AMOCommand } = {
    type: 'idle',
    nextSeqNum: 0,
  };

  constructor(
    addr: NodeAddr,
    readonly viewServer: NodeAddr,
  ) {
    super(addr);
  }

  init() {
    this.setTimer({ type: 'getView' });
  }

  doMakeRequest() {
    if (this.status.type === 'pending') {
      this.log(`Request already outstanding; I can't make another`);
      return;
    }

    if (!this.view) {
      this.log('No view available');
      return;
    }

    const command = {
      client: this.self,
      seqNum: this.status.nextSeqNum,
      text: `${this.self}-${this.status.nextSeqNum}`,
    };
    this.status = { type: 'pending', command };
    this.sendMessage(this.view.primary, { type: 'request', command });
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
    } else if (msg.type === 'viewReply') {
      if (msg.view.viewNum > (this.view?.viewNum ?? -Infinity)) {
        this.view = msg.view;
        this.log(`Updated view to ${renderView(this.view)}`);
      } else {
        this.log(`Ignore: Old view`);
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
      } else if (!this.view) {
        this.log('Ignore: No view available');
      } else {
        this.log('Retrying request');
        this.sendMessage(this.view.primary, {
          type: 'request',
          command: this.status.command,
        });
        this.setTimer(timer);
      }
    } else if (timer.type === 'getView') {
      this.sendMessage(this.viewServer, { type: 'getView' });
      this.setTimer(timer);
    } else assertNever(timer);
  }

  renderTimer(timer: ClientTimer): string {
    if (timer.type === 'retryRequest') {
      return `retryRequest(${timer.seqNum})`;
    } else if (timer.type === 'getView') {
      return `getView`;
    } else assertNever(timer);
  }
}

// # Server

type ServerTimer = { type: 'ping' } | { type: 'retryStateTransfer' };

type ServerState =
  | { type: 'idle'; view: View | null; app: null }
  | { type: 'primary-without-backup'; view: View; app: AMOApp }
  | { type: 'primary-pre-state-transfer'; view: ViewWithBackup; app: AMOApp }
  | {
      type: 'primary-post-state-transfer';
      view: ViewWithBackup;
      app: AMOApp;
      pendingForward: AMOCommand | null;
    }
  | { type: 'backup-pre-state-transfer'; view: ViewWithBackup; app: null }
  | { type: 'backup-post-state-transfer'; view: ViewWithBackup; app: AMOApp };

class Server extends Node<PBMsg, ServerTimer> {
  state: ServerState = { type: 'idle', view: null, app: null };

  constructor(
    addr: NodeAddr,
    readonly viewServer: NodeAddr,
  ) {
    super(addr);
  }

  init(): void {
    this.setTimer({ type: 'ping' });
  }

  transitionIntoState(newState: ServerState) {
    this.log(`Transitioning to state: ${newState.type}`);
    this.state = newState;

    // now state-specific init code...
    switch (this.state.type) {
      case 'primary-pre-state-transfer':
        // this onTimer is where state transfer lives
        this.onTimer({ type: 'retryStateTransfer' });
        break;
      default:
      // do nothing
    }
  }

  handleMessage(from: NodeAddr, msg: PBMsg): void {
    switch (msg.type) {
      case 'viewReply':
        if (this.state.view && msg.view.viewNum <= this.state.view.viewNum) {
          this.log('Ignore: Old view');
          return;
        }

        // It's a new view! Accept it, and transition state accordingly.

        if (msg.view.primary === this.addr) {
          //  we are the primary!
          const app =
            msg.view.viewNum === 0
              ? newAMOApp() // special case: first primary
              : assertDefined(this.state.app);

          if (hasBackup(msg.view)) {
            this.transitionIntoState({
              type: 'primary-pre-state-transfer',
              view: msg.view,
              app,
            });
          } else {
            this.transitionIntoState({
              type: 'primary-without-backup',
              view: msg.view,
              app,
            });
          }
        } else if (msg.view.backup === this.addr) {
          assert(hasBackup(msg.view));
          this.transitionIntoState({
            type: 'backup-pre-state-transfer',
            view: msg.view,
            app: null,
          });
        } else {
          this.transitionIntoState({
            type: 'idle',
            view: msg.view,
            app: null,
          });
        }
        return;
      case 'request': {
        switch (this.state.type) {
          case 'primary-without-backup': {
            const result = executeAMOApp(this.state.app, msg.command);
            this.sendMessage(from, { type: 'response', result });
            return;
          }
          case 'primary-post-state-transfer': {
            if (!this.state.pendingForward) {
              this.state.pendingForward = msg.command;
            }
            if (_.isEqual(this.state.pendingForward, msg.command)) {
              this.sendMessage(this.state.view.backup, {
                type: 'forward',
                command: msg.command,
              });
            }
            return;
          }
          default: {
            this.log(`Ignore: in state ${this.state.type}`);
            return;
          }
        }
      }
      case 'stateTransfer': {
        switch (this.state.type) {
          case 'backup-pre-state-transfer': {
            this.transitionIntoState({
              type: 'backup-post-state-transfer',
              view: this.state.view,
              app: msg.app,
            });
            this.sendMessage(from, {
              type: 'stateTransferAck',
              viewNum: this.state.view.viewNum,
            });
            return;
          }
          case 'backup-post-state-transfer': {
            this.sendMessage(from, {
              type: 'stateTransferAck',
              viewNum: this.state.view.viewNum,
            });
            return;
          }
          default: {
            this.log(`Ignore: in state ${this.state.type}`);
            return;
          }
        }
      }
      case 'stateTransferAck': {
        if (this.state.type === 'primary-pre-state-transfer') {
          this.transitionIntoState({
            type: 'primary-post-state-transfer',
            view: this.state.view,
            app: this.state.app,
            pendingForward: null,
          });
        }
        return;
      }
      case 'forward': {
        if (this.state.type === 'backup-post-state-transfer') {
          executeAMOApp(this.state.app, msg.command);
          this.sendMessage(from, { type: 'forwardAck', command: msg.command });
        }
        return;
      }
      case 'forwardAck': {
        if (this.state.type === 'primary-post-state-transfer') {
          if (
            from === this.state.view.backup &&
            this.state.pendingForward !== null &&
            _.isEqual(this.state.pendingForward, msg.command)
          ) {
            const result = executeAMOApp(this.state.app, msg.command);
            this.sendMessage(msg.command.client, { type: 'response', result });
            this.state.pendingForward = null;
          }
        }
        return;
      }
      default: {
        this.log(`Ignore msg type ${msg.type}`);
      }
    }
  }

  onTimer(timer: ServerTimer): void {
    switch (timer.type) {
      case 'ping':
        this.sendMessage(this.viewServer, {
          type: 'ping',
          viewNum:
            this.state.type === 'primary-pre-state-transfer'
              ? null // Reporting the view would be taken as confirmation of state transfer; don't do it!
              : (this.state.view?.viewNum ?? null),
        });
        this.setTimer(timer);
        return;
      case 'retryStateTransfer':
        if (this.state.type === 'primary-pre-state-transfer') {
          this.sendMessage(this.state.view.backup, {
            type: 'stateTransfer',
            viewNum: this.state.view.viewNum,
            app: this.state.app,
          });
          this.setTimer({ type: 'retryStateTransfer' });
        }
        return;
      default:
        assertNever(timer);
    }
  }

  renderTimer(timer: ServerTimer) {
    switch (timer.type) {
      case 'ping':
        return `ping`;
      case 'retryStateTransfer':
        return `retryStateTransfer`;
      default:
        assertNever(timer);
    }
  }
}

// # Sim

const renderMessage = (m: PBMsg): string => {
  switch (m.type) {
    case 'ping':
      return `ping(${m.viewNum})`;
    case 'getView':
      return `getView`;
    case 'viewReply':
      return `viewReply(${renderView(m.view)})`;
    case 'request':
      return `request(${renderAMOCommand(m.command)})`;
    case 'response':
      return `response(${renderAMOResult(m.result)})`;
    case 'stateTransfer':
      return `stateTransfer(${m.viewNum}, ${renderAMOApp(m.app)})`;
    case 'stateTransferAck':
      return `stateTransferAck(${m.viewNum})`;
    case 'forward':
      return `forward(${renderAMOCommand(m.command)})`;
    case 'forwardAck':
      return `forwardAck(${renderAMOCommand(m.command)})`;
  }

  return `idk this one`;
};

export function createPrimaryBackupSim(): Simulation<PBMsg> {
  return createSimulation<PBMsg>({
    nodes: [
      new Client('C1', 'V'),
      new Client('C2', 'V'),
      new Server('S1', 'V'),
      new Server('S2', 'V'),
      new Server('S3', 'V'),
      new ViewServer('V'),
    ],
    renderMessage,
  });
}
