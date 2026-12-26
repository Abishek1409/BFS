const test = require('node:test');
const assert = require('node:assert/strict');
const { MENU, takeAwayExtra } = require('../menu-data.js');

test('every menu item costs Rs 5 more per unit for Take Away', () => {
  for (const item of MENU) assert.equal(takeAwayExtra(item, 'Take Away'), 5, item.name);
});

test('items added in the inventory with any category or none get it too', () => {
  assert.equal(takeAwayExtra({ name: 'Royal Fruit Falooda', cat: 'special items', price: 150 }, 'Take Away'), 5);
  assert.equal(takeAwayExtra({ name: 'No category', cat: null, price: '40' }, 'Take Away'), 5);
});

test('Dine In has no extra', () => {
  for (const item of MENU) assert.equal(takeAwayExtra(item, 'Dine In'), 0, item.name);
  assert.equal(takeAwayExtra(null, 'Take Away'), 0);
});
