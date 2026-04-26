import { useCallback, useEffect, useRef, useState } from 'react';
import './App.css';
import type { Simulation } from './sim/engine';
import type { Schedule } from './sim/types';
import { DEFAULT_SIM, isSimKey, sims, type SimKey } from './sims';
import { SchedulePlayer } from './ui/SchedulePlayer';
import { usePersistedState } from './util/usePersistedState';

function readSimKeyFromUrl(): SimKey {
  const param = new URLSearchParams(location.search).get('sim');
  return param && isSimKey(param) ? param : DEFAULT_SIM;
}

function App() {
  const [simKey, setSimKey] = useState<SimKey>(readSimKeyFromUrl);
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set('sim', simKey);
    history.replaceState(null, '', url);
  }, [simKey]);

  const createSim = sims[simKey].create as () => Simulation<unknown>;

  const [schedule, setSchedule] = usePersistedState<Schedule>(
    'paxos-playground:schedule',
    [],
  );
  const [cursor, setCursor] = usePersistedState<number>(
    'paxos-playground:cursor',
    0,
  );

  // Reset on sim change (skip initial mount).
  const initialKeyRef = useRef(simKey);
  useEffect(() => {
    if (initialKeyRef.current === simKey) return;
    initialKeyRef.current = simKey;
    setSchedule([]);
    setCursor(0);
  }, [simKey, setSchedule, setCursor]);

  const undo = useCallback(
    () => setCursor((c) => Math.max(0, c - 1)),
    [setCursor],
  );
  const redo = useCallback(
    () => setCursor((c) => Math.min(schedule.length, c + 1)),
    [schedule.length, setCursor],
  );
  const reset = useCallback(() => {
    setSchedule([]);
    setCursor(0);
  }, [setSchedule, setCursor]);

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
        <h1>
          <span className="sim-switcher">
            <span className="sim-switcher-label">{sims[simKey].label}</span>
            <select
              className="sim-switcher-select"
              value={simKey}
              onChange={(e) => setSimKey(e.target.value as SimKey)}
            >
              {Object.entries(sims).map(([k, { label }]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </span>{' '}
          playground
        </h1>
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
      <SchedulePlayer
        createSim={createSim}
        schedule={schedule}
        setSchedule={setSchedule}
        cursor={cursor}
        setCursor={setCursor}
      />
    </div>
  );
}

export default App;
