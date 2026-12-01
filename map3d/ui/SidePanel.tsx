// Side_Panel: one docked panel for everything that isn't the map.
// A selected table shows its Order_Panel; otherwise three tabs: Tables (all 8 at a glance),
// Orders (open orders, oldest first) and Activity (recent events). Billing shortcuts sit at the foot.
import { useState } from 'react';
import { useLiveStore } from '../hooks/useLiveStore.ts';
import { BillingBridge } from '../lib/bridge.ts';
import { money } from '../lib/format.ts';
import { findTable } from '../lib/layout.ts';
import { STATUS_META } from '../lib/status.ts';
import { EventsFeed } from './EventsFeed.tsx';
import { sel, statusStyle, useLiveMap } from './LiveMapContext.tsx';
import { OrderList } from './OrderList.tsx';
import { OrderPanel } from './OrderPanel.tsx';

type Tab = 'tables' | 'orders' | 'activity';

function TableCards() {
  const { store } = useLiveMap();
  const tables = useLiveStore(store, sel.tables);
  return (
    <div className="lm-tcards">
      {tables.map(t => {
        const o = t.primary;
        const count = o ? o.items.reduce((n, i) => n + i.qty, 0) : 0;
        return (
          <button key={t.number} type="button" className="lm-tcard" style={statusStyle(t.status)}
            onClick={() => store.select(t.number)}
            aria-label={`${findTable(t.number)?.label ?? `Table ${t.number}`}: ${STATUS_META[t.status].label}`}>
            <span className="lm-tcard-no">T{t.number}</span>
            <span className="lm-status"><span className="lm-dot" aria-hidden="true" />{STATUS_META[t.status].label}</span>
            <span className="lm-tcard-sub">
              {o ? <><b>{money(o.total)}</b> · {count} item{count === 1 ? '' : 's'}</> : `${findTable(t.number)?.seats ?? ''} seats`}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function SidePanel() {
  const { store, toBilling } = useLiveMap();
  const selected = useLiveStore(store, sel.selected);
  const count = useLiveStore(store, s => s.orders.length);
  const [tab, setTab] = useState<Tab>('tables');

  if (selected) {
    return (
      <aside className="lm-panel lm-sidepanel" aria-label="Order details">
        <OrderPanel table={selected} />
      </aside>
    );
  }

  const tabs: Array<[Tab, string]> = [['tables', 'Tables'], ['orders', `Orders (${count})`], ['activity', 'Activity']];
  return (
    <aside className="lm-panel lm-sidepanel" aria-label="Live floor">
      <div className="lm-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" className="lm-tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="lm-scroll" role="tabpanel">
        {tab === 'tables' && <TableCards />}
        {tab === 'orders' && <OrderList />}
        {tab === 'activity' && <EventsFeed />}
      </div>
      <div className="lm-sp-foot" role="group" aria-label="Billing shortcuts">
        <button type="button" className="lm-btn lm-btn-primary" onClick={() => toBilling(BillingBridge.newBill)}>＋ New bill</button>
        <button type="button" className="lm-btn" onClick={() => toBilling(BillingBridge.showQueue)}>Queue</button>
        <button type="button" className="lm-btn" onClick={() => toBilling(BillingBridge.openReports)}>Reports</button>
        <button type="button" className="lm-btn" onClick={() => toBilling(BillingBridge.openHistory)}>History</button>
      </div>
    </aside>
  );
}
