import { usePersistedState } from '../util/usePersistedState';

export interface AutoSettings {
  on: boolean;
  delayMs: number;
  reliability: number;
}

export function AutoPanel({
  settings,
  setOn,
  setDelayMs,
  setReliability,
}: {
  settings: AutoSettings;
  setOn: (updater: (prev: boolean) => boolean) => void;
  setDelayMs: (updater: (prev: number) => number) => void;
  setReliability: (updater: (prev: number) => number) => void;
}) {
  const [open, setOpen] = usePersistedState<boolean>('auto-panel:open', true);
  const { on, delayMs, reliability } = settings;

  return (
    <div className={`auto-panel ${open ? 'open' : 'closed'}`}>
      <div className="widget-header">
        <span className="widget-title">auto</span>
        <button
          className="widget-toggle"
          onClick={() => setOpen((o) => !o)}
          title={open ? 'Minimize' : 'Maximize'}
        >
          {open ? '–' : '+'}
        </button>
      </div>
      {open && (
        <div className="widget-body">
          <div className="auto-row">
            <label className="auto-toggle">
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => setOn(() => e.target.checked)}
              />
              <span>auto-deliver</span>
            </label>
          </div>
          <div className="auto-row">
            <label className="auto-label">delay</label>
            <input
              type="range"
              min={0}
              max={2000}
              step={50}
              value={delayMs}
              onChange={(e) => setDelayMs(() => Number(e.target.value))}
            />
            <span className="auto-value">{delayMs}ms</span>
          </div>
          <div className="auto-row">
            <label className="auto-label">reliability</label>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(reliability * 100)}
              onChange={(e) =>
                setReliability(() => Number(e.target.value) / 100)
              }
            />
            <span className="auto-value">{Math.round(reliability * 100)}%</span>
          </div>
        </div>
      )}
    </div>
  );
}
