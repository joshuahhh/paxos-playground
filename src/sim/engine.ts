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
): Simulation<Msg> {
  const next = cloneSim(sim);
  const node = next.nodes[addr];
  if (!node) throw new Error(`unknown node '${addr}'`);
  const action = node.type.autonomousActions?.[actionName];
  if (!action) throw new Error(`no action '${actionName}' on '${addr}'`);

  const stateBefore = structuredClone(node.state);
  const { sentMessageIds, logs } = runHandler(next, node, stepIdx, (ctx) =>
    action(node.state, ctx),
  );
  const stateAfter = structuredClone(node.state);

  next.events.push({
    id: eventId(stepIdx),
    kind: 'action',
    node: addr,
    actionName,
    sentMessageIds,
    logs,
    stateBefore,
    stateAfter,
  });
  return next;
}

function applyDeliver<Msg>(
  sim: Simulation<Msg>,
  stepIdx: number,
  sendStepIdx: number,
  outIdx: number,
): Simulation<Msg> {
  const next = cloneSim(sim);
  const msgId = messageId(sendStepIdx, outIdx);
  const msgRec = next.messages[msgId];
  if (!msgRec) throw new Error(`unknown message ${msgId}`);
  if (msgRec.status.kind !== 'pending') {
    throw new Error(`message ${msgId} is ${msgRec.status.kind}`);
  }
  const node = next.nodes[msgRec.to];
  if (!node) throw new Error(`unknown recipient '${msgRec.to}'`);

  const evId = eventId(stepIdx);
  const stateBefore = structuredClone(node.state);
  const { sentMessageIds, logs } = runHandler(next, node, stepIdx, (ctx) =>
    node.type.handleMessage(node.state, msgRec.from, msgRec.msg, ctx),
  );
  const stateAfter = structuredClone(node.state);

  msgRec.status = { kind: 'delivered', receiveEventId: evId };

  next.events.push({
    id: evId,
    kind: 'receive',
    node: msgRec.to,
    messageId: msgId,
    sentMessageIds,
    logs,
    stateBefore,
    stateAfter,
  });
  return next;
}

function applyDrop<Msg>(
  sim: Simulation<Msg>,
  sendStepIdx: number,
  outIdx: number,
): Simulation<Msg> {
  const next = cloneSim(sim);
  const msgId = messageId(sendStepIdx, outIdx);
  if (!next.messages[msgId]) throw new Error(`unknown message ${msgId}`);
  next.hiddenMessages[msgId] = true;
  return next;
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
  let sim = createInitial();
  for (let i = 0; i < schedule.length; i++) {
    const step = schedule[i];
    try {
      sim = applyStep(sim, i, step);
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
): Simulation<Msg> {
  switch (step.kind) {
    case 'action':
      return applyAction(sim, stepIdx, step.addr, step.actionName);
    case 'deliver':
      return applyDeliver(sim, stepIdx, step.sendStepIdx, step.outIdx);
    case 'drop':
      return applyDrop(sim, step.sendStepIdx, step.outIdx);
  }
}

function cloneSim<Msg>(sim: Simulation<Msg>): Simulation<Msg> {
  const nodes: Record<NodeAddr, NodeInstance<Msg>> = {};
  for (const addr of sim.nodeOrder) {
    const n = sim.nodes[addr];
    nodes[addr] = {
      addr: n.addr,
      type: n.type,
      state: structuredClone(n.state),
    };
  }
  const messages: Record<MessageId, MessageRecord<Msg>> = {};
  for (const [id, m] of Object.entries(sim.messages)) {
    messages[id] = { ...m, msg: structuredClone(m.msg) };
  }
  return {
    nodes,
    nodeOrder: [...sim.nodeOrder],
    events: [...sim.events],
    messages,
    hiddenMessages: { ...sim.hiddenMessages },
    renderMessage: sim.renderMessage,
    widget: sim.widget,
    widgetTitle: sim.widgetTitle,
  };
}
