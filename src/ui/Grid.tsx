import { useLayoutEffect, useRef, useState } from 'react';
import type { Simulation } from '../sim/engine';
import type { MessageId, NodeAddr } from '../sim/types';

interface Props<Msg> {
  sim: Simulation<Msg>;
  onAction: (addr: NodeAddr, actionName: string) => void;
  onDeliver: (sendStepIdx: number, outIdx: number) => void;
  onDrop: (sendStepIdx: number, outIdx: number) => void;
}

const COLUMN_WIDTH = 220;
const MIN_ROW_HEIGHT = 60;
const HEADER_HEIGHT = 40;
const CELL_PAD_X = 16;
const CELL_PAD_Y = 14;

export function Grid<Msg>({
  sim,
  onAction,
  onDeliver,
  onDrop,
}: Props<Msg>) {
  const labelFor = (msg: Msg): string => sim.renderMessage(msg);

  const nodes = sim.nodeOrder;
  const columnIndex: Record<NodeAddr, number> = {};
  nodes.forEach((a, i) => (columnIndex[a] = i));

  // Event placement: keep a single "bottom row" and place each new event on
  // it, unless the event would collide with something already on that row —
  // either because its column is already occupied, or because (for a receive)
  // its causal predecessor is on that row. In those cases, start a new row.
  const lastRowInCol: Record<NodeAddr, number> = {};
  for (const a of nodes) lastRowInCol[a] = -1;

  const rowOf: Record<string, number> = {};
  const rowEvents: Record<number, string[]> = {};
  const rowHasCol: Record<number, Record<NodeAddr, boolean>> = {};
  let bottomRow = -1;

  for (const ev of sim.events) {
    let bump = bottomRow < 0;
    if (!bump && rowHasCol[bottomRow]?.[ev.node]) bump = true;
    if (!bump && ev.kind === 'receive') {
      const sendId = sim.messages[ev.messageId].sentAtEventId;
      if (rowOf[sendId] === bottomRow) bump = true;
    }
    if (bump) bottomRow += 1;
    rowOf[ev.id] = bottomRow;
    rowHasCol[bottomRow] = rowHasCol[bottomRow] ?? {};
    rowHasCol[bottomRow][ev.node] = true;
    (rowEvents[bottomRow] = rowEvents[bottomRow] ?? []).push(ev.id);
    lastRowInCol[ev.node] = bottomRow;
  }

  const pendingIds = Object.keys(sim.messages)
    .filter((id) => sim.messages[id].status.kind === 'pending')
    .sort(
      (a, b) => Number(a.split('_')[1] ?? 0) - Number(b.split('_')[1] ?? 0),
    );
  const pendingTargetRow: Record<MessageId, number> = {};
  for (const id of pendingIds) {
    const m = sim.messages[id];
    const sendRow = rowOf[m.sentAtEventId] ?? -1;
    const row = Math.max(lastRowInCol[m.to] + 1, sendRow + 1);
    pendingTargetRow[id] = row;
    lastRowInCol[m.to] = row;
  }

  const totalRows = Math.max(
    1,
    ...Object.values(lastRowInCol).map((r) => r + 1),
  );

  // Measure event cell heights so rows can grow to fit content.
  const cellRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [heights, setHeights] = useState<Record<string, number>>({});

  useLayoutEffect(() => {
    const measured: Record<string, number> = {};
    cellRefs.current.forEach((el, id) => {
      measured[id] = el.getBoundingClientRect().height;
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHeights((prev) => {
      const keys = new Set([...Object.keys(prev), ...Object.keys(measured)]);
      for (const k of keys) if (prev[k] !== measured[k]) return measured;
      return prev;
    });
  }, [sim]);

  const rowHeights: number[] = [];
  const rowYs: number[] = [];
  let y = HEADER_HEIGHT;
  for (let r = 0; r < totalRows; r++) {
    let maxCell = 0;
    for (const evId of rowEvents[r] ?? []) {
      const h = heights[evId];
      if (h !== undefined) maxCell = Math.max(maxCell, h);
    }
    const h = Math.max(MIN_ROW_HEIGHT, maxCell + CELL_PAD_Y * 2);
    rowHeights.push(h);
    rowYs.push(y);
    y += h;
  }
  const rowsBottom = y;
  const gridWidth = nodes.length * COLUMN_WIDTH;
  const gridHeight = rowsBottom + 80;

  const colCenterX = (addr: NodeAddr) =>
    columnIndex[addr] * COLUMN_WIDTH + COLUMN_WIDTH / 2;
  const rowTopY = (row: number) => rowYs[row] + CELL_PAD_Y;
  const rowBottomY = (row: number) =>
    rowYs[row] + rowHeights[row] - CELL_PAD_Y;
  const cellBottomY = (row: number, eventId: string) => {
    const h = heights[eventId];
    if (h === undefined) return rowBottomY(row);
    return rowYs[row] + CELL_PAD_Y + h;
  };

  const arrows: React.ReactNode[] = [];
  const pendingButtons: React.ReactNode[] = [];

  for (const id of Object.keys(sim.messages)) {
    const m = sim.messages[id];
    const msgLabel = labelFor(m.msg);

    const sendRow = rowOf[m.sentAtEventId];
    if (sendRow === undefined) continue;
    const startX = colCenterX(m.from);
    const startY = cellBottomY(sendRow, m.sentAtEventId);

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
    } else if (sim.hiddenMessages[id]) {
      const endX = colCenterX(m.to);
      const targetRow = sendRow + 1;
      const endY =
        targetRow < rowYs.length ? rowTopY(targetRow) : startY + 40;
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
      pendingButtons.push(
        <div
          key={`undrop-${id}`}
          className="undrop-zone"
          style={{
            position: 'absolute',
            left: endX - 16,
            top: endY - 16,
            width: 32,
            height: 32,
          }}
        >
          <button
            className="deliver-btn"
            title="Deliver"
            onClick={() => onDeliver(m.sentAtStepIdx, m.outIdx)}
          >
            ✓
          </button>
        </div>,
      );
    } else {
      const endX = colCenterX(m.to);
      const endY = rowTopY(pendingTargetRow[id]);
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
            onClick={() => onDeliver(m.sentAtStepIdx, m.outIdx)}
          >
            ✓
          </button>
          <button
            className="drop-btn"
            title="Drop"
            onClick={() => onDrop(m.sentAtStepIdx, m.outIdx)}
          >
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
            height: rowsBottom,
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
              height: rowsBottom - HEADER_HEIGHT,
              borderLeft: '1px solid #555',
            }}
          />
        </div>
      ))}

      {sim.events.map((ev) => {
        const col = columnIndex[ev.node];
        const left = col * COLUMN_WIDTH + CELL_PAD_X;
        const top = rowTopY(rowOf[ev.id]);
        const render = sim.nodes[ev.node].type.renderState;
        const stateContent = render ? render(ev.stateAfter as never) : null;
        return (
          <div
            key={ev.id}
            ref={(el) => {
              if (el) cellRefs.current.set(ev.id, el);
              else cellRefs.current.delete(ev.id);
            }}
            className={`event-cell event-${ev.kind}`}
            style={{
              position: 'absolute',
              left,
              top,
              width: COLUMN_WIDTH - CELL_PAD_X * 2,
            }}
          >
            <div className="event-title">
              {ev.kind === 'action'
                ? `▶ ${ev.actionName}`
                : `▶ ${labelFor(sim.messages[ev.messageId].msg)}`}
            </div>
            {ev.logs.length > 0 && (
              <div className="event-logs">
                {ev.logs.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            )}
            {stateContent != null && (
              <div className="event-state">{stateContent}</div>
            )}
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
        const actions = Object.keys(node.type.autonomousActions ?? {});
        const top = rowsBottom + 16;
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
