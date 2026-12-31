const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKitchenTicket, generateCustomerReceipt } = require('../escpos-receipt.js');

const items = [{ name: 'Tea', qty: 1, price: 10, total: 10, orderType: 'Dine In' }];
const bill = extra => ({ billNo: '105 ADD-ON', customerName: 'Table 3', items, grandTotal: 10, date: new Date(), ...extra });
const text = b => Buffer.from(b).toString('latin1');

for (const [name, make] of [['kitchen', generateKitchenTicket], ['customer', generateCustomerReceipt]]) {
  test(name + ': an add-on print highlights the table right above the bill number', () => {
    const t = text(make(bill({ table: '3', addOn: true })));
    // 3x size, white on black, then reverse off
    assert.match(t, /\x1d!\x22\x1dB\x01 TABLE 3 \x1dB\x00\n/);
    const at = t.indexOf('TABLE 3'), no = t.indexOf('Bill #105 ADD-ON');
    assert.ok(at > 0 && at < no && !t.slice(at + 12, no).includes('Date'));
    assert.equal(t.split('TABLE 3').length, 2);
    assert.ok(!t.includes('Customer:'));
  });
  test(name + ': normal bills and add-ons without a table are not highlighted', () => {
    const normal = text(make(bill({ table: '3' })));
    assert.ok(!normal.includes('\x1dB\x01 TABLE') && normal.includes('TABLE 3'));
    const none = text(make(bill({ addOn: true, customerName: 'Ravi' })));
    assert.ok(!none.includes('\x1dB\x01 TABLE') && none.includes('Customer: Ravi'));
  });
}
