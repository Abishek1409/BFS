'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const src = app.slice(app.indexOf('function deleteOrder(id)'), app.indexOf('/* ===== ADD MORE ITEMS TO A BILL IN THE QUEUE'));

function setup(queue, opts = {}) {
  const log = [];
  const ref = p => ({
    update(v) { log.push(['update', p, v]); return opts.fail ? Promise.reject(new Error('PERMISSION_DENIED')) : Promise.resolve(); },
    remove() { log.push(['remove', p]); return Promise.resolve(); },
    child(c) { return ref(p + '/' + c); },
    once() { return Promise.resolve({ val: () => opts.status }); }
  });
  const database = () => ({ ref });
  database.ServerValue = { TIMESTAMP: 1 };
  const env = {
    window: { confirm: () => opts.confirm !== false, BillHistory: { markBillDeleted(id) { log.push(['history', id]); return Promise.resolve(); } } },
    document: { getElementById: () => null },
    firebase: { database }, ordersRef: ref('orders'),
    queueOrderTable: o => String(o.table || ''),
    queueOrderRecordId: o => (o.billNo ? '30-12-2026_' + o.billNo : ''),
    persistPendingManualOrders() {}, renderQueue() {}, renderBill() {}, selectTable() {}, closeEditOrder() {},
    handleOrderSyncError() {}, console: { error() {} },
    showSuccessToast() {}, showWarningToast() {}, showErrorToast: t => log.push(['error', t])
  };
  const api = new Function(...Object.keys(env), 'orderQueue', 'activeQrOrderId', 'billItems',
    'var addOnOrderId = null, editOrderId = null;' + src +
    'return { deleteOrder, dropOrderDeletedElsewhere, queue: () => orderQueue.map(o => o.id), panel: () => [activeQrOrderId, billItems.length] };'
  )(...Object.values(env), queue, opts.active || null, opts.active ? [{}] : []);
  return { ...api, log };
}
const manual = (id, billNo) => ({ id, source: 'manual', billNo, table: '3', amount: 30, items: [{ name: 'Tea', qty: 2 }] });
const qr = (id, table = '3') => ({ id, source: 'qr', serverId: 'q' + id, table, amount: 30, items: [{ name: 'Tea', qty: 2 }] });

test('only the chosen repeated bill goes, and it leaves the sales total', async () => {
  const t = setup([manual(1, '100'), manual(2, '101')]);
  await t.deleteOrder(2);
  assert.deepEqual(t.queue(), [1]);
  assert.deepEqual(t.log, [['history', '30-12-2026_101']]);
});

test('Cancel keeps the order', async () => {
  const t = setup([manual(1, '100')], { confirm: false });
  await t.deleteOrder(1);
  assert.deepEqual(t.queue(), [1]);
  assert.deepEqual(t.log, []);
});

test('an unbilled waiter order is removed everywhere and the table stays busy for its real order', async () => {
  const t = setup([qr(1), qr(2)], { active: 'q2' });
  await t.deleteOrder(2);
  assert.deepEqual(t.queue(), [1]);
  assert.deepEqual(t.panel(), [null, 0]);
  assert.equal(t.log[0][1], 'orderStatus/q2');
  assert.equal(t.log[0][2].status, 'deleted');
  assert.deepEqual(t.log[1], ['remove', 'orders/q2']);
  assert.deepEqual(t.log[2][2], { 'progress/q2': null });
});

test('the table is freed when its only order is deleted', async () => {
  const t = setup([qr(1)]);
  await t.deleteOrder(1);
  assert.equal(t.log[2][2]['tables/3/occupied'], false);
});

test('the order comes back when Firebase refuses the delete', async () => {
  const t = setup([qr(1)], { fail: true });
  await t.deleteOrder(1);
  assert.deepEqual(t.queue(), [1]);
  assert.equal(t.log.at(-1)[0], 'error');
});

test('other devices drop a deleted order but keep one that was billed', async () => {
  const deleted = setup([qr(1)], { status: { status: 'deleted' } });
  deleted.dropOrderDeletedElsewhere('q1');
  const billed = setup([qr(1)], { status: { status: 'billed' } });
  billed.dropOrderDeletedElsewhere('q1');
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(deleted.queue(), []);
  assert.deepEqual(billed.queue(), [1]);
});
