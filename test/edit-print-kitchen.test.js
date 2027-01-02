const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generateKitchenTicket } = require('../escpos-receipt.js');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const src = ['function editKitchenTicket', 'function printEditTicket', 'function saveEditOrder']
  .map(name => app.slice(app.indexOf(name)).match(/^[\s\S]*?\r?\n}\r?\n/)[0]).join('\n');

const tea = { name: 'Tea', qty: 1, price: 10, total: 10, orderType: 'Dine In' };
const wrap = { name: 'Egg Wrap', qty: 1, price: 110, total: 110, orderType: 'Dine In', isNew: true };

function setup(edited, { configured = true, fail = false } = {}) {
  const prints = [], toasts = [], actions = [];
  const order = { id: 1, billNo: '105', source: 'manual', customer: 'Table 3', table: '3', amount: 10, items: [{ ...tea }] };
  const env = {
    getEditOrder: () => order, closeEditOrder() {}, renderQueue() {}, persistPendingManualOrders() {},
    snapshotBillItem: ({ isNew, ...i }) => i, queueOrderTable: o => o.table, queueOrderRecordId: () => '', window: { BillHistory: {} },
    getPrintersStatus: () => ({ printer1: { configured: true }, printer2: { configured } }),
    showPrinterConfig() {}, showWarningToast() {}, generateKitchenTicket, console: { error() {} },
    printToUnifiedPrinter: async (id, data) => {
      prints.push([id, Buffer.from(data).toString('latin1'), order.amount]);
      if (fail) throw new Error('No answer');
    },
    showSuccessToast: t => toasts.push(t), showErrorToast: (t, m, a) => { toasts.push(t); actions.push(...a); }
  };
  const save = new Function(...Object.keys(env), 'edited', 'var editOrderStartLength = 1, editOrderItems = edited;' + src + 'return saveEditOrder;')(...Object.values(env), edited);
  return { save, prints, toasts, actions, order };
}

test('a changed bill prints in full on Printer 2 only, marked UPDATED', async () => {
  const t = setup([{ ...tea, qty: 3, total: 30 }, wrap]);
  await t.save(true);
  assert.deepEqual(t.prints.map(p => p[0]), ['printer2']);
  assert.match(t.prints[0][1], /\x1d!\x22Bill #105\n\x1d!\x22UPDATED\n/);
  assert.match(t.prints[0][1], /Tea/);
  assert.match(t.prints[0][1], /NEW: Egg Wrap/);
  assert.equal(t.order.items[1].name, 'Egg Wrap');
  assert.equal(t.order.amount, 140);
});

test('only added items print when nothing else changed', async () => {
  const t = setup([{ ...tea }, wrap]);
  await t.save(true);
  assert.match(t.prints[0][1], /105 ADD-ON/);
  assert.match(t.prints[0][1], /Egg Wrap/);
  assert.doesNotMatch(t.prints[0][1], /Tea|NEW:/);
  assert.equal(t.order.amount, 120);
});

test('Save without printing prints nothing', async () => {
  const t = setup([{ ...tea, qty: 3, total: 30 }]);
  await t.save(false);
  assert.equal(t.prints.length, 0);
  assert.equal(t.order.amount, 30);
});

test('a dead kitchen printer never blocks the save, and can be tried again', async () => {
  const t = setup([{ ...tea, qty: 3, total: 30 }], { fail: true });
  await t.save(true);
  assert.equal(t.prints[0][2], 30, 'saved before printing');
  assert.deepEqual(t.toasts, ['Bill saved', 'Saved, but not printed in kitchen']);
  t.actions[0].onClick();
  await new Promise(r => setTimeout(r, 5));
  assert.equal(t.prints.length, 2);
});

test('the bill is saved when no kitchen printer is set up', async () => {
  const t = setup([{ ...tea, qty: 3, total: 30 }], { configured: false });
  await t.save(true);
  assert.equal(t.prints.length, 0);
  assert.equal(t.order.amount, 30);
  assert.deepEqual(t.toasts, ['Bill saved', 'Saved, but not printed']);
});
