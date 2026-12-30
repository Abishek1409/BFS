const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { takeAwayExtra } = require('../menu-data.js');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const src = app.match(/function lineWithOrderType[\s\S]*?\n}\n/)[0];
const change = new Function('takeAwayExtraFor', 'findMenuItemForLine', src + 'return lineWithOrderType;')(takeAwayExtra, () => null);
const line = extra => ({ name: 'Tea', qty: 2, price: 15, total: 30, orderType: 'Dine In', ...extra });

test('changing to take away adds Rs 5 per unit, once', () => {
  const away = change(line(), 'Take Away');
  assert.deepEqual([away.price, away.total, away.takeAwayExtra], [20, 40, 5]);
  assert.equal(change(away, 'Take Away'), away);
});

test('changing back to dine in takes the Rs 5 off', () => {
  const back = change(change(line(), 'Take Away'), 'Dine In');
  assert.deepEqual([back.price, back.total, back.takeAwayExtra], [15, 30, undefined]);
});

test('a take away line sold before the charge existed keeps its price', () => {
  assert.equal(change(line({ orderType: 'Take Away' }), 'Dine In').price, 15);
});

test('the QR item name no longer says Take Away after changing to dine in', () => {
  const name = n => change(line({ name: n, orderType: 'Take Away', takeAwayExtra: 5 }), 'Dine In').name;
  assert.equal(name('Tea (Less Sugar, Take Away)'), 'Tea (Less Sugar)');
  assert.equal(name('Tea (Take Away)'), 'Tea');
  assert.equal(name('Tea (Take Away, less hot)'), 'Tea (less hot)');
  assert.equal(name('Chicken Wings (4 pcs)'), 'Chicken Wings (4 pcs)');
});
