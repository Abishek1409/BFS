import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeOrder } from '../../map3d/lib/orders.ts';
import { deriveTableStatus } from '../../map3d/lib/status.ts';
import { createLiveStore, queueOrders, tableFromName } from '../../map3d/lib/store.ts';

const table = (n: string) => ({ number: n, label: `Table ${n}`, seats: 4, occupied: false });

test('billed QR order waiting for payment keeps its table busy', () => {
  const q = queueOrders([
    { id: 1, source: 'qr', serverId: 'o1', table: '4', billNo: '117', amount: 200, placedAt: 1000,
      items: [{ name: 'Badam Milk', qty: 2, price: 50, total: 100, orderType: 'Take Away' }] },
  ], 5000);
  const p = q.get('o1')!;
  assert.equal(p.table, '4');
  assert.equal(p.billNo, '117');
  assert.equal(p.items[0].takeaway, true);
  assert.equal(deriveTableStatus(table('4'), [p]).status, 'needs_bill');
});

test('paid rows and rows without a table are ignored; manual "Table 3" bills count', () => {
  const q = queueOrders([
    { id: 2, source: 'qr', serverId: 'o2', table: '5', billNo: '118', payMethod: 'cash', items: [] },
    { id: 3, source: 'manual', customer: 'Ravi', billNo: '119', items: [] },
    { id: 4, source: 'manual', customer: 'Table 3', billNo: '120', amount: 60, items: [] },
  ], 5000);
  assert.deepEqual([...q.values()].map(p => p.table), ['3']);
  assert.equal(tableFromName('T 7'), '7');
  assert.equal(tableFromName('Tablet'), '');
});

test('manual bill with a table picked on the billing page keeps that table busy', () => {
  const q = queueOrders([
    { id: 5, source: 'manual', customer: 'Ravi', table: '6', billNo: '121', amount: 80, items: [] },
    { id: 6, source: 'manual', customer: '', table: '', billNo: '122', items: [] },
  ], 5000);
  assert.deepEqual([...q.values()].map(p => p.table), ['6']);
  assert.equal(deriveTableStatus(table('6'), [...q.values()]).status, 'needs_bill');
});

test('items without their own type take the order type', () => {
  const o = normalizeOrder({ table: '2', timestamp: 1, orderType: 'takeaway', items: [{ name: 'Tea', qty: 1, price: 15 }] })!;
  assert.equal(o.items[0].takeaway, true);
});

test('map shows a QR order, and a billed one from the queue after it leaves Firebase', async () => {
  const handlers: Record<string, (s: unknown) => void> = {};
  const ref = (path: string) => ({
    key: path,
    on(ev: string, cb: (s: unknown) => void) { handlers[`${path}:${ev}`] = cb; return cb; },
    off() {},
    once: async () => ({ key: null, val: () => null, exists: () => false }),
  });
  const g = globalThis as { orderQueue?: unknown[] };
  g.orderQueue = [];
  const store = createLiveStore({ ref } as never);
  const snap = (v: unknown) => ({ key: null, val: () => v, exists: () => v != null });
  handlers['liveMap/progress:value'](snap(null));
  handlers['liveMap/tables:value'](snap(null));
  handlers['orders:value'](snap({ o1: { table: '4', status: 'pending', uid: 'u', timestamp: 10, items: [{ name: 'Tea', qty: 1, price: 15 }] } }));
  await new Promise(r => setTimeout(r, 5));
  assert.equal(store.getSnapshot().tables[3].status, 'order_placed');

  // Bill printed: billing removes orders/o1 and keeps the row in its queue.
  g.orderQueue = [{ id: 1, source: 'qr', serverId: 'o1', table: '4', billNo: '117', amount: 15, items: [{ name: 'Tea', qty: 1, price: 15, total: 15 }] }];
  handlers['orders:value'](snap(null));
  globalThis.dispatchEvent?.(new Event('bfs:queue-changed'));
  await new Promise(r => setTimeout(r, 2100));
  assert.equal(store.getSnapshot().tables[3].status, 'needs_bill');
  store.dispose();
  delete g.orderQueue;
});
