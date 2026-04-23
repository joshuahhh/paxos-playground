import type {
  AnyNodeType,
  EventId,
  MessageId,
  MessageRecord,
  NodeAddr,
  NodeInstance,
  NodeType,
  SendCtx,
  SimEvent,
} from './types';

export interface NodeDef<Msg> {
  addr: NodeAddr;
  type: AnyNodeType<Msg>;
  initialState?: unknown;
}

export function node<State, Msg>(
  addr: NodeAddr,
  type: NodeType<State, Msg>,
  initialState?: State,
): NodeDef<Msg> {
  return { addr, type: type as AnyNodeType<Msg>, initialState };
}

export interface Simulation<Msg> {
  nodes: Record<NodeAddr, NodeInstance<Msg>>;
  nodeOrder: NodeAddr[];
  events: SimEvent[];
  messages: Record<MessageId, MessageRecord<Msg>>;
  renderMessage: (msg: Msg) => string;
}

export function createSimulation<Msg>(args: {
  nodes: Array<NodeDef<Msg>>;
  renderMessage?: (msg: Msg) => string;
}): Simulation<Msg> {
  const addrs = args.nodes.map((d) => d.addr);
  const nodes: Record<NodeAddr, NodeInstance<Msg>> = {};
  for (const def of args.nodes) {
    nodes[def.addr] = {
      addr: def.addr,
      type: def.type,
      state:
        def.initialState !== undefined
          ? structuredClone(def.initialState)
          : def.type.initialState(def.addr, addrs),
    };
  }
  return {
    nodes,
    nodeOrder: addrs,
    events: [],
    messages: {},
    renderMessage: args.renderMessage ?? ((m) => JSON.stringify(m)),
  };
}

let idCounter = 0;
const nextId = (prefix: string): string => `${prefix}_${++idCounter}`;

function runHandler<Msg>(
  sim: Simulation<Msg>,
  node: NodeInstance<Msg>,
  eventId: EventId,
  fn: (ctx: SendCtx<Msg>) => void,
): MessageId[] {
  const sent: MessageId[] = [];
  const ctx: SendCtx<Msg> = {
    self: node.addr,
    sendMessage: (to, msg) => {
      if (!sim.nodes[to]) {
        throw new Error(`sendMessage: unknown recipient '${to}'`);
      }
      const id = nextId('m');
      sim.messages[id] = {
        id,
        from: node.addr,
        to,
        msg,
        sentAtEventId: eventId,
        status: { kind: 'pending' },
      };
      sent.push(id);
    },
  };
  fn(ctx);
  return sent;
}

export function invokeAction<Msg>(
  sim: Simulation<Msg>,
  addr: NodeAddr,
  actionName: string,
): Simulation<Msg> {
  const next = cloneSim(sim);
  const node = next.nodes[addr];
  if (!node) throw new Error(`invokeAction: unknown node '${addr}'`);
  const action = node.type.autonomousActions[actionName];
  if (!action) throw new Error(`invokeAction: no action '${actionName}' on '${addr}'`);

  const eventId = nextId('e');
  const stateBefore = structuredClone(node.state);
  const sentMessageIds = runHandler(next, node, eventId, (ctx) =>
    action(node.state, ctx),
  );
  const stateAfter = structuredClone(node.state);

  next.events.push({
    id: eventId,
    kind: 'action',
    node: addr,
    actionName,
    sentMessageIds,
    stateBefore,
    stateAfter,
  });
  return next;
}

export function deliverMessage<Msg>(
  sim: Simulation<Msg>,
  messageId: MessageId,
): Simulation<Msg> {
  const next = cloneSim(sim);
  const msgRec = next.messages[messageId];
  if (!msgRec) throw new Error(`deliverMessage: unknown message '${messageId}'`);
  if (msgRec.status.kind !== 'pending') {
    throw new Error(`deliverMessage: message is ${msgRec.status.kind}`);
  }
  const node = next.nodes[msgRec.to];
  if (!node) throw new Error(`deliverMessage: unknown recipient '${msgRec.to}'`);

  const eventId = nextId('e');
  const stateBefore = structuredClone(node.state);
  const sentMessageIds = runHandler(next, node, eventId, (ctx) =>
    node.type.handleMessage(node.state, msgRec.from, msgRec.msg, ctx),
  );
  const stateAfter = structuredClone(node.state);

  msgRec.status = { kind: 'delivered', receiveEventId: eventId };

  next.events.push({
    id: eventId,
    kind: 'receive',
    node: msgRec.to,
    messageId,
    sentMessageIds,
    stateBefore,
    stateAfter,
  });
  return next;
}

export function dropMessage<Msg>(
  sim: Simulation<Msg>,
  messageId: MessageId,
): Simulation<Msg> {
  const next = cloneSim(sim);
  const msgRec = next.messages[messageId];
  if (!msgRec) throw new Error(`dropMessage: unknown message '${messageId}'`);
  if (msgRec.status.kind !== 'pending') {
    throw new Error(`dropMessage: message is ${msgRec.status.kind}`);
  }
  msgRec.status = { kind: 'dropped' };
  return next;
}

function cloneSim<Msg>(sim: Simulation<Msg>): Simulation<Msg> {
  const nodes: Record<NodeAddr, NodeInstance<Msg>> = {};
  for (const addr of sim.nodeOrder) {
    const n = sim.nodes[addr];
    nodes[addr] = { addr: n.addr, type: n.type, state: structuredClone(n.state) };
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
    renderMessage: sim.renderMessage,
  };
}
