import type { ReactNode } from 'react';

export type NodeAddr = string;
export type ActivationIdx = number;
export type MessageId = string;

export interface SendCtx<Msg> {
  self: NodeAddr;
  sendMessage: (to: NodeAddr, msg: Msg) => void;
  log: (message: string) => void;
}

export interface NodeType<State, Msg> {
  name: string;
  initialState: (addr: NodeAddr) => State;
  autonomousActions?: Record<string, (state: State, ctx: SendCtx<Msg>) => void>;
  handleMessage: (
    state: State,
    from: NodeAddr,
    msg: Msg,
    ctx: SendCtx<Msg>,
  ) => void;
  renderState?: (state: State) => ReactNode;
}

export type Trigger =
  | { kind: 'action'; node: NodeAddr; actionName: string }
  | { kind: 'receive'; messageId: MessageId };

export type Effect =
  | { kind: 'log'; message: string }
  | { kind: 'send'; messageId: MessageId };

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

export type Step = Trigger | { kind: 'drop'; messageId: MessageId };

export type Schedule = Step[];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyNodeType<Msg> = NodeType<any, Msg>;

export interface NodeInstance<Msg> {
  addr: NodeAddr;
  type: AnyNodeType<Msg>;
  state: unknown;
}
