import { useLayoutEffect, useRef, useState } from 'react';
import {
  findSender,
  findTimerSetter,
  getActivationNode,
  getAutonomousActions,
  messageStatus,
  rehydrate,
  timerStatus,
  type Simulation,
} from '../sim/engine';
import type { MessageId, NodeAddr, TimerId } from '../sim/types';
import { assertNever } from '../utils';

interface Props<Msg> {
  sim: Simulation<Msg>;
  onAction: (addr: NodeAddr, actionName: string) => void;
  onDeliver: (messageId: MessageId) => void;
  onDrop: (messageId: MessageId) => void;
  onTimerExpire: (timerId: TimerId) => void;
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
  onTimerExpire,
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

  const rowOf: Record<number, number> = {};
  const rowEvents: Record<number, number[]> = {};
  const rowHasCol: Record<number, Record<NodeAddr, boolean>> = {};
  let bottomRow = -1;

  sim.activations.forEach((act, idx) => {
    const node = getActivationNode(sim, act);
    let bump = bottomRow < 0;
    if (!bump && rowHasCol[bottomRow]?.[node]) bump = true;
    if (!bump && act.trigger.type === 'receive') {
      const senderIdx = findSender(sim, act.trigger.messageId);
      if (rowOf[senderIdx] === bottomRow) bump = true;
    }
    if (bump) bottomRow += 1;
    rowOf[idx] = bottomRow;
    rowHasCol[bottomRow] = rowHasCol[bottomRow] ?? {};
    rowHasCol[bottomRow][node] = true;
    (rowEvents[bottomRow] = rowEvents[bottomRow] ?? []).push(idx);
    lastRowInCol[node] = bottomRow;
  });

  const pendingIds = Object.keys(sim.messages).filter(
    (id) => messageStatus(sim, id).type === 'pending',
  );
  const pendingTargetRow: Record<MessageId, number> = {};
  for (const id of pendingIds) {
    const m = sim.messages[id];
    const sendRow = rowOf[findSender(sim, id)] ?? -1;
    const row = Math.max(lastRowInCol[m.to] + 1, sendRow + 1);
    pendingTargetRow[id] = row;
    lastRowInCol[m.to] = row;
  }

  const pendingTimerIds = Object.keys(sim.timers).filter(
    (id) => timerStatus(sim, id).type === 'pending',
  );
  const pendingTimerRow: Record<TimerId, number> = {};
  for (const id of pendingTimerIds) {
    const t = sim.timers[id];
    const setRow = rowOf[findTimerSetter(sim, id)] ?? -1;
    const row = Math.max(lastRowInCol[t.node] + 1, setRow + 1);
    pendingTimerRow[id] = row;
    lastRowInCol[t.node] = row;
  }

  const totalRows = Math.max(
    1,
    ...Object.values(lastRowInCol).map((r) => r + 1),
  );

  // Measure event cell heights so rows can grow to fit content.
  const cellRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [heights, setHeights] = useState<Record<number, number>>({});

