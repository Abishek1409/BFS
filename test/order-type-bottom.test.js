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
  });
}

test('the kitchen ticket keeps it at the top', () => {
  const t = text(generateKitchenTicket(bill(item('Tea', 'Take Away'))));
  assert.ok(t.indexOf('TAKE AWAY') < t.indexOf('Date:'));
});
