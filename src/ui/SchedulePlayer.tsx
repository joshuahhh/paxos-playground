import { useCallback, useEffect, useMemo } from 'react';
import { messageStatus, runSchedule, type Simulation } from '../sim/engine';
import type { Schedule, Step } from '../sim/types';
import { AutoPanel } from './AutoPanel';
import { Grid } from './Grid';
import { WidgetPanel } from './WidgetPanel';
import { usePersistedState } from '../util/usePersistedState';

interface Props<Msg> {
  createSim: () => Simulation<Msg>;
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  cursor: number;
  setCursor: (updater: (prev: number) => number) => void;
}

export function SchedulePlayer<Msg>({
  createSim,
  schedule,
  setSchedule,
  cursor,
  setCursor,
}: Props<Msg>) {
  const { sim, error, replayedSteps } = useMemo(
    () => runSchedule<Msg>(createSim, schedule.slice(0, cursor)),
    [createSim, schedule, cursor],
  );

  const pushStep = useCallback(
    (step: Step) => {
      setSchedule((s) => [...s.slice(0, cursor), step]);
      setCursor((c) => c + 1);
    },
    [cursor, setSchedule, setCursor],
  );

  const [autoOn, setAutoOn] = usePersistedState<boolean>(
    'auto-panel:on',
    false,
  );
  const [autoDelayMs, setAutoDelayMs] = usePersistedState<number>(
    'auto-panel:delayMs',
    300,
  );
  const [autoReliability, setAutoReliability] = usePersistedState<number>(
    'auto-panel:reliability',
    1,
  );

  useEffect(() => {
    if (!autoOn) return;
    const pendingIds = Object.keys(sim.messages).filter(
      (id) => messageStatus(sim, id).type === 'pending',
    );
    if (pendingIds.length === 0) return;
    const handle = setTimeout(() => {
      const id = pendingIds[Math.floor(Math.random() * pendingIds.length)];
      if (Math.random() < autoReliability) {
        pushStep({ type: 'receive', messageId: id });
      } else {
        pushStep({ type: 'drop', messageId: id });
      }
    }, autoDelayMs);
    return () => clearTimeout(handle);
  }, [autoOn, autoDelayMs, autoReliability, sim, pushStep]);

  return (
    <>
      {error && (
        <div className="trace-error">
          Replay halted after {replayedSteps}/{schedule.length} steps: {error}
        </div>
      )}
      <div className="grid-scroll">
        <Grid
          sim={sim}
          onAction={(node, actionName) =>
            pushStep({ type: 'action', node, actionName })
          }
          onDeliver={(messageId) => pushStep({ type: 'receive', messageId })}
          onDrop={(messageId) => pushStep({ type: 'drop', messageId })}
          onTimerExpire={(timerId) => pushStep({ type: 'timer', timerId })}
        />
        {sim.widget && <WidgetPanel sim={sim} />}
      </div>
      <AutoPanel
        settings={{ on: autoOn, delayMs: autoDelayMs, reliability: autoReliability }}
        setOn={setAutoOn}
        setDelayMs={setAutoDelayMs}
        setReliability={setAutoReliability}
      />
    </>
  );
}
