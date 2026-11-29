// Recorder end to end on an in-memory database: a waiter order locks its table on the map,
// the printed bill shows its number, and Cash / GPay closes the order and frees the table.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database, DataSnapshot, EventType, Reference, SnapshotCb } from '../../map3d/lib/firebase.ts';
import { startRecorder } from '../../map3d/lib/recorder.ts';

type Obj = Record<string, unknown>;
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const parts = (path: string) => path.split('/').filter(Boolean);

function fakeDb() {
  let root: Obj = {};
  const subs: { path: string; event: EventType; cb: SnapshotCb; last?: string; known?: Set<string> }[] = [];

  const get = (path: string): unknown => parts(path).reduce<unknown>((n, k) => (n && typeof n === 'object' ? (n as Obj)[k] : undefined), root);
  const put = (path: string, value: unknown) => {
    const ks = parts(path);
    let n = root;
    ks.slice(0, -1).forEach(k => { if (!n[k] || typeof n[k] !== 'object') n[k] = {}; n = n[k] as Obj; });
    const last = ks[ks.length - 1];
    if (value === null || value === undefined) delete n[last]; else n[last] = clone(value);
  };
  const snap = (key: string | null, v: unknown): DataSnapshot => ({ key, val: () => clone(v ?? null), exists: () => v != null });

  function notify() {
    for (const s of subs) {
      const v = get(s.path);
      if (s.event === 'value') {
        const j = JSON.stringify(v ?? null);
        if (j !== s.last) { s.last = j; s.cb(snap(parts(s.path).pop() ?? null, v)); }
      } else if (s.event === 'child_added') {
        const kids = v && typeof v === 'object' ? Object.keys(v as Obj) : [];
        for (const k of kids) if (!s.known!.has(k)) { s.known!.add(k); s.cb(snap(k, (v as Obj)[k])); }
      }
    }
  }

  const ref = (path = ''): Reference => ({
    key: parts(path).pop() ?? null,
    on(event, cb) {
      const s = { path, event, cb, known: new Set<string>() };
      subs.push(s);
      notify();
      return cb;
    },
    off(event, cb) {
      const i = subs.findIndex(s => s.path === path && s.event === event && s.cb === cb);
      if (i >= 0) subs.splice(i, 1);
    },
    once: async () => snap(parts(path).pop() ?? null, get(path)),
    set: async v => { put(path, v); notify(); },
    update: async vals => { for (const [k, v] of Object.entries(vals)) put(`${path}/${k}`, v); notify(); },
    remove: async () => { put(path, null); notify(); },
    transaction: async (fn, done) => {
      const next = fn(clone(get(path) ?? null));
      const committed = next !== undefined;
      if (committed) { put(path, next); notify(); }
      done?.(null, committed, snap(parts(path).pop() ?? null, get(path)));
    },
  });

  return { db: { ref } as Database, get, put: (p: string, v: unknown) => { put(p, v); notify(); } };
}

const settle = () => new Promise(r => setTimeout(r, 20));

test('waiter order locks the table; billing keeps it locked; payment closes and unlocks it', async () => {
  const { db, get, put } = fakeDb();
  put('liveMap/tables/2', { number: '2', label: 'Table 2', seats: 4, occupied: false });
  const stop = startRecorder(db, { now: () => 1_800_000_000_000 });

  // Waiter app order (uses `timestamp`, not `createdAt`)
  put('orders/o1', { table: '2', status: 'pending', uid: 'u', timestamp: 1_799_999_990_000,
    items: [{ name: 'Mint Mojito', price: 70, qty: 2 }] });
  await settle();
  assert.equal((get('liveMap/progress/o1') as Obj).table, '2');
  assert.equal(get('liveMap/tables/2/occupied'), true, 'table locked on new order');

  // Counter prints the bill: order leaves `orders`, bill number appears, table stays locked
  put('orderStatus/o1', { billNo: 12, status: 'billed' });
  put('orders/o1', null);
  await settle();
  const billed = get('liveMap/progress/o1') as Obj;
  assert.equal(billed.billNo, '12');
  assert.equal(billed.paid, false);
  assert.equal(get('liveMap/tables/2/occupied'), true, 'still locked after billing');

  // Counter takes GPay: order closes into history and the table is free
  put('orderStatus/o1/paid', true);
  put('orderStatus/o1/payMethod', 'gpay');
  await settle();
  assert.equal(get('liveMap/progress/o1'), undefined, 'progress record closed');
  assert.equal(get('liveMap/tables/2/occupied'), false, 'table unlocked after payment');
  const history = get('liveMap/history') as Obj;
  const day = Object.values(history)[0] as Obj;
  assert.equal((day.o1 as Obj).billNo, '12');
  stop();
});

test('orders for tables outside the layout do not create table nodes', async () => {
  const { db, get, put } = fakeDb();
  const stop = startRecorder(db, { now: () => 1_800_000_000_000 });
  put('orders/o2', { table: 'Walk-in', status: 'pending', uid: 'u', timestamp: 1_799_999_990_000,
    items: [{ name: 'Tea', price: 15, qty: 1 }] });
  await settle();
  assert.ok(get('liveMap/progress/o2'));
  assert.equal(get('liveMap/tables/Walk-in'), undefined);
  stop();
});
