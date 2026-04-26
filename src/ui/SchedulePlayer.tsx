import { useCallback, useMemo } from 'react';
import { traceFromSchedule, type Simulation } from '../sim/engine';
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
  const trace = useMemo(
    () => traceFromSchedule<Msg>(createSim, schedule.slice(0, cursor)),
    [createSim, schedule, cursor],
  );
  const sim = trace.sim;

  const pushStep = useCallback(
    (step: Step) => {
      setSchedule((s) => [...s.slice(0, cursor), step]);
      setCursor((c) => c + 1);
    },
    [cursor, setSchedule, setCursor],
  );

  return (
    <>
      {trace.error && (
        <div className="trace-error">
          Replay halted after {trace.replayedSteps}/{schedule.length} steps:{' '}
          {trace.error}
        </div>
      )}
      <div className="grid-scroll">
        <Grid
          sim={sim}
          onAction={(addr, actionName) =>
            pushStep({ kind: 'action', addr, actionName })
          }
          onDeliver={(sendStepIdx, outIdx) =>
            pushStep({ kind: 'deliver', sendStepIdx, outIdx })
          }
          onDrop={(sendStepIdx, outIdx) =>
            pushStep({ kind: 'drop', sendStepIdx, outIdx })
          }
        />
        {sim.widget && <WidgetPanel sim={sim} />}
      </div>
    </>
  );
}