  useLayoutEffect(() => {
    const measured: Record<number, number> = {};
    cellRefs.current.forEach((el, idx) => {
      measured[idx] = el.getBoundingClientRect().height;
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHeights((prev) => {
      const keys = new Set([
        ...Object.keys(prev).map(Number),
        ...Object.keys(measured).map(Number),
      ]);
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
  const rowBottomY = (row: number) => rowYs[row] + rowHeights[row] - CELL_PAD_Y;
  const cellBottomY = (row: number, activationIdx: number) => {
    const h = heights[activationIdx];
    if (h === undefined) return rowBottomY(row);
    return rowYs[row] + CELL_PAD_Y + h;
  };

  const arrows: React.ReactNode[] = [];
  const bgArrows: React.ReactNode[] = [];
  const pendingButtons: React.ReactNode[] = [];

  for (const id of Object.keys(sim.messages)) {
    const m = sim.messages[id];
    const msgLabel = labelFor(m.msg as Msg);
    const status = messageStatus(sim, id);

    const senderIdx = findSender(sim, id);
    const sendRow = rowOf[senderIdx];
    if (sendRow === undefined) continue;
    const startX = colCenterX(m.from);
    const startY = cellBottomY(sendRow, senderIdx);

    if (status.type === 'delivered') {
      const recvRow = rowOf[status.receiveActivationIdx];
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
          color="#2a6"
        />,
      );
    } else if (status.type === 'dropped') {
      const endX = colCenterX(m.to);
      const targetRow = sendRow + 1;
      const endY = targetRow < rowYs.length ? rowTopY(targetRow) : startY + 40;
      arrows.push(
        <ArrowLine
          key={id}
          x1={startX}
          y1={startY}
          x2={endX}
          y2={endY}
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
            left: endX + 8,
            top: endY - 12,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <span style={{ fontSize: 11, color: '#999' }}>{msgLabel}</span>
          <button
            className="deliver-btn"
            title="Deliver"
            onClick={() => onDeliver(id)}
          >
            ✓
          </button>
        </div>,
      );
    } else if (status.type === 'pending') {
      const endX = colCenterX(m.to);
      const endY = rowTopY(pendingTargetRow[id]);
      arrows.push(
        <ArrowLine
          key={id}
          x1={startX}
          y1={startY}
          x2={endX}
          y2={endY}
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
            alignItems: 'center',
            gap: 4,
          }}
        >
          <span style={{ fontSize: 11, color: '#c84' }}>{msgLabel}</span>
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
    } else assertNever(status);
  }

  for (const id of Object.keys(sim.timers)) {
    const t = sim.timers[id];
    const status = timerStatus(sim, id);
    const setterIdx = findTimerSetter(sim, id);
    const setRow = rowOf[setterIdx];
    if (setRow === undefined) continue;
    const colX = colCenterX(t.node);
    // Offset the self-loop slightly to the right so it's visible alongside cells.
    const startX = colX + 30;
    const startY = cellBottomY(setRow, setterIdx);
    const endX = startX;
    const tNode = sim.nodes[t.node];
    const timerLabel = tNode.renderTimer
      ? tNode.renderTimer(t.timer)
      : JSON.stringify(t.timer);

    if (status.type === 'fired') {
      const firedRow = rowOf[status.firedActivationIdx];
      if (firedRow === undefined) continue;
      const endY = rowTopY(firedRow);
      bgArrows.push(
        <ArrowLine
          key={`timer-${id}`}
          x1={startX}
          y1={startY}
          x2={endX}
          y2={endY}
          color="#cc8"
        />,
      );
    } else {
      const endY = rowTopY(pendingTimerRow[id]);
      bgArrows.push(
        <ArrowLine
          key={`timer-${id}`}
          x1={startX}
          y1={startY}
          x2={endX}
          y2={endY}
          color="#cc8"
          dashed
        />,
      );
      pendingButtons.push(
        <div
          key={`fire-${id}`}
          style={{
            position: 'absolute',
            left: endX + 8,
            top: endY - 12,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <span style={{ fontSize: 11, color: '#cc8' }}>{timerLabel}</span>
          <button
            className="deliver-btn"
            title="Expire timer"
            style={{ background: '#aa8' }}
            onClick={() => onTimerExpire(id)}
          >
            ⏰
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
        {bgArrows}
      </svg>

      {sim.activations.map((act, idx) => {
        const node = getActivationNode(sim, act);
        const col = columnIndex[node];
        const left = col * COLUMN_WIDTH + CELL_PAD_X;
        const top = rowTopY(rowOf[idx]);
        const liveNode = sim.nodes[node];
        const snapshotNode = liveNode.renderState
          ? rehydrate(liveNode, act.stateAfter)
          : null;
        const stateContent = snapshotNode?.renderState!();
        const logs = act.effects.flatMap((e) =>
          e.type === 'log' ? [e.message] : [],
        );
        return (
          <div
            key={idx}
            ref={(el) => {
              if (el) cellRefs.current.set(idx, el);
              else cellRefs.current.delete(idx);
            }}
            className={`event-cell event-${act.trigger.type}`}
            style={{
              position: 'absolute',
              left,
              top,
              width: COLUMN_WIDTH - CELL_PAD_X * 2,
            }}
          >
            <div className="event-title">
              {act.trigger.type === 'init'
                ? `▶ init`
                : act.trigger.type === 'action'
                  ? `▶ ${act.trigger.actionName}`
                  : act.trigger.type === 'receive'
                    ? `▶ ${labelFor(sim.messages[act.trigger.messageId].msg as Msg)}`
                    : (() => {
                        const tRec = sim.timers[act.trigger.timerId];
                        const tNode = sim.nodes[tRec.node];
                        const label = tNode.renderTimer
                          ? tNode.renderTimer(tRec.timer)
                          : JSON.stringify(tRec.timer);
                        return `⏰ ${label}`;
                      })()}
            </div>
            {logs.length > 0 && (
              <div className="event-logs">
                {logs.map((line, i) => (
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
        const actions = getAutonomousActions(node);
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
  label?: string;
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
      {label && (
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
      )}
    </g>
  );
}
