const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKitchenTicket, generateCustomerReceipt } = require('../escpos-receipt.js');

const text = b => Buffer.from(b).toString('latin1');
const bill = extra => ({ billNo: '105', table: '3', items: [{ name: 'Tea', qty: 1, price: 10, total: 10, orderType: 'Dine In' }], grandTotal: 10, date: new Date(), ...extra });

test('the kitchen ticket prints the bill and table numbers at 3x size', () => {
  const t = text(generateKitchenTicket(bill()));
  assert.ok(t.includes('\x1d!\x22Bill #105\n'));
  assert.ok(t.includes('\x1d!\x22TABLE 3\n'));
});

test('the customer bill keeps its size', () => {
  const t = text(generateCustomerReceipt(bill()));
  assert.ok(t.includes('\x1d!\x11Bill #105\n'));
  assert.ok(t.includes('\x1d!\x11TABLE 3\n'));
});

test('no 3x line on the kitchen ticket is wider than the paper', () => {
  for (const billNo of ['105', '105 ADD-ON', '105 UPDATED', '1005 ADD-ON', 'B-10425']) {
    const t = text(generateKitchenTicket(bill({ billNo })));
    const lines = [...t.matchAll(/\x1d!\x22(?:\x1dB\x01)?([ -~]+)/g)].map(m => m[1]);
    assert.ok(lines.length >= 3);
    for (const line of lines) assert.ok(line.length * 3 <= 48, line);
  }
});
