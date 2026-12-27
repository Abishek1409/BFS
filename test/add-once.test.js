const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { MENU, splTypes } = require('../menu-data.js');
const inv = require('../inventory.js');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const NEW = eval(app.match(/const NEW_MENU_ITEMS = (\[[\s\S]*?\n\]);/)[1]);
const make = () => {
  const m = {};
  return inv.create({ getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } });
};
const live = MENU.concat([{ id: 104, name: 'spl egg wrap', cat: 'Wraps', price: 120 }, { id: 105, name: 'spl chicken wrap', cat: 'Wraps', price: 130 }]);

test('new items are added once with the photo of the named item', () => {
  const I = make(); I.load(MENU); I.applyRemote(live);
  let uploads = 0; I.onCommit(() => uploads++);
  assert.equal(I.addOnce('k', NEW), 2);
  assert.equal(uploads, 2);
  const get = n => I.getAll().find(i => i.name === n);
  assert.equal(get('Egg Wrap').price, 110);
  assert.equal(get('Egg Wrap').img, get('Veg Wrap').img);
  assert.equal(get('Spl Pomegranate Juice').price, 150);
  assert.equal(get('Spl Pomegranate Juice').img, get('Pomegranate Juice').img);
  assert.deepEqual(splTypes(get('Egg Wrap'), I.getAll()).map(i => i.name), ['Egg Wrap', 'spl egg wrap']);
  assert.equal(new Set(I.getAll().map(i => i.id)).size, live.length + 2);
  I.removeItem(get('Egg Wrap').id);
  assert.equal(I.addOnce('k', NEW), 0);
  assert.equal(get('Egg Wrap'), undefined);
});

test('a second laptop does not add them again', () => {
  const A = make(); A.load(MENU); A.applyRemote(live); A.addOnce('k', NEW);
  const B = make(); B.load(MENU); B.applyRemote(A.getAll());
  assert.equal(B.addOnce('k', NEW), 0);
  assert.equal(B.getAll().length, live.length + 2);
});
