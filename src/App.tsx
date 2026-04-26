import { useCallback, useEffect } from 'react';
import './App.css';
import { createPaxosSim } from './sim/paxos';
import type { Schedule } from './sim/types';
import { SchedulePlayer } from './ui/SchedulePlayer';
import { usePersistedState } from './util/usePersistedState';

const createSim = createPaxosSim;

function App() {
  const [schedule, setSchedule] = usePersistedState<Schedule>(
    'paxos-playground:schedule',
    [],
  );
  const [cursor, setCursor] = usePersistedState<number>(
    'paxos-playground:cursor',
    0,
  );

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
