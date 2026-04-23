import { useEffect, useRef, type ComponentType } from 'react';
import type { Simulation } from '../sim/engine';

export type Widget<Msg> = ComponentType<{ sim: Simulation<Msg> }>;

export function WidgetPanel<Msg>({
  sim,
  widget: W,
  title,
  open,
  onOpenChange,
}: {
  sim: Simulation<Msg>;
  widget: Widget<Msg>;
  title?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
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

  return (
    <div ref={ref} className={`widget-panel ${open ? 'open' : 'closed'}`}>
      <div className="widget-header">
        <span className="widget-title">{title ?? 'widget'}</span>
        <button
          className="widget-toggle"
          onClick={() => onOpenChange(!open)}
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
