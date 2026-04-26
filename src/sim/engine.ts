import type { ComponentType } from 'react';
import type {
  AnyNodeType,
  MessageId,
  MessageRecord,
  NodeAddr,
  NodeInstance,
  NodeType,
  Schedule,
  SendCtx,
  SimEvent,
  Step,
} from './types';

export type Widget<Msg> = ComponentType<{ sim: Simulation<Msg> }>;

export interface NodeDef<Msg> {
  addr: NodeAddr;
  type: AnyNodeType<Msg>;
  initialState?: object;
}

export function node<State, Msg>(
  addr: NodeAddr,
  type: NodeType<State, Msg>,
  initialState?: Partial<State>,
): NodeDef<Msg> {
  return { addr, type: type as AnyNodeType<Msg>, initialState };
}

export interface Simulation<Msg> {
  nodes: Record<NodeAddr, NodeInstance<Msg>>;
  nodeOrder: NodeAddr[];
  events: SimEvent[];
  messages: Record<MessageId, MessageRecord<Msg>>;
  hiddenMessages: Record<MessageId, true>;
  renderMessage: (msg: Msg) => string;
  widget?: Widget<Msg>;
  widgetTitle?: string;
}

export function createSimulation<Msg>(args: {
  nodes: Array<NodeDef<Msg>>;
  renderMessage?: (msg: Msg) => string;
  widget?: Widget<Msg>;
  widgetTitle?: string;
}): Simulation<Msg> {
  const addrs = args.nodes.map((d) => d.addr);
  const nodes: Record<NodeAddr, NodeInstance<Msg>> = {};
  for (const def of args.nodes) {
    const state = def.type.initialState(def.addr);
    if (def.initialState) Object.assign(state as object, def.initialState);
    nodes[def.addr] = { addr: def.addr, type: def.type, state };
  }
  return {
    nodes,
    nodeOrder: addrs,
    events: [],
    messages: {},
    hiddenMessages: {},
    renderMessage: args.renderMessage ?? ((m) => JSON.stringify(m)),
    widget: args.widget,
    widgetTitle: args.widgetTitle,
  };
}

const messageId = (stepIdx: number, outIdx: number) => `m_${stepIdx}_${outIdx}`;
const eventId = (stepIdx: number) => `e_${stepIdx}`;

function runHandler<Msg>(
  sim: Simulation<Msg>,
  node: NodeInstance<Msg>,
  stepIdx: number,
  fn: (ctx: SendCtx<Msg>) => void,
): { sentMessageIds: MessageId[]; logs: string[] } {
  const sentMessageIds: MessageId[] = [];
  const logs: string[] = [];
  const ctx: SendCtx<Msg> = {
    self: node.addr,
    sendMessage: (to, msg) => {
      if (!sim.nodes[to]) {
        throw new Error(`sendMessage: unknown recipient '${to}'`);
      }
      const outIdx = sentMessageIds.length;
      const id = messageId(stepIdx, outIdx);
      sim.messages[id] = {
        id,
        from: node.addr,
        to,
        msg,
        sentAtStepIdx: stepIdx,
        outIdx,
        sentAtEventId: eventId(stepIdx),
        status: { kind: 'pending' },
      };
      sentMessageIds.push(id);
    },
    log: (message) => {
      logs.push(message);
    },
  };
  fn(ctx);
  return { sentMessageIds, logs };
}

function applyAction<Msg>(
  sim: Simulation<Msg>,
  stepIdx: number,
  addr: NodeAddr,
  actionName: string,
): void {
  const node = sim.nodes[addr];
  if (!node) throw new Error(`unknown node '${addr}'`);
  const action = node.type.autonomousActions?.[actionName];
  if (!action) throw new Error(`no action '${actionName}' on '${addr}'`);

  const stateBefore = structuredClone(node.state);
  const { sentMessageIds, logs } = runHandler(sim, node, stepIdx, (ctx) =>
    action(node.state, ctx),
  );
  const stateAfter = structuredClone(node.state);

  sim.events.push({
    id: eventId(stepIdx),
    kind: 'action',
    node: addr,
    actionName,
    sentMessageIds,
    logs,
    stateBefore,
    stateAfter,
  });
}

function applyDeliver<Msg>(
  sim: Simulation<Msg>,
  stepIdx: number,
  sendStepIdx: number,
  outIdx: number,
): void {
  const msgId = messageId(sendStepIdx, outIdx);
  const msgRec = sim.messages[msgId];
  if (!msgRec) throw new Error(`unknown message ${msgId}`);
  if (msgRec.status.kind !== 'pending') {
    throw new Error(`message ${msgId} is ${msgRec.status.kind}`);
  }
  const node = sim.nodes[msgRec.to];
  if (!node) throw new Error(`unknown recipient '${msgRec.to}'`);

  const evId = eventId(stepIdx);
  const stateBefore = structuredClone(node.state);
  const { sentMessageIds, logs } = runHandler(sim, node, stepIdx, (ctx) =>
    node.type.handleMessage(node.state, msgRec.from, msgRec.msg, ctx),
  );
  const stateAfter = structuredClone(node.state);

  msgRec.status = { kind: 'delivered', receiveEventId: evId };

  sim.events.push({
    id: evId,
    kind: 'receive',
    node: msgRec.to,
    messageId: msgId,
    sentMessageIds,
    logs,
    stateBefore,
    stateAfter,
  });
}

function applyDrop<Msg>(
  sim: Simulation<Msg>,
  sendStepIdx: number,
  outIdx: number,
): void {
  const msgId = messageId(sendStepIdx, outIdx);
  if (!sim.messages[msgId]) throw new Error(`unknown message ${msgId}`);
  sim.hiddenMessages[msgId] = true;
}

export interface TraceResult<Msg> {
  sim: Simulation<Msg>;
  replayedSteps: number;
  error: string | null;
}

export function traceFromSchedule<Msg>(
  createInitial: () => Simulation<Msg>,
  schedule: Schedule,
): TraceResult<Msg> {
  const sim = createInitial();
  for (let i = 0; i < schedule.length; i++) {
    const step = schedule[i];
    try {
      applyStep(sim, i, step);
    } catch (e) {
      return {
        sim,
        replayedSteps: i,
        error: `step ${i} (${step.kind}): ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }
  return { sim, replayedSteps: schedule.length, error: null };
}

function applyStep<Msg>(
  sim: Simulation<Msg>,
  stepIdx: number,
  step: Step,
): void {
  switch (step.kind) {
    case 'action':
      applyAction(sim, stepIdx, step.addr, step.actionName);
      return;
    case 'deliver':
      applyDeliver(sim, stepIdx, step.sendStepIdx, step.outIdx);
      return;
    case 'drop':
      applyDrop(sim, step.sendStepIdx, step.outIdx);
      return;
  }
}
