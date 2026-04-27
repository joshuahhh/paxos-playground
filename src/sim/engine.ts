import type { ComponentType } from 'react';
import { assertNever } from '../utils';
import {
  type Activation,
  type ActivationIdx,
  type AnyNode,
  type Effect,
  type MessageId,
  type MessageRecord,
  type NodeAddr,
  type NodeCtx,
  type Schedule,
  type Step,
  type TimerId,
  type TimerRecord,
} from './types';

export type Widget<Msg> = ComponentType<{ sim: Simulation<Msg> }>;

export interface Simulation<Msg> {
  nodes: Record<NodeAddr, AnyNode<Msg>>;
  nodeOrder: NodeAddr[];
  activations: Activation[];
  messages: Record<MessageId, MessageRecord<Msg>>;
  timers: Record<TimerId, TimerRecord>;
  hiddenMessages: Record<MessageId, true>;
  renderMessage: (msg: Msg) => string;
  widget?: Widget<Msg>;
  widgetTitle?: string;
}

export function createSimulation<Msg>(args: {
  nodes: Array<AnyNode<Msg>>;
  renderMessage?: (msg: Msg) => string;
  widget?: Widget<Msg>;
  widgetTitle?: string;
}): Simulation<Msg> {
  const nodes: Record<NodeAddr, AnyNode<Msg>> = {};
  for (const n of args.nodes) {
    nodes[n.addr] = n;
  }
  const sim: Simulation<Msg> = {
    nodes,
    nodeOrder: args.nodes.map((n) => n.addr),
    activations: [],
    messages: {},
    timers: {},
    hiddenMessages: {},
    renderMessage: args.renderMessage ?? ((m) => JSON.stringify(m)),
    widget: args.widget,
    widgetTitle: args.widgetTitle,
  };
  for (const def of args.nodes) {
    if (def.init) applyInit(sim, def.addr);
  }
  return sim;
}

const ACTION_NAME_RE = /^do[A-Z]/;

/** Enumerate the autonomous-action method names on a node by walking the
 * prototype chain for own methods matching /^do[A-Z]/. */
export function getAutonomousActions<Msg>(node: AnyNode<Msg>): string[] {
  const names = new Set<string>();
  let proto: object | null = Object.getPrototypeOf(node);
  const objectProto = Object.prototype;
  while (proto && proto !== objectProto) {
    for (const k of Object.getOwnPropertyNames(proto)) {
      if (
        ACTION_NAME_RE.test(k) &&
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        typeof (proto as any)[k] === 'function'
      ) {
        names.add(k);
      }
    }
    proto = Object.getPrototypeOf(proto);
  }
  return [...names];
}

/** Build a temporary instance with the same prototype as `node`, populated
 * with the given snapshot data. Used to render historical state. */
export function rehydrate<Msg>(
  node: AnyNode<Msg>,
  snapshot: unknown,
): AnyNode<Msg> {
  const tmp = Object.create(Object.getPrototypeOf(node)) as AnyNode<Msg>;
  Object.assign(tmp, snapshot);
  return tmp;
}

function applyInit<Msg>(sim: Simulation<Msg>, addr: NodeAddr): void {
  const node = sim.nodes[addr];
  if (!node.init) return;
  const stateBefore = node.snapshot();
  const effects = runHandler(sim, node, `init-${addr}`, () => node.init!());
  const stateAfter = node.snapshot();
  sim.activations.push({
    trigger: { type: 'init', node: addr },
    effects,
    stateBefore,
    stateAfter,
  });
}

const messageId = (stepIdx: number | string, outIdx: number): MessageId =>
  `m_${stepIdx}_${outIdx}`;

const timerId = (stepIdx: number | string, outIdx: number): MessageId =>
  `t_${stepIdx}_${outIdx}`;

export type MessageStatus =
  | { type: 'pending' }
  | { type: 'delivered'; receiveActivationIdx: ActivationIdx }
  | { type: 'dropped' };

export function messageStatus<Msg>(
  sim: Simulation<Msg>,
  id: MessageId,
): MessageStatus {
  if (sim.hiddenMessages[id]) return { type: 'dropped' };
  for (let i = 0; i < sim.activations.length; i++) {
    const a = sim.activations[i];
    if (a.trigger.type === 'receive' && a.trigger.messageId === id) {
      return { type: 'delivered', receiveActivationIdx: i };
    }
  }
  return { type: 'pending' };
}

