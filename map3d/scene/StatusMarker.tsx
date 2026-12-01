// Floating card above a table (Req 6.1–6.4). A table with an order shows what is on it:
// each item × qty, the order total and the elapsed time. Free / occupied tables show a small
// pill. The elapsed time refreshes from the shared 1 Hz clock.
import { Html } from '@react-three/drei/web/Html.js';
import { useNow } from '../hooks/useNow.ts';
import { elapsed, money, shortOrderNo } from '../lib/format.ts';
import { STATUS_META } from '../lib/status.ts';
import type { TableView } from '../lib/types.ts';
import { statusStyle } from '../ui/LiveMapContext.tsx';

const MAX_LINES = 4;

function OrderCard({ t, label }: { t: TableView; label: string }) {
  const now = useNow();
  const o = t.primary!;
  const shown = o.items.slice(0, MAX_LINES);
  const more = o.items.length - shown.length;
  return (
    <>
      <div className="lm-card-head">
        <span className="lm-dot" />
        <b>{label}</b>
        <span className="lm-card-status">{t.status === 'needs_bill' && o.billNo ? 'Waiting for payment' : STATUS_META[t.status].label}</span>
        {/* An open order locks the table until the counter takes payment. */}
        <span className="lm-lock" title="Locked until paid">🔒</span>
      </div>
      <ul className="lm-card-items">
        {shown.map((it, i) => (
          <li key={i}><span>{it.emoji ? `${it.emoji} ` : ''}{it.name}{it.takeaway ? ' 🛍' : ''}</span><span>× {it.qty}</span></li>
        ))}
        {more > 0 && <li className="lm-card-more">+{more} more item{more === 1 ? '' : 's'}</li>}
      </ul>
      <div className="lm-card-foot">
        <span className="lm-card-total">{money(o.total)}</span>
        <span className="lm-marker-time">
          {o.billNo ? `Bill #${o.billNo}` : `#${shortOrderNo(o.orderNo)}`} · {elapsed(o.createdAt, now)}
        </span>
      </div>
      {(t.extraOrders > 0 || t.paid) && (
        <div className="lm-card-badges">
          {t.extraOrders > 0 && <span className="lm-badge">+{t.extraOrders} order{t.extraOrders === 1 ? '' : 's'}</span>}
          {t.paid && <span className="lm-badge lm-badge-paid">Paid</span>}
        </div>
      )}
    </>
  );
}

export function StatusMarker({ t, label, height }: { t: TableView; label: string; height: number }) {
  return (
    // Anchored at its bottom edge so a taller card grows upwards, away from the guests.
    <Html position={[0, height, 0]} distanceFactor={10} zIndexRange={[20, 0]} pointerEvents="none"
      style={{ transform: 'translate(-50%, -100%)' }}>
      <div className={t.primary ? 'lm-marker lm-marker-card' : 'lm-marker'} style={statusStyle(t.status)} aria-hidden="true">
        {t.primary ? <OrderCard t={t} label={label} /> : (
          <>
            <span className="lm-dot" />
            <span className="lm-marker-no">{label}</span>
            {t.status === 'occupied' && <span className="lm-card-status">Occupied</span>}
          </>
        )}
      </div>
    </Html>
  );
}
