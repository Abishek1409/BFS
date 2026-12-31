const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKitchenTicket, generateCustomerReceipt } = require('../escpos-receipt.js');

const text = b => Buffer.from(b).toString('latin1');
const item = (name, orderType) => ({ name, qty: 1, price: 10, total: 10, orderType });
const bill = (...items) => ({ billNo: '105', table: '3', items, grandTotal: 10, date: new Date() });

for (const [label, items] of [
  ['DINE IN', [item('Tea', 'Dine In')]],
  ['TAKE AWAY', [item('Tea', 'Take Away')]],
  ['DINE IN + TAKE AWAY', [item('Tea', 'Dine In'), item('Coffee', 'Take Away')]]
]) {
  test(label + ' prints once, at the bottom of the customer bill', () => {
    const t = text(generateCustomerReceipt(bill(...items)));
    assert.equal(t.split(label).length, 2);
    assert.ok(t.indexOf(label) > t.indexOf('Stay Healthy'));
    assert.ok(!t.includes('\x1dB\x01'));
  });
}

test('the kitchen ticket ends with only the order type, 3x size on black, and no greeting', () => {
  const t = text(generateKitchenTicket(bill(item('Tea', 'Take Away'))));
  assert.equal(t.split('TAKE AWAY').length, 2);
  assert.ok(t.includes('\x1d!\x22\x1dB\x01 TAKE AWAY \x1dB\x00\n'));
  assert.ok(t.indexOf('TAKE AWAY') > t.lastIndexOf('-----'));
  assert.ok(!/thank you|stay fresh/i.test(t));
});

test('a mixed kitchen ticket fits on one line', () => {
  const t = text(generateKitchenTicket(bill(item('Tea', 'Dine In'), item('Coffee', 'Take Away'))));
  assert.ok(t.includes('\x1d!\x11\x1dB\x01 DINE IN + TAKE AWAY \x1dB\x00\n'));
  assert.ok(t.indexOf('DINE IN + TAKE AWAY') > t.lastIndexOf('-----'));
});
