import { createSimulation, type Simulation } from './engine';
import { Node, type NodeAddr } from './types';

export type PingMsg = { type: 'ping'; n: number } | { type: 'pong'; n: number };

class Ping extends Node<PingMsg> {
  sent: number = 0;
  received: number = 0;

  constructor(
    addr: NodeAddr,
    public peers: NodeAddr[],
  ) {
    super(addr);
  }

  doPingAll() {
    for (const peer of this.peers) {
      this.sent += 1;
      this.sendMessage(peer, { type: 'ping', n: this.sent });
    }
  }

  handleMessage(from: NodeAddr, msg: PingMsg) {
    this.received += 1;
    if (msg.type === 'ping') {
      this.sendMessage(from, { type: 'pong', n: msg.n });
    }
  }

  renderState() {
    return `sent=${this.sent} recv=${this.received}`;
  }
}

const renderPingMsg = (m: PingMsg): string => `${m.type}(${m.n})`;

export function createPingPongSim(): Simulation<PingMsg> {
  return createSimulation<PingMsg>({
    nodes: [
      new Ping('A', ['B', 'C']),
      new Ping('B', ['A', 'C']),
      new Ping('C', ['A', 'B']),
    ],
    renderMessage: renderPingMsg,
  });
}
