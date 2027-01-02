const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generateKitchenTicket } = require('../escpos-receipt.js');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const src = ['function editNoteFor', 'function editKitchenTicket', 'function printEditTicket', 'function saveEditOrder']
  .map(name => app.slice(app.indexOf(name)).match(/^[\s\S]*?\r?\n}\r?\n/)[0]).join('\n');

const tea = { editFrom: 0, baseName: 'Tea', name: 'Tea', qty: 1, price: 10, total: 10, orderType: 'Dine In' };
const wrap = { baseName: 'Egg Wrap', name: 'Egg Wrap', qty: 1, price: 110, total: 110, orderType: 'Dine In', isNew: true };

function setup(edited, { before = [{ ...tea }], configured = true, fail = false } = {}) {
  const prints = [], toasts = [], actions = [];
  const order = { id: 1, billNo: '105', source: 'manual', customer: 'Table 3', table: '3', amount: 10, items: before };
  const env = {
    getEditOrder: () => order, closeEditOrder() {}, renderQueue() {}, persistPendingManualOrders() {},
    snapshotBillItem: ({ isNew, editFrom, ...i }) => i, queueOrderTable: o => o.table, queueOrderRecordId: () => '', window: { BillHistory: {} },
    getPrintersStatus: () => ({ printer1: { configured: true }, printer2: { configured } }),
    showPrinterConfig() {}, showWarningToast() {}, generateKitchenTicket, console: { error() {} },
    printToUnifiedPrinter: async (id, data) => {
      prints.push([id, Buffer.from(data).toString('latin1'), order.amount]);
      if (fail) throw new Error('No answer');
    },
    showSuccessToast: t => toasts.push(t), showErrorToast: (t, m, a) => { toasts.push(t); actions.push(...a); }
  };
  const save = new Function(...Object.keys(env), 'edited', 'order0', 'var editOrderStartLength = order0.length, editOrderItems = edited;' + src + 'return saveEditOrder;')(...Object.values(env), edited, before);
  return { save, prints, toasts, actions, order };
}

const row = (text, name) => text.split('\n').find(l => l.includes(name));
const highlighted = l => l.includes('\x1dB\x01') && l.includes('\x1dB\x00');

test('EDITED is at the top, the whole order prints, and only changed items are highlighted', async () => {
  const milk = { editFrom: 1, name: 'Milk', baseName: 'Milk', qty: 1, price: 20, total: 20, orderType: 'Dine In' };
  const t = setup([{ ...tea, qty: 3, total: 30 }, milk, wrap], { before: [{ ...tea }, { ...milk }] });
  await t.save(true);
  assert.deepEqual(t.prints.map(p => p[0]), ['printer2']);
  const out = t.prints[0][1];
  assert.ok(out.indexOf(' EDITED ') < out.indexOf('Bill #105'));
  assert.ok(highlighted(row(out, 'Tea')) && highlighted(row(out, 'Egg Wrap')));
  assert.ok(!highlighted(row(out, 'Milk')));
  assert.match(out, /QTY WAS 1\n/);
  assert.match(out, /  NEW\n/);
  assert.equal(t.order.amount, 160);
});

test('a removed item is shown as removed and does not change Dine In / Take Away', async () => {
  const away = { editFrom: 1, name: 'Milk', baseName: 'Milk', qty: 1, price: 25, total: 25, orderType: 'Take Away' };
  const t = setup([away], { before: [{ ...tea }, { ...away }] });
  await t.save(true);
  const out = t.prints[0][1];
  assert.ok(highlighted(row(out, 'Tea')));
  assert.match(out, /REMOVED - DO NOT MAKE/);
  assert.match(out, /\x1d!\x22\x1dB\x01 TAKE AWAY /);
  assert.equal(t.order.items.length, 1);
});

test('no notes reach the saved bill', async () => {
  const t = setup([{ ...tea }, wrap]);
  await t.save(true);
  assert.ok(t.order.items.every(i => !('editNote' in i) && !('editFrom' in i)));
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
