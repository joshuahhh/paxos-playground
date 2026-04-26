import type { ComponentType } from 'react';
import { assertNever } from '../utils';
import type {
  Activation,
  ActivationIdx,
  AnyNodeType,
  Effect,
  MessageId,
  MessageRecord,
  NodeAddr,
  NodeInstance,
  NodeType,
  Schedule,
  SendCtx,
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
  activations: Activation[];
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
    activations: [],
    messages: {},
    hiddenMessages: {},
    renderMessage: args.renderMessage ?? ((m) => JSON.stringify(m)),
    widget: args.widget,
    widgetTitle: args.widgetTitle,
  };
}

const messageId = (stepIdx: number, outIdx: number): MessageId =>
  `m_${stepIdx}_${outIdx}`;

export type MessageStatus =
  | { kind: 'pending' }
  | { kind: 'delivered'; receiveActivationIdx: ActivationIdx }
  | { kind: 'dropped' };

export function messageStatus<Msg>(
  sim: Simulation<Msg>,
  id: MessageId,
): MessageStatus {
  if (sim.hiddenMessages[id]) return { kind: 'dropped' };
  for (let i = 0; i < sim.activations.length; i++) {
    const a = sim.activations[i];
    if (a.trigger.kind === 'receive' && a.trigger.messageId === id) {
      return { kind: 'delivered', receiveActivationIdx: i };
    }
  }
  return { kind: 'pending' };
}

function runHandler<Msg>(
  sim: Simulation<Msg>,
  node: NodeInstance<Msg>,
  stepIdx: number,
  fn: (ctx: SendCtx<Msg>) => void,
): Effect[] {
  const effects: Effect[] = [];
  let outIdx = 0;
  const ctx: SendCtx<Msg> = {
    self: node.addr,
    sendMessage: (to, msg) => {
      if (!sim.nodes[to]) {
        throw new Error(`sendMessage: unknown recipient '${to}'`);
      }
      const id = messageId(stepIdx, outIdx++);
      sim.messages[id] = {
        id,
        from: node.addr,
        to,
        msg,
      };
      effects.push({ kind: 'send', messageId: id });
    },
    log: (message) => {
      effects.push({ kind: 'log', message });
    },
  };
  fn(ctx);
  return effects;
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
  const effects = runHandler(sim, node, stepIdx, (ctx) =>
    action(node.state, ctx),
  );
  const stateAfter = structuredClone(node.state);

  sim.activations.push({
    trigger: { kind: 'action', node: addr, actionName },
    effects,
    stateBefore,
    stateAfter,
  });
}

function applyReceive<Msg>(
  sim: Simulation<Msg>,
  stepIdx: number,
  msgId: MessageId,
): void {
  const msgRec = sim.messages[msgId];
  if (!msgRec) throw new Error(`unknown message ${msgId}`);
  const status = messageStatus(sim, msgId);
  if (status.kind !== 'pending') {
    throw new Error(`message ${msgId} is ${status.kind}`);
  }
  const node = sim.nodes[msgRec.to];
  if (!node) throw new Error(`unknown recipient '${msgRec.to}'`);

  const stateBefore = structuredClone(node.state);
  const effects = runHandler(sim, node, stepIdx, (ctx) =>
    node.type.handleMessage(node.state, msgRec.from, msgRec.msg, ctx),
  );
  const stateAfter = structuredClone(node.state);

  sim.activations.push({
    trigger: { kind: 'receive', messageId: msgId },
    effects,
    stateBefore,
    stateAfter,
  });
}

export function findSender<Msg>(
  sim: Simulation<Msg>,
  msgId: MessageId,
): ActivationIdx {
  for (let i = 0; i < sim.activations.length; i++) {
    const effects = sim.activations[i].effects;
    for (const e of effects) {
      if (e.kind === 'send' && e.messageId === msgId) return i;
    }
  }
  throw new Error(`no sender for message ${msgId}`);
}

export function getActivationNode<Msg>(
  sim: Simulation<Msg>,
  activation: Activation,
): NodeAddr {
  if (activation.trigger.kind === 'action') return activation.trigger.node;
  return sim.messages[activation.trigger.messageId].to;
}

function applyDrop<Msg>(sim: Simulation<Msg>, msgId: MessageId): void {
  if (!sim.messages[msgId]) throw new Error(`unknown message ${msgId}`);
  sim.hiddenMessages[msgId] = true;
}

export function runSchedule<Msg>(
  createInitial: () => Simulation<Msg>,
  schedule: Schedule,
): { sim: Simulation<Msg>; replayedSteps: number; error: string | null } {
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
      applyAction(sim, stepIdx, step.node, step.actionName);
      return;
    case 'receive':
      applyReceive(sim, stepIdx, step.messageId);
      return;
    case 'drop':
      applyDrop(sim, step.messageId);
      return;
    default:
      assertNever(step);
  }
}
