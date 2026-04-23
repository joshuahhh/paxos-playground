import _ from 'lodash';
import { assertNever, isDefined } from '../utils';
import { createSimulation, node, type Simulation } from './engine';
import type { NodeAddr, NodeType } from './types';

// # Messages

type Proposal = {
  proposalNumber: number;
  value: string;
};

function renderProposal(p: Proposal | undefined) {
  return p ? `⟨${p.proposalNumber}, ${p.value}⟩` : 'null';
}

export type PaxosMsg =
  | { tag: '1a'; proposalNumber: number }
  | {
      tag: '1b';
      proposalNumber: number;
      highestProposalAccepted: Proposal | undefined;
    }
  | { tag: '2a'; proposal: Proposal }
  | { tag: '2b'; proposal: Proposal };

// # Proposer

type ProposerState = {
  acceptors: NodeAddr[];
  proposalNumbers: number[];
  phase1State: Phase1State | undefined;
};

type Phase1State = {
  proposalNumber: number;
  proposalsReceived: { acceptor: NodeAddr; proposal: Proposal | undefined }[];
};

function majority(n: number) {
  return Math.floor(n / 2) + 1;
}

const proposerNode: NodeType<ProposerState, PaxosMsg> = {
  name: 'proposer',
  initialState: () => ({
    proposalNumbers: [],
    acceptors: [],
    phase1State: undefined,
  }),
  autonomousActions: {
    makeProposal: (state, ctx) => {
      const nextProposalNumber = state.proposalNumbers.shift()!;
      state.phase1State = {
        proposalNumber: nextProposalNumber,
        proposalsReceived: [],
      };
      for (const acceptor of state.acceptors) {
        ctx.sendMessage(acceptor, {
          tag: '1a',
          proposalNumber: nextProposalNumber,
        });
      }
      ctx.log(`Sending proposal ${nextProposalNumber}`);
    },
  },
  handleMessage: (state, from, msg, ctx) => {
    if (msg.tag === '1b') {
      if (!state.phase1State) {
        ctx.log(`I'm not in phase 1`);
        return;
      }
      if (msg.proposalNumber !== state.phase1State.proposalNumber) {
        ctx.log(`Doesn't match my proposal number`);
        return;
      }

      state.phase1State.proposalsReceived.push({
        acceptor: from,
        proposal: msg.highestProposalAccepted,
      });
      ctx.log('Proposals received:');
      state.phase1State.proposalsReceived.forEach((p) => {
        ctx.log(`  ${p.acceptor}: ${renderProposal(p.proposal)}`);
      });
      if (
        state.phase1State.proposalsReceived.length ===
        majority(state.acceptors.length)
      ) {
        ctx.log("That's a majority!");
        const proposal: Proposal = {
          proposalNumber: state.phase1State.proposalNumber,
          value: 'value' + state.phase1State.proposalNumber,
        };
        const definedProposals = state.phase1State.proposalsReceived.filter(
          (p) => isDefined(p.proposal),
        ) as { acceptor: NodeAddr; proposal: Proposal }[];
        if (definedProposals.length === 0) {
          ctx.log(`All null, introducing ${proposal.value}`);
        } else {
          proposal.value = _.maxBy(
            definedProposals,
            (p) => p.proposal.proposalNumber,
          )!.proposal.value;
          ctx.log(`Need to switch proposal to ${proposal.value}`);
        }
        for (const { acceptor } of state.phase1State.proposalsReceived) {
          ctx.sendMessage(acceptor, { tag: '2a', proposal });
        }
        state.phase1State = undefined;
      }
    }
  },
  // renderState: (s) => (
  //   <>
  //     {s.phase1State && (
  //       <div>
  //         <p>Proposals Received:</p>
  //         <ul>
  //           {s.phase1State.proposalsReceived.map((p, i) => (
  //             <li key={i}>
  //               {p.acceptor}: {renderProposal(p.proposal)}
  //             </li>
  //           ))}
  //         </ul>
  //       </div>
  //     )}
  //   </>
  // ),
};

// # Acceptor

type AcceptorState = {
  learners: NodeAddr[];
  highestProposalNumberSeen: number | undefined;
  highestProposalAccepted:
    | { proposalNumber: number; value: string }
    | undefined;
};

