import type { ReactNode } from 'react';

export type NodeAddr = string;
export type EventId = string;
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

export type SimEvent =
  | {
      id: EventId;
      kind: 'action';
      node: NodeAddr;
      actionName: string;
      sentMessageIds: MessageId[];
      logs: string[];
      stateBefore: unknown;
      stateAfter: unknown;
    }
  | {
      id: EventId;
      kind: 'receive';
      node: NodeAddr;
      messageId: MessageId;
      sentMessageIds: MessageId[];
      logs: string[];
      stateBefore: unknown;
      stateAfter: unknown;
    };

export type MessageStatus =
  | { kind: 'pending' }
  | { kind: 'delivered'; receiveEventId: EventId }
  | { kind: 'dropped' };

export interface MessageRecord<Msg> {
  id: MessageId;
  from: NodeAddr;
  to: NodeAddr;
  msg: Msg;
  sentAtStepIdx: number;
  outIdx: number;
  sentAtEventId: EventId;
  status: MessageStatus;
}

export type Step =
  | { kind: 'action'; addr: NodeAddr; actionName: string }
  | { kind: 'deliver'; sendStepIdx: number; outIdx: number }
  | { kind: 'drop'; sendStepIdx: number; outIdx: number };

export type Schedule = Step[];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyNodeType<Msg> = NodeType<any, Msg>;

export interface NodeInstance<Msg> {
  addr: NodeAddr;
  type: AnyNodeType<Msg>;
  state: unknown;
}
