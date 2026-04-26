import type { ReactNode } from 'react';

export type NodeAddr = string;
export type ActivationIdx = number;
export type MessageId = string;
export type TimerId = string;

export interface NodeCtx<Msg, Tmr> {
  self: NodeAddr;
  sendMessage: (to: NodeAddr, msg: Msg) => void;
  setTimer: (timer: Tmr) => void;
  log: (message: string) => void;
}

export abstract class Node<Msg, Tmr = unknown> {
  addr: NodeAddr;
  /** @internal — set by the engine for the duration of a handler call */
  _ctx?: NodeCtx<Msg, Tmr>;

  constructor(addr: NodeAddr) {
    this.addr = addr;
  }

  protected get self(): NodeAddr {
    return this.addr;
  }

  protected sendMessage(to: NodeAddr, msg: Msg): void {
    this._ctx!.sendMessage(to, msg);
  }

  protected setTimer(timer: Tmr): void {
    this._ctx!.setTimer(timer);
  }

  protected log(message: string): void {
    this._ctx!.log(message);
  }

  init?(): void;
  abstract handleMessage(from: NodeAddr, msg: Msg): void;

  onTimer?(timer: Tmr): void;
  renderState?(): ReactNode;
  renderTimer?(timer: Tmr): string;

  snapshot(): object {
    const { addr, _ctx, ...data } = this;
    void addr;
    void _ctx;
    return structuredClone(data);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyNode<Msg> = Node<Msg, any>;

export type Trigger =
  | { type: 'init'; node: NodeAddr }
  | { type: 'action'; node: NodeAddr; actionName: string }
  | { type: 'receive'; messageId: MessageId }
  | { type: 'timer'; timerId: TimerId };

export type Effect =
  | { type: 'log'; message: string }
  | { type: 'send'; messageId: MessageId }
  | { type: 'timer'; timerId: TimerId };

export interface Activation {
  trigger: Trigger;
  effects: Effect[];
  stateBefore: unknown;
  stateAfter: unknown;
}

export interface MessageRecord<Msg> {
  id: MessageId;
  from: NodeAddr;
  to: NodeAddr;
  msg: Msg;
}

export interface TimerRecord {
  id: TimerId;
  node: NodeAddr;
  timer: unknown;
}

export type Step =
  | Exclude<Trigger, { type: 'init' }>
  | { type: 'drop'; messageId: MessageId };

export type Schedule = Step[];
