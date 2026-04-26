import { useEffect, useRef } from 'react';
import type { Simulation } from '../sim/engine';
import { usePersistedState } from '../util/usePersistedState';

export function WidgetPanel<Msg>({ sim }: { sim: Simulation<Msg> }) {
  const [open, setOpen] = usePersistedState<boolean>('widget-panel:open', true);

  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new ResizeObserver(() => {
      document.documentElement.style.setProperty(
        '--widget-height',
        `${el.offsetHeight}px`,
      );
    });
    obs.observe(el);
    return () => {
      obs.disconnect();
      document.documentElement.style.removeProperty('--widget-height');
    };
  }, []);

  if (!sim.widget) return null;
  const W = sim.widget;

  return (
    <div ref={ref} className={`widget-panel ${open ? 'open' : 'closed'}`}>
      <div className="widget-header">
        <span className="widget-title">{sim.widgetTitle ?? 'widget'}</span>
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
          <W sim={sim} />
        </div>
      )}
    </div>
  );
}