function runHandler<Msg>(
  sim: Simulation<Msg>,
  node: AnyNode<Msg>,
  stepIdx: number | string,
  fn: () => void,
): Effect[] {
  const effects: Effect[] = [];
  let outIdx = 0;
  const ctx: NodeCtx<Msg, unknown> = {
    self: node.addr,
    sendMessage: (to, msg) => {
      if (!sim.nodes[to]) {
        throw new Error(`sendMessage: unknown recipient '${to}'`);
      }
      const id = messageId(stepIdx, outIdx++);
      sim.messages[id] = { id, from: node.addr, to, msg: structuredClone(msg) };
      effects.push({ type: 'send', messageId: id });
    },
    setTimer: (tmr) => {
      const id = timerId(stepIdx, outIdx++);
      sim.timers[id] = {
        id,
        node: node.addr,
        timer: structuredClone(tmr),
      };
      effects.push({ type: 'timer', timerId: id });
    },
    log: (message) => {
      effects.push({ type: 'log', message });
    },
  };
  node._ctx = ctx;
  try {
    fn();
  } finally {
    node._ctx = undefined;
  }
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
  if (!ACTION_NAME_RE.test(actionName)) {
    throw new Error(
      `'${actionName}' is not a valid action name (must match /^do[A-Z]/)`,
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const action = (node as any)[actionName] as (() => void) | undefined;
  if (typeof action !== 'function') {
    throw new Error(`no action '${actionName}' on '${addr}'`);
  }

  const stateBefore = node.snapshot();
  const effects = runHandler(sim, node, stepIdx, () => action.call(node));
  const stateAfter = node.snapshot();

  sim.activations.push({
    trigger: { type: 'action', node: addr, actionName },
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
  if (status.type !== 'pending') {
    throw new Error(`message ${msgId} is ${status.type}`);
  }
  const node = sim.nodes[msgRec.to];
  if (!node) throw new Error(`unknown recipient '${msgRec.to}'`);

  const stateBefore = node.snapshot();
  const effects = runHandler(sim, node, stepIdx, () =>
    node.handleMessage(msgRec.from, structuredClone(msgRec.msg)),
  );
  const stateAfter = node.snapshot();

  sim.activations.push({
    trigger: { type: 'receive', messageId: msgId },
    effects,
    stateBefore,
    stateAfter,
  });
}

function applyTimerExpire<Msg>(
  sim: Simulation<Msg>,
  stepIdx: number,
  tId: TimerId,
): void {
  const tRec = sim.timers[tId];
  if (!tRec) throw new Error(`unknown timer ${tId}`);
  const status = timerStatus(sim, tId);
  if (status.type !== 'pending') {
    throw new Error(`timer ${tId} is ${status.type}`);
  }
  const node = sim.nodes[tRec.node];
  if (!node) throw new Error(`unknown node '${tRec.node}'`);
  if (!node.onTimer) {
    throw new Error(`node '${tRec.node}' has no onTimer handler`);
  }
  const stateBefore = node.snapshot();
  const effects = runHandler(sim, node, stepIdx, () =>
    node.onTimer!(structuredClone(tRec.timer)),
  );
  const stateAfter = node.snapshot();

  sim.activations.push({
    trigger: { type: 'timer', timerId: tId },
    effects,
    stateBefore,
    stateAfter,
  });
}

export type TimerStatus =
  | { type: 'pending' }
  | { type: 'fired'; firedActivationIdx: ActivationIdx };

export function timerStatus<Msg>(
  sim: Simulation<Msg>,
  id: TimerId,
): TimerStatus {
  for (let i = 0; i < sim.activations.length; i++) {
    const a = sim.activations[i];
    if (a.trigger.type === 'timer' && a.trigger.timerId === id) {
      return { type: 'fired', firedActivationIdx: i };
    }
  }
  return { type: 'pending' };
}

export function findTimerSetter<Msg>(
  sim: Simulation<Msg>,
  tId: TimerId,
): ActivationIdx {
  for (let i = 0; i < sim.activations.length; i++) {
    const effects = sim.activations[i].effects;
    for (const e of effects) {
      if (e.type === 'timer' && e.timerId === tId) return i;
    }
  }
  throw new Error(`no setter for timer ${tId}`);
}

export function findSender<Msg>(
  sim: Simulation<Msg>,
  msgId: MessageId,
): ActivationIdx {
  for (let i = 0; i < sim.activations.length; i++) {
    const effects = sim.activations[i].effects;
    for (const e of effects) {
      if (e.type === 'send' && e.messageId === msgId) return i;
    }
  }
  throw new Error(`no sender for message ${msgId}`);
}

export function getActivationNode<Msg>(
  sim: Simulation<Msg>,
  activation: Activation,
): NodeAddr {
  switch (activation.trigger.type) {
    case 'init':
      return activation.trigger.node;
    case 'action':
      return activation.trigger.node;
    case 'receive':
      return sim.messages[activation.trigger.messageId].to;
    case 'timer':
      return sim.timers[activation.trigger.timerId].node;
  }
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
      console.error(e);
      return {
        sim,
        replayedSteps: i,
        error: `step ${i} (${JSON.stringify(step)}): ${e instanceof Error ? e.message : String(e)}`,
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
  switch (step.type) {
    case 'action':
      applyAction(sim, stepIdx, step.node, step.actionName);
      return;
    case 'receive':
      applyReceive(sim, stepIdx, step.messageId);
      return;
    case 'timer':
      applyTimerExpire(sim, stepIdx, step.timerId);
      return;
    case 'drop':
      applyDrop(sim, step.messageId);
      return;
    default:
      assertNever(step);
  }
}