const acceptorNode: NodeType<AcceptorState, PaxosMsg> = {
  name: 'acceptor',
  initialState: () => ({
    learners: [],
    highestProposalNumberSeen: undefined,
    highestProposalAccepted: undefined,
  }),
  handleMessage: (state, from, msg, ctx) => {
    if (msg.tag === '1a') {
      if (
        msg.proposalNumber <= (state.highestProposalNumberSeen ?? -Infinity)
      ) {
        ctx.log("that's stale");
        return;
      }

      state.highestProposalNumberSeen = msg.proposalNumber;
      ctx.sendMessage(from, {
        tag: '1b',
        proposalNumber: msg.proposalNumber,
        highestProposalAccepted: state.highestProposalAccepted,
      });
    } else if (msg.tag === '2a') {
      if (
        msg.proposal.proposalNumber <
        (state.highestProposalNumberSeen ?? -Infinity)
      ) {
        ctx.log(
          `I promised not to accept anything below ${state.highestProposalNumberSeen}, that includes ${msg.proposal.proposalNumber}; ignoring!`,
        );
        return;
      }
      state.highestProposalAccepted = msg.proposal;
      for (const learner of state.learners) {
        ctx.sendMessage(learner, { tag: '2b', proposal: msg.proposal });
      }
    }
  },
  renderState: (s) => (
    <>
      HP#: {s.highestProposalNumberSeen}
      <br />
      HA:{' '}
      {s.highestProposalAccepted
        ? renderProposal(s.highestProposalAccepted)
        : 'null'}
      {/* HA#: {s.highestProposalAccepted?.proposalNumber ?? -1}
      <br />
      HAV: {s.highestProposalAccepted?.value ?? 'null'} */}
    </>
  ),
};

// # Learner

type LearnerState = {
  numAcceptors: number;
  proposalsWithCounts: { proposal: Proposal; count: number }[];
};

const learnerNode: NodeType<LearnerState, PaxosMsg> = {
  name: 'learner',
  initialState: () => ({
    numAcceptors: 0,
    proposalsWithCounts: [],
  }),
  handleMessage: (state, from, msg, ctx) => {
    if (msg.tag === '2b') {
      let proposalWithCount = state.proposalsWithCounts.find((p) =>
        _.isEqual(p.proposal, msg.proposal),
      );
      if (proposalWithCount) {
        proposalWithCount.count++;
      } else {
        proposalWithCount = { proposal: msg.proposal, count: 1 };
        state.proposalsWithCounts.push(proposalWithCount);
      }
      ctx.log(
        `Proposal ${renderProposal(msg.proposal)} has ` +
          `${proposalWithCount.count} vote${proposalWithCount.count === 1 ? '' : 's'}`,
      );
      if (proposalWithCount.count === majority(state.numAcceptors)) {
        ctx.log("That's a majority; it's chosen!");
      }
    }
  },
};

// # Sim

const renderMessage = (m: PaxosMsg): string => {
  if (m.tag === '1a') {
    return `${m.tag}(${m.proposalNumber})`;
  } else if (m.tag === '1b') {
    return `${m.tag}(${m.proposalNumber}, ${renderProposal(m.highestProposalAccepted)})`;
  } else if (m.tag === '2a') {
    return `${m.tag}(${renderProposal(m.proposal)})`;
  } else if (m.tag === '2b') {
    return `${m.tag}(${renderProposal(m.proposal)})`;
  } else {
    assertNever(m);
  }
};

export function createPaxosSim(): Simulation<PaxosMsg> {
  return createSimulation<PaxosMsg>({
    nodes: [
      node('P1', proposerNode, {
        acceptors: ['A1', 'A2', 'A3'],
        proposalNumbers: [1, 3, 5],
      }),
      node('P2', proposerNode, {
        acceptors: ['A1', 'A2', 'A3'],
        proposalNumbers: [2, 4, 6],
      }),
      node('A1', acceptorNode, { learners: ['L'] }),
      node('A2', acceptorNode, { learners: ['L'] }),
      node('A3', acceptorNode, { learners: ['L'] }),
      node('L', learnerNode, { numAcceptors: 3 }),
    ],
    renderMessage,
  });
}
