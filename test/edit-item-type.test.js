const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const src = ['lineWithOrderType', 'editOrderTypeTargets', 'setEditOrderType', 'setEditItemType']
  .map(n => app.slice(app.indexOf('function ' + n + '(')).match(/^[\s\S]*?\r?\n}\r?\n/)[0]).join('\n');
const item = (name, extra) => ({ name, qty: 2, price: 10, total: 20, orderType: 'Dine In', ...extra });
const edit = items => new Function('editOrderItems', 'renderEditOrder', 'findMenuItemForLine', 'takeAwayExtraFor',
  src + 'return { setEditOrderType, setEditItemType, items: () => editOrderItems.map(i => [i.name, i.orderType, i.total]) };'
)(items, () => {}, l => l, (i, type) => (type === 'Take Away' ? 5 : 0));

test('after adding an item, the top buttons change only the new item', () => {
  const e = edit([item('Tea'), item('Milk'), item('Wrap', { isNew: true })]);
  e.setEditOrderType('Take Away');
  assert.deepEqual(e.items(), [['Tea', 'Dine In', 20], ['Milk', 'Dine In', 20], ['Wrap', 'Take Away', 30]]);
  e.setEditOrderType('Dine In');
  assert.deepEqual(e.items()[2], ['Wrap', 'Dine In', 20]);
});

test('with nothing added, the top buttons still change the whole bill', () => {
  const e = edit([item('Tea'), item('Milk')]);
  e.setEditOrderType('Take Away');
  assert.deepEqual(e.items().map(i => i[1]), ['Take Away', 'Take Away']);
});

test('the switch on an item changes only that item', () => {
  const e = edit([item('Tea'), item('Milk')]);
  e.setEditItemType(0, 'Take Away');
  assert.deepEqual(e.items(), [['Tea', 'Take Away', 30], ['Milk', 'Dine In', 20]]);
});
