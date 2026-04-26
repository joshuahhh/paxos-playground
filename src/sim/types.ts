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

export interface NodeType<State, Msg, Tmr = unknown> {
  name: string;
  initialState: (addr: NodeAddr) => State;
  autonomousActions?: Record<
    string,
    (state: State, ctx: NodeCtx<Msg, Tmr>) => void
  >;
  handleMessage: (
    state: State,
    from: NodeAddr,
    msg: Msg,
    ctx: NodeCtx<Msg, Tmr>,
  ) => void;
  onTimer?: (state: State, tmr: Tmr, ctx: NodeCtx<Msg, Tmr>) => void;
  renderState?: (state: State) => ReactNode;
  renderTimer?: (timer: Tmr) => string;
}

export type Trigger =
  | { kind: 'action'; node: NodeAddr; actionName: string }
  | { kind: 'receive'; messageId: MessageId }
  | { kind: 'timer'; timerId: TimerId };

export type Effect =
  | { kind: 'log'; message: string }
  | { kind: 'send'; messageId: MessageId }
  | { kind: 'timer'; timerId: TimerId };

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

export type Step = Trigger | { kind: 'drop'; messageId: MessageId };

export type Schedule = Step[];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyNodeType<Msg> = NodeType<any, Msg, any>;

export interface NodeInstance<Msg> {
  addr: NodeAddr;
  type: AnyNodeType<Msg>;
  state: unknown;
}
