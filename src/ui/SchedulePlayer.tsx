import { useCallback, useMemo } from 'react';
import { runSchedule, type Simulation } from '../sim/engine';
import type { Schedule, Step } from '../sim/types';
import { Grid } from './Grid';
import { WidgetPanel } from './WidgetPanel';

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
            pushStep({ kind: 'action', node, actionName })
          }
          onDeliver={(messageId) => pushStep({ kind: 'receive', messageId })}
          onDrop={(messageId) => pushStep({ kind: 'drop', messageId })}
          onTimerExpire={(timerId) => pushStep({ kind: 'timer', timerId })}
        />
        {sim.widget && <WidgetPanel sim={sim} />}
      </div>
    </>
  );
}
