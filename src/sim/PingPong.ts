import { createSimulation, node, type Simulation } from './engine';
import type { NodeType } from './types';

export type PingMsg = { tag: 'ping'; n: number } | { tag: 'pong'; n: number };

interface PingState {
  peers: string[];
  sent: number;
  received: number;
}

const pingNode: NodeType<PingState, PingMsg> = {
  name: 'ping',
  initialState: () => ({
    peers: [],
    sent: 0,
    received: 0,
  }),
  autonomousActions: {
    pingAll: (state, ctx) => {
      for (const peer of state.peers) {
        state.sent += 1;
        ctx.sendMessage(peer, { tag: 'ping', n: state.sent });
      }
    },
  },
  handleMessage: (state, from, msg, ctx) => {
    state.received += 1;
    if (msg.tag === 'ping') {
      ctx.sendMessage(from, { tag: 'pong', n: msg.n });
    }
  },
  renderState: (s) => `sent=${s.sent} recv=${s.received}`,
};

const renderPingMsg = (m: PingMsg): string => `${m.tag}(${m.n})`;

export function createPingPongSim(): Simulation<PingMsg> {
  return createSimulation<PingMsg>({
    nodes: [
      node('A', pingNode, { peers: ['B', 'C'] }),
      node('B', pingNode, { peers: ['A', 'C'] }),
      node('C', pingNode, { peers: ['A', 'B'] }),
    ],
    renderMessage: renderPingMsg,
  });
}
