const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generateKitchenTicket } = require('../escpos-receipt.js');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const src = app.match(/async function saveEditOrder[\s\S]*?\n}\n/)[0];

function setup(configured = true) {
  const prints = [], toasts = [];
  const order = { id: 1, billNo: '105', source: 'manual', customer: 'Table 3', table: '3', amount: 10, items: [{ name: 'Tea', qty: 1, total: 10 }] };
  const env = {
    getEditOrder: () => order, closeEditOrder() {}, renderQueue() {}, persistPendingManualOrders() {},
    snapshotBillItem: i => i, queueOrderTable: o => o.table, queueOrderRecordId: () => '', window: { BillHistory: {} },
    getPrintersStatus: () => ({ printer1: { configured: true }, printer2: { configured } }),
    setPrintLoading() {}, showPrinterConfig() {}, showWarningToast() {}, generateKitchenTicket,
    printToUnifiedPrinter: async (id, data) => { prints.push([id, Buffer.from(data).toString('latin1')]); },
    showSuccessToast: t => toasts.push(t), showErrorToast: t => toasts.push(t)
  };
  const save = new Function(...Object.keys(env), 'var editOrderStartLength = 1, editOrderItems = [{ name: "Tea", qty: 3, price: 10, total: 30, orderType: "Dine In" }];' + src + 'return saveEditOrder;')(...Object.values(env));
  return { save, prints, toasts, order };
}

test('Save and print sends the updated order to Printer 2 only', async () => {
  const t = setup();
  await t.save(true);
  assert.deepEqual(t.prints.map(p => p[0]), ['printer2']);
  assert.match(t.prints[0][1], /\x1d!\x22Bill #105\n\x1d!\x22UPDATED\n/);
  assert.match(t.prints[0][1], /TABLE 3/);
  assert.equal(t.order.amount, 30);
});

test('Save prints nothing', async () => {
  const t = setup();
  await t.save(false);
  assert.equal(t.prints.length, 0);
  assert.equal(t.order.amount, 30);
});

test('with no kitchen printer the edit is not saved silently', async () => {
  const t = setup(false);
  await t.save(true);
  assert.equal(t.prints.length, 0);
  assert.equal(t.order.amount, 10);
  assert.deepEqual(t.toasts, ['Kitchen printer not configured']);
});
