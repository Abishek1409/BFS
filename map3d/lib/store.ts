// LiveStore: framework-free merged state for the Live Map (HUD, Map_Scene, List_View).
// Reads `liveMap/progress`, `liveMap/tables`, `.info/connected` and today's history from
// Firebase, plus today's bills from the Bill_History_Store. Firebase callbacks are
// coalesced with queueMicrotask into one snapshot rebuild. Owner actions (stage,
// occupied) are applied optimistically and rolled back with an error event on failure.
// Writes go only under `liveMap` through runTxn (Req 19.3).
import { avgPrepMinutes, billDate, historyDate, openCount, todaySales } from './counters.ts';
import { diffToEvents, errorEvent, pushEvents, updatePulses, PULSE_MS } from './events.ts';
import { PATHS, runTxn } from './firebase.ts';
import type { Database, DataSnapshot, EventType, Reference, SnapshotCb } from './firebase.ts';
import { defaultTableRecords, findTable } from './layout.ts';
import { isValidOrder, normalizeItem, normalizeTable } from './orders.ts';

/** Table number from a manual bill's customer name such as "Table 3" or "T3"; '' when none. */
export function tableFromName(v: unknown): string {
  const m = /^\s*(?:table|tbl|t)\s*[-#:.]?\s*0*(\d+)\s*$/i.exec(typeof v === 'string' ? v : '');
  return m ? m[1] : '';
}
import { asProgress, createFrom, isClosable, withStage } from './progress.ts';
import { deriveTableStatus } from './status.ts';
import type { BillRecord, LiveSnapshot, MapEvent, ProgressRecord, Pulse, Stage, TableRecord } from './types.ts';

export interface LiveStore {
  subscribe(cb: () => void): () => void;
  getSnapshot(): LiveSnapshot;
  select(table: string | null): void;
  setStage(orderId: string, s: Stage): Promise<void>;        // optimistic + rollback
  setOccupied(table: string, v: boolean): Promise<void>;     // optimistic + rollback
  dispose(): void;
}

export const BILL_SAVED_EVENT = 'bfs:bill-saved';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const log = (msg: string, err: unknown) => console.error('[live-map]', msg, err);

/** RTDB compat errors carry `code: 'PERMISSION_DENIED'` or a `permission_denied` message. */
export function isPermissionDenied(err: unknown): boolean {
  if (!isObj(err)) return false;
  const code = String(err.code ?? '').toUpperCase();
  const msg = String(err.message ?? '').toLowerCase();
  return code.includes('PERMISSION_DENIED') || msg.includes('permission_denied') || msg.includes('permission denied');
}

interface BillHistoryApi { getBillRecordsByDateRange(start: string, end: string): Promise<unknown[]>; }

export const QUEUE_CHANGED_EVENT = 'bfs:queue-changed';

/**
 * Open orders from this computer's billing queue (window.orderQueue), keyed by queue id.
 * A QR order is removed from Firebase once its bill prints, and manual bills never reach
 * Firebase, but the customer is still at the table until Cash / GPay is taken. Without this,
 * those tables would show as free.
 */
export function queueOrders(queue: unknown, t: number): Map<string, ProgressRecord> {
  const out = new Map<string, ProgressRecord>();
  if (!Array.isArray(queue)) return out;
  for (const row of queue) {
    if (!isObj(row) || row.payMethod) continue;                 // paid rows are done
    // Manual bills carry the table picked on the billing page; older ones only a "Table 3" customer name.
    const table = row.source === 'qr' ? normalizeTable(row.table) : normalizeTable(row.table) || tableFromName(row.customer);
    if (!table) continue;
    const items = (Array.isArray(row.items) ? row.items : []).map(normalizeItem).filter((i): i is NonNullable<typeof i> => i !== null);
    const billNo = row.billNo != null && row.billNo !== '' ? String(row.billNo) : undefined;
    const createdAt = Number(row.placedAt) || Number(row.printedAt) || t;
    const id = typeof row.serverId === 'string' && row.serverId ? row.serverId : `queue-${String(row.id)}`;
    const total = Number(row.amount);
    const p: ProgressRecord = {
      orderId: id,
      orderNo: billNo ?? String(row.orderNo ?? id),
      table,
      total: Number.isFinite(total) ? total : items.reduce((s, i) => s + i.total, 0),
      createdAt,
      items,
      // Bill printed: the table is waiting to pay. Not billed yet: the order is placed.
      stage: billNo ? 'served' : 'placed',
      placedAt: createdAt,
      paid: false,
      updatedAt: createdAt,
      fromQueue: true,
    };
    if (billNo) p.billNo = billNo;
    out.set(id, p);
  }
  return out;
}

function asBill(v: unknown): BillRecord | null {
  if (!isObj(v) || typeof v.date !== 'string' || typeof v.amount !== 'number' || !Number.isFinite(v.amount)) return null;
  return { billNo: String(v.billNo ?? ''), amount: v.amount, date: v.date };
}

/** Parse a `{ id: record }` node into Progress_Records, skipping malformed entries. */
function parseRecords(v: unknown): Map<string, ProgressRecord> {
  const out = new Map<string, ProgressRecord>();
  if (!isObj(v)) return out;
  for (const [id, raw] of Object.entries(v)) {
    const p = asProgress(id, raw);
    if (p) out.set(id, p);
  }
  return out;
}

/** `liveMap/tables` → always the 8 layout tables; built-in defaults when missing or empty (Req 18.3). */
function parseTables(v: unknown): TableRecord[] {
  const defaults = defaultTableRecords();
  if (!isObj(v) || Object.keys(v).length === 0) return defaults;
  // RTDB may return numeric keys as an array (index 0 empty).
  const node: Obj = Array.isArray(v) ? Object.fromEntries(v.map((x, i) => [String(i), x])) : v;
  return defaults.map(d => {
    const r = node[d.number];
    if (!isObj(r)) return d;
    return {
      number: d.number,
      label: typeof r.label === 'string' && r.label ? r.label : d.label,
      seats: typeof r.seats === 'number' && r.seats > 0 ? r.seats : d.seats,
      occupied: r.occupied === true,
    };
  });
}

export function createLiveStore(db: Database | null, now: () => number = Date.now): LiveStore {
  const listeners = new Set<() => void>();
  const subs: Array<() => void> = [];
  const today = now();

  // Server state
  let progress = new Map<string, ProgressRecord>();
  // Raw QR / waiter orders. The recorder copies them into `progress`, but until it has
  // (or when its write is blocked) they are shown from here as `placed`, so a new order
  // appears on the map immediately instead of waiting on another tab's write.
  let rawOrders = new Map<string, ProgressRecord>();
  let ordersReady = db === null;
  // This computer's billing queue: billed tables waiting for payment, manual "Table N" bills.
  let queued = new Map<string, ProgressRecord>();
  let queueSig = '';
  const denied = new Set<string>();
  let lastActive: ProgressRecord[] | null = null;     // last diffed active set (events)
  let tableRecords: TableRecord[] = defaultTableRecords();
  const history = new Map<string, ProgressRecord>();       // today's closed records
  let connected = false;
  let progressReady = db === null;
  let tablesReady = db === null;

  // Bills: keyed like billHistory.js recordId, so re-saves overwrite
  const bills = new Map<string, BillRecord>();
  let billsOk = false;

  // Optimistic overlays
  const stageOverlay = new Map<string, { stage: Stage; at: number }>();
  const occupiedOverlay = new Map<string, boolean>();

  let events: MapEvent[] = [];
  let pulses: Pulse[] = [];
  let selected: string | null = null;
  let pulseTimer: ReturnType<typeof setTimeout> | undefined;
  let scheduled = false;
  let disposed = false;
  let snapshot: LiveSnapshot = build();

  /** Active orders: progress records (with optimistic stages) plus raw orders not recorded yet. */
  function activeOrders(): ProgressRecord[] {
    const orders: ProgressRecord[] = [];
    for (const p of progress.values()) {
      const o = stageOverlay.get(p.orderId);
      const eff = o ? withStage(p, o.stage, o.at) : p;
      if (!isClosable(eff)) orders.push(eff);
    }
    for (const [id, p] of rawOrders) {
      if (!progress.has(id) && !history.has(id)) orders.push(p);
    }
    for (const [id, p] of queued) {
      if (!progress.has(id) && !rawOrders.has(id)) orders.push(p);
    }
    orders.sort((a, b) => a.createdAt - b.createdAt);
    return orders;
  }

  function build(): LiveSnapshot {
    const t = now();
    const orders = activeOrders();
    const tables = tableRecords.map(r => {
      const occ = occupiedOverlay.get(r.number);
      return deriveTableStatus(occ === undefined ? r : { ...r, occupied: occ }, orders);
    });
    return {
      connected,
      ready: progressReady && tablesReady && ordersReady,
      orders,
      tables,
      counters: {
        open: openCount(orders),
        avgPrepMin: avgPrepMinutes([...orders, ...history.values()], t),
        todaySales: todaySales(billsOk ? [...bills.values()] : null, t),
      },
      events,
      pulses: pulses.filter(p => t - p.at < PULSE_MS),
      selected,
      notice: denied.size
        ? `Cannot read ${[...denied].join(' and ')} from Firebase, so tables may show as free. Sign in with the shop account and check the Firebase rules.`
        : !db ? 'Firebase is not configured on this page, so only this computer\'s billing queue is shown.' : null,
    };
  }

  /** Coalesce bursts of callbacks into one rebuild + notify. */
  function schedule(): void {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (disposed) return;
      // New order / stage / paid events from the merged active set, once the first data is in.
      if (progressReady && ordersReady) {
        const next = activeOrders();
        if (lastActive) addEvents(diffToEvents(lastActive, next, now()));
        lastActive = next;
      }
      snapshot = build();
      for (const cb of [...listeners]) cb();
    });
  }

  function addEvents(added: MapEvent[]): void {
    if (!added.length) return;
    const t = now();
    events = pushEvents(events, added);
    pulses = updatePulses(pulses, added, t);
    // Rebuild once the oldest pulse expires, so pulses leave the snapshot on time.
    if (pulseTimer !== undefined) clearTimeout(pulseTimer);
    if (pulses.length) {
      const wait = Math.max(0, Math.min(...pulses.map(p => p.at + PULSE_MS - t)));
      pulseTimer = setTimeout(() => {
        pulseTimer = undefined;
        pulses = updatePulses(pulses, [], now());
        schedule();
      }, wait + 16);
    }
  }

  const tableOf = (orderId: string) => (progress.get(orderId) ?? rawOrders.get(orderId) ?? queued.get(orderId))?.table ?? '';
  const fail = (table: string, err: unknown) => {
    if (err) log(`write failed for table ${table}`, err);
    const text = !db
      ? 'Offline: Firebase is not configured'
      : isPermissionDenied(err)
        ? 'Firebase rules block liveMap/. Publish the Live Map rules'
        : `Couldn't update Table ${table || '?'}. Try again`;
    addEvents([errorEvent(table, text, now())]);
    schedule();
  };

  function listen(ref: Reference, event: EventType, cb: SnapshotCb, onCancel?: (err: Error) => void): void {
    ref.on(event, cb, err => { log(`listener ${event} failed`, err); onCancel?.(err); });
    subs.push(() => ref.off(event, cb));
  }

  function onProgress(snap: DataSnapshot): void {
    const next = parseRecords(snap.val());
    // Records leaving `progress` were closed into today's history (avg prep keeps them).
    for (const [id, p] of progress) if (!next.has(id)) history.set(id, p);
    // Drop overlays the server has caught up with, or whose record is gone.
    for (const [id, o] of stageOverlay) {
      const p = next.get(id);
      if (!p || p.stage === o.stage) stageOverlay.delete(id);
    }
    progress = next;
    progressReady = true;
    schedule();
  }

  function onOrders(snap: DataSnapshot): void {
    const v = snap.val();
    const next = new Map<string, ProgressRecord>();
    if (isObj(v)) {
      for (const [id, raw] of Object.entries(v)) {
        // Served or billed orders are finished at the counter; the recorder owns them.
        if (!isValidOrder(raw) || raw.status === 'served' || raw.status === 'billed') continue;
        const p = createFrom(id, raw, now());
        if (p) next.set(id, { ...p, placedAt: p.createdAt, updatedAt: p.createdAt });
      }
    }
    rawOrders = next;
    ordersReady = true;
    schedule();
  }

  function onTables(snap: DataSnapshot): void {
    tableRecords = parseTables(snap.val());
    for (const r of tableRecords) {
      if (occupiedOverlay.get(r.number) === r.occupied) occupiedOverlay.delete(r.number);
    }
    tablesReady = true;
    schedule();
  }

  // --- Firebase subscriptions (Req 15.1–15.3) ---
  if (db) {
    try {
      // A denied read must not leave the map stuck loading: fall back to defaults.
      const unblock = (which: 'progress' | 'tables' | 'orders') => () => {
        denied.add(which === 'orders' ? 'orders' : which === 'progress' ? 'order progress' : 'tables');
        if (which === 'progress') progressReady = true;
        else if (which === 'tables') tablesReady = true;
        else ordersReady = true;
        schedule();
      };
      listen(db.ref(PATHS.progress), 'value', onProgress, unblock('progress'));
      listen(db.ref(PATHS.orders), 'value', onOrders, unblock('orders'));
      listen(db.ref(PATHS.tables), 'value', onTables, unblock('tables'));
      listen(db.ref(PATHS.connected), 'value', snap => { connected = snap.val() === true; schedule(); });
      db.ref(PATHS.history(historyDate(today))).once('value').then(snap => {
        for (const [id, p] of parseRecords(snap.val())) if (!history.has(id)) history.set(id, p);
        schedule();
      }).catch(err => log('history read failed', err));
    } catch (err) {
      log('store subscriptions failed', err);
      progressReady = tablesReady = ordersReady = true;
    }
  }

  // --- Billing queue (same page): poll cheaply, and refresh at once when billing says so ---
  const readQueue = () => {
    try {
      const q = (globalThis as { orderQueue?: unknown }).orderQueue;
      const sig = JSON.stringify(Array.isArray(q) ? q.map(r => isObj(r) ? [r.id, r.serverId, r.billNo, r.payMethod, r.table, r.customer, r.amount, Array.isArray(r.items) ? r.items.length : 0] : null) : null);
      if (sig === queueSig) return;
      queueSig = sig;
      queued = queueOrders(q, now());
      schedule();
    } catch (err) {
      log('billing queue unreadable', err);
    }
  };
  readQueue();
  const queueTimer = setInterval(readQueue, 2000);
  subs.push(() => clearInterval(queueTimer));
  const winQ = globalThis as { addEventListener?: Window['addEventListener']; removeEventListener?: Window['removeEventListener'] };
  winQ.addEventListener?.(QUEUE_CHANGED_EVENT, readQueue);
  subs.push(() => winQ.removeEventListener?.(QUEUE_CHANGED_EVENT, readQueue));

  // --- Bill_History_Store (Req 9.3, 9.4) ---
  const billKey = (b: BillRecord) => `${b.date}_${b.billNo}`;
  const onBillSaved = (e: Event) => {
    const b = asBill((e as CustomEvent<unknown>).detail);
    if (!b) return;
    bills.set(billKey(b), b);
    schedule();
  };
  const win = globalThis as { BillHistory?: BillHistoryApi; addEventListener?: Window['addEventListener']; removeEventListener?: Window['removeEventListener'] };
  win.addEventListener?.(BILL_SAVED_EVENT, onBillSaved);
  subs.push(() => win.removeEventListener?.(BILL_SAVED_EVENT, onBillSaved));
  try {
    const day = billDate(today);
    const api = win.BillHistory;
    if (api) {
      api.getBillRecordsByDateRange(day, day).then(list => {
        for (const raw of list) {
          const b = asBill(raw);
          if (b && !bills.has(billKey(b))) bills.set(billKey(b), b);
        }
        billsOk = true;
        schedule();
      }).catch(err => log('bill history unavailable', err));
    }
  } catch (err) {
    log('bill history unavailable', err);
  }

  return {
    subscribe(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },

    getSnapshot: () => snapshot,

    select(table) {
      if (selected === table) return;
      selected = table;
      schedule();
    },

    async setStage(orderId, s) {
      const table = tableOf(orderId);
      // An order the recorder hasn't copied yet is created here from its raw order.
      const current = progress.get(orderId) ?? rawOrders.get(orderId);
      if (queued.has(orderId) && !current) {
        addEvents([errorEvent(table, 'This bill is already printed. Take Cash / GPay in the billing queue.', now())]);
        schedule();
        return;
      }
      if (!db || !current) return fail(table, null);
      const prev = stageOverlay.get(orderId);
      stageOverlay.set(orderId, { stage: s, at: now() });
      schedule();
      try {
        const res = await runTxn(db, PATHS.progressItem(orderId), raw => {
          if (raw == null) {
            // Not recorded yet: create it at the new stage. Closed meanwhile: nothing to update.
            return progress.has(orderId) || history.has(orderId) ? raw : withStage(current, s, now());
          }
          const p = asProgress(orderId, raw);
          return p ? withStage(p, s, now()) : undefined;
        });
        if (!res.committed) throw new Error('stage transaction aborted');
        // Overlay is cleared by the next progress value; drop it now if the record is gone.
        if (!progress.has(orderId)) stageOverlay.delete(orderId);
        schedule();
      } catch (err) {
        // Roll back to the state before this write (Req 8.4).
        if (stageOverlay.get(orderId)?.stage === s) {
          if (prev) stageOverlay.set(orderId, prev);
          else stageOverlay.delete(orderId);
        }
        fail(table, err);
      }
    },

    async setOccupied(table, v) {
      const slot = findTable(table);
      if (!db || !slot) return fail(table, null);
      const prev = occupiedOverlay.get(table);
      occupiedOverlay.set(table, v);
      schedule();
      try {
        await runTxn(db, PATHS.table(table), raw => {
          const base = isObj(raw) ? raw : { number: slot.number, label: slot.label, seats: slot.seats };
          return { ...base, occupied: v };
        });
        schedule();
      } catch (err) {
        if (occupiedOverlay.get(table) === v) {
          if (prev === undefined) occupiedOverlay.delete(table);
          else occupiedOverlay.set(table, prev);
        }
        fail(table, err);
      }
    },

    dispose() {
      disposed = true;
      if (pulseTimer !== undefined) clearTimeout(pulseTimer);
      for (const off of subs) off();
      subs.length = 0;
      listeners.clear();
    },
  };
}
