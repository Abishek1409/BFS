const test = require('node:test');
const assert = require('node:assert/strict');
const { MENU, splTypes, takeAwayExtra } = require('../menu-data.js');

const spl = (id, name, cat, price) => ({ id, name, cat, price, specs: [] });
const items = MENU.concat([
  spl(83, 'Egg Sandwich', 'Sandwich', 90),
  spl(96, 'spl paneer sandwich', 'Sandwich', 120), spl(97, 'spl paneer wrap', 'Wraps', 130),
  spl(98, 'spl veg sandwich', 'Sandwich', 80), spl(99, 'spl mushroom sandwich', 'Sandwich', 100),
  spl(100, 'spl egg sandwich', 'Sandwich', 100), spl(101, 'spl chicken sandwich', 'Sandwich', 120),
  spl(102, 'spl veg wrap', 'Wraps', 100), spl(103, 'spl mushroom wrap', 'Wraps', 120),
  spl(104, 'spl egg wrap', 'Wraps', 120), spl(105, 'spl chicken wrap', 'Wraps', 130)
]);
const by = name => items.find(i => i.name === name);

test('each Spl item is a type of its original', () => {
  const pairs = {
    'spl veg sandwich': 'Grilled Veg Sandwich', 'spl mushroom sandwich': 'Mushroom Sandwich',
    'spl paneer sandwich': 'Paneer Sandwich', 'spl egg sandwich': 'Egg Sandwich',
    'spl chicken sandwich': 'Grilled Chicken Sandwich', 'spl veg wrap': 'Veg Wrap',
    'spl mushroom wrap': 'Mushroom Wrap', 'spl paneer wrap': 'Paneer Wrap', 'spl chicken wrap': 'Chicken Wrap'
  };
  for (const [s, original] of Object.entries(pairs)) {
    assert.deepEqual(splTypes(by(s), items).map(i => i.name), [original, s]);
    assert.deepEqual(splTypes(by(original), items).map(i => i.name), [original, s]);
    assert.equal(takeAwayExtra(by(s), 'Take Away'), 5);
  }
});

test('items without a pair keep their own card', () => {
  assert.equal(splTypes(by('spl egg wrap'), items), null);
  assert.equal(splTypes(by('Veg Burger'), items), null);
  assert.equal(splTypes(null, items), null);
});

test('a Spl item joins its original once the original is added', () => {
  const all = items.concat([spl(200, 'Egg Wrap', 'Wraps', 110)]);
  assert.deepEqual(splTypes(by('spl egg wrap'), all).map(i => i.name), ['Egg Wrap', 'spl egg wrap']);
});
