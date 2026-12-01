// Top_Bar: the only toolbar. Brand + live status, the three counters, the colour legend,
// and the map controls (reset camera, list view, close) (Req 9, 14.5, 15.2, 15.3).
import { useEffect, useRef, useState } from 'react';
import { useLiveStore } from '../hooks/useLiveStore.ts';
import { PULSE_MS } from '../lib/events.ts';
import { money } from '../lib/format.ts';
import type { LiveSnapshot } from '../lib/types.ts';
import { Legend } from './Legend.tsx';
import { sel, useLiveMap } from './LiveMapContext.tsx';

/** Timestamp of the newest 'new' event, used to flash the open counter. */
const lastNewAt = (s: LiveSnapshot) => s.events.find(e => e.kind === 'new')?.at ?? 0;

function useFlash(trigger: number): boolean {
  const [on, setOn] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }   // no flash for orders present at open
    if (!trigger) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), PULSE_MS);
    return () => clearTimeout(t);
  }, [trigger]);
  return on;
}

export function TopBar() {
  const { store, setView, listShown, listForced, toggleList, sceneFailed, retryScene, resetView } = useLiveMap();
  const counters = useLiveStore(store, sel.counters);
  const connected = useLiveStore(store, sel.connected);
  const ready = useLiveStore(store, sel.ready);
  const flash = useFlash(useLiveStore(store, lastNewAt));
  const avg = counters.avgPrepMin;
  const notice = useLiveStore(store, sel.notice);

  return (
    <>
    <header className="lm-panel lm-topbar" aria-label="Live Map status">
      <div className="lm-tb-brand">
        <span className="lm-brand">Live Floor</span>
        <span className={connected ? 'lm-pill' : 'lm-pill lm-pill-off'} role="status">
          {connected ? 'Live' : ready ? 'Offline' : 'Connecting…'}
        </span>
      </div>

      <div className="lm-stats">
        <div className={flash ? 'lm-stat lm-flash' : 'lm-stat'} aria-live="polite">
          <b>{counters.open}</b><span>Open orders</span>
        </div>
        <div className="lm-stat">
          <b>{avg == null ? '—' : `${Math.round(avg)}m`}</b><span>Avg prep</span>
        </div>
        <div className="lm-stat">
          <b>{money(counters.todaySales)}</b><span>Today's sales</span>
        </div>
      </div>

      <Legend />

      <div className="lm-tb-actions" role="group" aria-label="Map controls">
        {sceneFailed ? (
          <button type="button" className="lm-btn" onClick={retryScene}>Retry 3D</button>
        ) : (
          <>
            <button type="button" className="lm-btn" onClick={resetView} disabled={listShown} title="Reset camera">⟲ Reset view</button>
            <button type="button" className="lm-btn" onClick={toggleList} disabled={listForced}
              aria-pressed={listShown} title="Switch between the 3D map and a table grid">
              {listShown ? '🧊 3D' : '☰ Grid'}
            </button>
          </>
        )}
        <button type="button" className="lm-btn lm-btn-icon" onClick={() => setView('closed')} aria-label="Close Live Map">✕</button>
      </div>
    </header>
    {notice && <div className="lm-panel lm-notice" role="alert">⚠️ {notice}</div>}
    </>
  );
}
