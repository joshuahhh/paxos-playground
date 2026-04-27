import _ from 'lodash';
import { assertNever, isDefined } from '../../utils';
import { createSimulation, type Simulation } from '../engine';
import { Node, type NodeAddr } from '../types';
import { PaxosWidget } from './widget';

// # Messages

type Proposal = {
  proposalNumber: number;
  value: string;
};

function renderProposal(p: Proposal | undefined) {
  return p ? `⟨${p.proposalNumber}, ${p.value}⟩` : 'null';
}

export type PaxosMsg =
  | { type: '1a'; proposalNumber: number }
  | {
      type: '1b';
      proposalNumber: number;
      highestProposalAccepted: Proposal | undefined;
    }
  | { type: '2a'; proposal: Proposal }
  | { type: '2b'; proposal: Proposal };

function majority(n: number) {
  return Math.floor(n / 2) + 1;
}

// # Proposer

type Phase1State = {
  proposalNumber: number;
  proposalsReceived: { acceptor: NodeAddr; proposal: Proposal | undefined }[];
};

class Proposer extends Node<PaxosMsg> {
  phase1State: Phase1State | undefined = undefined;

  constructor(
    addr: NodeAddr,
    readonly acceptors: NodeAddr[],
    readonly proposalNumbers: number[],
  ) {
    super(addr);
  }

  doMakeProposal() {
    const nextProposalNumber = this.proposalNumbers.shift()!;
    this.phase1State = {
      proposalNumber: nextProposalNumber,
      proposalsReceived: [],
    };
    for (const acceptor of this.acceptors) {
      this.sendMessage(acceptor, {
        type: '1a',
        proposalNumber: nextProposalNumber,
      });
    }
    this.log(`Sending proposal ${nextProposalNumber}`);
  }

  handleMessage(from: NodeAddr, msg: PaxosMsg) {
    if (msg.type !== '1b') return;
    if (!this.phase1State) {
      this.log(`I'm not in phase 1`);
      return;
    }
    if (msg.proposalNumber !== this.phase1State.proposalNumber) {
      this.log(`Doesn't match my proposal number`);
      return;
    }

    this.phase1State.proposalsReceived.push({
      acceptor: from,
      proposal: msg.highestProposalAccepted,
    });
    this.log('Proposals received:');
    this.phase1State.proposalsReceived.forEach((p) => {
      this.log(`  ${p.acceptor}: ${renderProposal(p.proposal)}`);
    });
    if (
      this.phase1State.proposalsReceived.length ===
      majority(this.acceptors.length)
    ) {
      this.log("That's a majority!");
      const myProposal: Proposal = {
        proposalNumber: this.phase1State.proposalNumber,
        value: 'value' + this.phase1State.proposalNumber,
      };
      const definedProposalsReceived = this.phase1State.proposalsReceived
        .map((p) => p.proposal)
        .filter(isDefined);
      if (definedProposalsReceived.length === 0) {
        this.log(`All null, introducing ${myProposal.value}`);
      } else {
        myProposal.value = _.maxBy(
          definedProposalsReceived,
          (p) => p.proposalNumber,
        )!.value;
        this.log(`Need to switch proposal to ${myProposal.value}`);
      }
      for (const acceptor of this.acceptors) {
        this.sendMessage(acceptor, { type: '2a', proposal: myProposal });
      }
      this.phase1State = undefined;
    }
  }
}

// # Acceptor

export class Acceptor extends Node<PaxosMsg> {
  highestProposalNumberSeen: number | undefined = undefined;
  highestProposalAccepted: Proposal | undefined = undefined;

  constructor(
    addr: NodeAddr,
    readonly learners: NodeAddr[],
  ) {
    super(addr);
  }

  handleMessage(from: NodeAddr, msg: PaxosMsg) {
    if (msg.type === '1a') {
      if (msg.proposalNumber <= (this.highestProposalNumberSeen ?? -Infinity)) {
        this.log("that's stale");
        return;
      }

      this.highestProposalNumberSeen = msg.proposalNumber;
      this.sendMessage(from, {
        type: '1b',
        proposalNumber: msg.proposalNumber,
        highestProposalAccepted: this.highestProposalAccepted,
      });
    } else if (msg.type === '2a') {
      if (
        msg.proposal.proposalNumber <
        (this.highestProposalNumberSeen ?? -Infinity)
      ) {
        this.log(
          `I promised not to accept anything below ${this.highestProposalNumberSeen}, that includes ${msg.proposal.proposalNumber}; ignoring!`,
        );
        return;
      }
      this.highestProposalAccepted = msg.proposal;
      for (const learner of this.learners) {
        this.sendMessage(learner, { type: '2b', proposal: msg.proposal });
      }
    }
  }

  renderState() {
    return (
      <>
        HP#: {this.highestProposalNumberSeen}, HA:{' '}
        {this.highestProposalAccepted
          ? renderProposal(this.highestProposalAccepted)
          : 'null'}
      </>
    );
  }
}

// # Learner

class Learner extends Node<PaxosMsg> {
  proposalsWithCounts: { proposal: Proposal; count: number }[] = [];

  constructor(
    addr: NodeAddr,
    readonly numAcceptors: number,
  ) {
    super(addr);
  }

  handleMessage(_from: NodeAddr, msg: PaxosMsg) {
    if (msg.type !== '2b') return;
    let proposalWithCount = this.proposalsWithCounts.find((p) =>
      _.isEqual(p.proposal, msg.proposal),
    );
    if (proposalWithCount) {
      proposalWithCount.count++;
    } else {
      proposalWithCount = { proposal: msg.proposal, count: 1 };
      this.proposalsWithCounts.push(proposalWithCount);
    }
    this.log(
      `Proposal ${renderProposal(msg.proposal)} has ` +
        `${proposalWithCount.count} vote${proposalWithCount.count === 1 ? '' : 's'}`,
    );
    if (proposalWithCount.count === majority(this.numAcceptors)) {
      this.log("That's a majority; it's chosen!");
    }
  }
}

// # Sim

const renderMessage = (m: PaxosMsg): string => {
  if (m.type === '1a') {
    return `${m.type}(${m.proposalNumber})`;
  } else if (m.type === '1b') {
    return `${m.type}(${m.proposalNumber}, ${renderProposal(m.highestProposalAccepted)})`;
  } else if (m.type === '2a') {
    return `${m.type}(${renderProposal(m.proposal)})`;
  } else if (m.type === '2b') {
    return `${m.type}(${renderProposal(m.proposal)})`;
  } else assertNever(m);
};

export function createPaxosSim(): Simulation<PaxosMsg> {
  const acceptors = ['A1', 'A2', 'A3'];
  const learners = ['L'];
  return createSimulation<PaxosMsg>({
    nodes: [
      new Proposer('P1', acceptors, [1, 3, 5]),
      new Proposer('P2', acceptors, [2, 4, 6]),
      new Acceptor('A1', learners),
      new Acceptor('A2', learners),
      new Acceptor('A3', learners),
      new Learner('L', 3),
    ],
    renderMessage,
    widget: PaxosWidget,
    widgetTitle: 'voting table',
  });
}
