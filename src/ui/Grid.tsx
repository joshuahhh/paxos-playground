import type { Simulation } from '../sim/engine';
import type { MessageId, NodeAddr } from '../sim/types';

interface Props<Msg> {
  sim: Simulation<Msg>;
  onAction: (addr: NodeAddr, actionName: string) => void;
  onDeliver: (messageId: MessageId) => void;
  onDrop: (messageId: MessageId) => void;
}

const COLUMN_WIDTH = 220;
const ROW_HEIGHT = 64;
const HEADER_HEIGHT = 40;
const CELL_PAD_X = 16;
const CELL_PAD_Y = 8;

export function Grid<Msg>({ sim, onAction, onDeliver, onDrop }: Props<Msg>) {
  const labelFor = (msg: Msg): string => sim.renderMessage(msg);

  const nodes = sim.nodeOrder;
  const columnIndex: Record<NodeAddr, number> = {};
  nodes.forEach((a, i) => (columnIndex[a] = i));

  const rowOf: Record<string, number> = {};
  sim.events.forEach((ev, i) => (rowOf[ev.id] = i));
  const maxRows = sim.events.length;

  const pendingByNode: Record<NodeAddr, MessageId[]> = {};
  for (const a of nodes) pendingByNode[a] = [];
  for (const id of Object.keys(sim.messages)) {
    const m = sim.messages[id];
    if (m.status.kind === 'pending') pendingByNode[m.to].push(id);
  }
  const maxPending = Math.max(0, ...nodes.map((a) => pendingByNode[a].length));
  const pendingRows = Math.max(1, maxPending);

  const gridWidth = nodes.length * COLUMN_WIDTH;
  const gridHeight =
    HEADER_HEIGHT + maxRows * ROW_HEIGHT + pendingRows * ROW_HEIGHT + 80;

  const colCenterX = (addr: NodeAddr) =>
    columnIndex[addr] * COLUMN_WIDTH + COLUMN_WIDTH / 2;
  const rowTopY = (row: number) => HEADER_HEIGHT + row * ROW_HEIGHT + CELL_PAD_Y;
  const rowBottomY = (row: number) =>
    HEADER_HEIGHT + (row + 1) * ROW_HEIGHT - CELL_PAD_Y;

  const arrows: React.ReactNode[] = [];
  const pendingButtons: React.ReactNode[] = [];

  for (const id of Object.keys(sim.messages)) {
    const m = sim.messages[id];
    const msgLabel = labelFor(m.msg);

    const sendRow = rowOf[m.sentAtEventId];
    if (sendRow === undefined) continue;
    const startX = colCenterX(m.from);
    const startY = rowBottomY(sendRow);

    if (m.status.kind === 'delivered') {
      const recvRow = rowOf[m.status.receiveEventId];
      if (recvRow === undefined) continue;
      const endX = colCenterX(m.to);
      const endY = rowTopY(recvRow);
      arrows.push(
        <ArrowLine
          key={id}
          x1={startX}
          y1={startY}
          x2={endX}
          y2={endY}
          label={msgLabel}
          color="#2a6"
        />,
      );
    } else if (m.status.kind === 'dropped') {
      const endX = colCenterX(m.to);
      const endY = startY + 40;
      arrows.push(
        <ArrowLine
          key={id}
          x1={startX}
          y1={startY}
          x2={endX}
          y2={endY}
          label={msgLabel}
          color="#666"
          dashed
        />,
      );
    } else {
      const pendingIdx = pendingByNode[m.to].indexOf(id);
      const endX = colCenterX(m.to);
      const endY =
        HEADER_HEIGHT + maxRows * ROW_HEIGHT + (pendingIdx + 0.5) * ROW_HEIGHT;
      arrows.push(
        <ArrowLine
          key={id}
          x1={startX}
          y1={startY}
          x2={endX}
          y2={endY}
          label={msgLabel}
          color="#c84"
        />,
      );
      pendingButtons.push(
        <div
          key={`btns-${id}`}
          style={{
            position: 'absolute',
            left: endX + 8,
            top: endY - 12,
            display: 'flex',
            gap: 4,
          }}
        >
          <button
            className="deliver-btn"
            title="Deliver"
            onClick={() => onDeliver(id)}
          >
            ✓
          </button>
          <button className="drop-btn" title="Drop" onClick={() => onDrop(id)}>
            ✕
          </button>
        </div>,
      );
    }
  }

  return (
    <div
      className="sim-grid"
      style={{
        position: 'relative',
        width: gridWidth,
        minHeight: gridHeight,
      }}
    >
      {nodes.map((addr, i) => (
        <div
          key={`col-${addr}`}
          style={{
            position: 'absolute',
            left: i * COLUMN_WIDTH,
            top: 0,
            width: COLUMN_WIDTH,
            height:
              HEADER_HEIGHT + maxRows * ROW_HEIGHT + pendingRows * ROW_HEIGHT,
            borderLeft: i > 0 ? '1px dashed #333' : 'none',
          }}
        >
          <div className="col-header">{addr}</div>
          <div
            style={{
              position: 'absolute',
              left: COLUMN_WIDTH / 2,
              top: HEADER_HEIGHT,
              width: 0,
              height: maxRows * ROW_HEIGHT + pendingRows * ROW_HEIGHT,
              borderLeft: '1px solid #555',
            }}
          />
        </div>
      ))}

      {sim.events.map((ev, row) => {
        const col = columnIndex[ev.node];
        const left = col * COLUMN_WIDTH + CELL_PAD_X;
        const top = rowTopY(row);
        const stateStr =
          sim.nodes[ev.node].type.renderState?.(ev.stateAfter as never) ??
          JSON.stringify(ev.stateAfter);
        return (
          <div
            key={ev.id}
            className={`event-cell event-${ev.kind}`}
            style={{
              position: 'absolute',
              left,
              top,
              width: COLUMN_WIDTH - CELL_PAD_X * 2,
              height: ROW_HEIGHT - CELL_PAD_Y * 2,
            }}
          >
            <div className="event-title">
              {ev.kind === 'action'
                ? `▶ ${ev.actionName}`
                : `◀ recv ${labelFor(sim.messages[ev.messageId].msg)}`}
            </div>
            <div className="event-state">{stateStr}</div>
          </div>
        );
      })}

      <svg
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: gridWidth,
          height: gridHeight,
          pointerEvents: 'none',
        }}
      >
        <defs>
          <marker
            id="arrowhead"
            markerWidth="10"
            markerHeight="10"
            refX="8"
            refY="3"
            orient="auto"
          >
            <path d="M0,0 L0,6 L8,3 z" fill="currentColor" />
          </marker>
        </defs>
        {arrows}
      </svg>

      {pendingButtons}

      {nodes.map((addr, i) => {
        const node = sim.nodes[addr];
        const actions = Object.keys(node.type.autonomousActions);
        const top =
          HEADER_HEIGHT + maxRows * ROW_HEIGHT + pendingRows * ROW_HEIGHT + 16;
        return (
          <div
            key={`actions-${addr}`}
            style={{
              position: 'absolute',
              left: i * COLUMN_WIDTH + CELL_PAD_X,
              top,
              width: COLUMN_WIDTH - CELL_PAD_X * 2,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {actions.map((a) => (
              <button
                key={a}
                className="action-btn"
                onClick={() => onAction(addr, a)}
              >
                {a}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function ArrowLine({
  x1,
  y1,
  x2,
  y2,
  label,
  color,
  dashed,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  color: string;
  dashed?: boolean;
}) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return (
    <g style={{ color }}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={1.5}
        strokeDasharray={dashed ? '4 3' : undefined}
        markerEnd="url(#arrowhead)"
      />
      <text
        x={mx}
        y={my - 4}
        textAnchor="middle"
        fontSize={11}
        fill={color}
        style={{ paintOrder: 'stroke', stroke: '#1a1a1a', strokeWidth: 3 }}
      >
        {label}
      </text>
    </g>
  );
}
