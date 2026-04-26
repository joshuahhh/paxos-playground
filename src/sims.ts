import { createPaxosSim } from './sim/paxos';
import { createPingPongSim } from './sim/PingPong';
import { createRPCSim } from './sim/rpc';

export const sims = {
  paxos: { label: 'Paxos', create: createPaxosSim },
  rpc: { label: 'RPC', create: createRPCSim },
  pingPong: { label: 'Ping pong', create: createPingPongSim },
};

export type SimKey = keyof typeof sims;

export const DEFAULT_SIM: SimKey = 'paxos';

export function isSimKey(s: string): s is SimKey {
  return s in sims;
}
