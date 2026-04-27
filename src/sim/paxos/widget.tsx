import { Acceptor, type PaxosMsg } from '.';
import type { Widget } from '../engine';

export const PaxosWidget: Widget<PaxosMsg> = ({ sim }) => {
  const acceptors = sim.nodeOrder.filter(
    (a) => sim.nodes[a] instanceof Acceptor,
  );

  const proposalNumbers = new Set<number>();
  const accepted = new Set<string>(); // `${acceptor}:${proposalNumber}`
  for (const m of Object.values(sim.messages)) {
    if (m.msg.type === '1a') proposalNumbers.add(m.msg.proposalNumber);
    if (m.msg.type === '2b')
      accepted.add(`${m.from}:${m.msg.proposal.proposalNumber}`);
  }
  const rows = [...proposalNumbers].sort((a, b) => a - b);

  const highestSeen: Record<string, number | undefined> = {};
  for (const a of acceptors) {
    highestSeen[a] = (sim.nodes[a] as Acceptor).highestProposalNumberSeen;
  }

  const cellMark = (acceptor: string, n: number) => {
    if (accepted.has(`${acceptor}:${n}`)) return '✓';
    const hs = highestSeen[acceptor];
    if (hs !== undefined && n < hs) return '✕';
    return '';
  };

  return (
    <table className="paxos-widget-table">
      <thead>
        <tr>
          <th>#</th>
          {acceptors.map((a) => (
            <th key={a}>{a}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((n) => (
          <tr key={n}>
            <td>{n}</td>
            {acceptors.map((a) => (
              <td key={a}>
                <span className="paxos-widget-mark">{cellMark(a, n)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};
