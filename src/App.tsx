import { useCallback, useEffect, useMemo, useState } from 'react';
import './App.css';
import { traceFromSchedule, type Simulation } from './sim/engine';
import { createPaxosSim } from './sim/Paxos';
import type { Schedule, Step } from './sim/types';
import { Grid } from './ui/Grid';
import { PaxosWidget } from './ui/PaxosWidget';
import { WidgetPanel, type Widget } from './ui/WidgetPanel';

const createSim = createPaxosSim;
type Msg = ReturnType<typeof createSim> extends Simulation<infer M> ? M : never;

// Set to a component to show a widget in the bottom-right corner, or `null`.
const widget: Widget<Msg> | null = PaxosWidget;
const widgetTitle = 'voting table';

const STORAGE_KEY = 'paxos-playground:v1';
const SETTINGS_KEY = 'paxos-playground:settings:v1';

interface Persisted {
  schedule: Schedule;
  cursor: number;
}

interface Settings {
  widgetOpen: boolean;
}

const DEFAULT_SETTINGS: Settings = { widgetOpen: true };

function loadPersisted(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Persisted;
      if (Array.isArray(parsed.schedule) && typeof parsed.cursor === 'number') {
        return {
          schedule: parsed.schedule,
          cursor: Math.min(parsed.cursor, parsed.schedule.length),
        };
      }
    }
  } catch {
    /* fall through */
  }
  return { schedule: [], cursor: 0 };
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
    }
  } catch {
    /* fall through */
  }
  return DEFAULT_SETTINGS;
}

function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  const [{ schedule, cursor }, setState] = useState<Persisted>(loadPersisted);
  const setSchedule = (s: Schedule | ((prev: Schedule) => Schedule)) =>
    setState((p) => ({
      ...p,
      schedule: typeof s === 'function' ? s(p.schedule) : s,
    }));
  const setCursor = (c: number | ((prev: number) => number)) =>
    setState((p) => ({
      ...p,
      cursor: typeof c === 'function' ? c(p.cursor) : c,
    }));

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schedule, cursor }));
  }, [schedule, cursor]);

  const trace = useMemo(
    () => traceFromSchedule<Msg>(createSim, schedule.slice(0, cursor)),
    [schedule, cursor],
  );
  const sim = trace.sim;

  const pushStep = useCallback(
    (step: Step) => {
      setSchedule((s) => [...s.slice(0, cursor), step]);
      setCursor((c) => c + 1);
    },
    [cursor],
  );

  const undo = useCallback(() => setCursor((c) => Math.max(0, c - 1)), []);
  const redo = useCallback(
    () => setCursor((c) => Math.min(schedule.length, c + 1)),
    [schedule.length],
  );
  const reset = useCallback(() => {
    setSchedule([]);
    setCursor(0);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.key === 'z' && e.shiftKey) || e.key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Paxos playground</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={undo} disabled={cursor === 0}>
            undo
          </button>
          <button onClick={redo} disabled={cursor === schedule.length}>
            redo
          </button>
          <button onClick={reset}>reset</button>
        </div>
      </header>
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
        {widget && (
          <WidgetPanel
            sim={sim}
            widget={widget}
            title={widgetTitle}
            open={settings.widgetOpen}
            onOpenChange={(widgetOpen) =>
              setSettings((s) => ({ ...s, widgetOpen }))
            }
          />
        )}
      </div>
    </div>
  );
}

export default App;
