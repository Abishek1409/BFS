import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeOrder, normalizeTable } from '../../map3d/lib/orders.ts';

test('normalizes table numbers from QR codes', () => {
  for (const v of ['3', ' 3 ', '03', 'T3', 't-3', 'Table 3', 'table-03', '#3', 'TBL 3', 3]) {
    assert.equal(normalizeTable(v), '3', JSON.stringify(v));
  }
  assert.equal(normalizeTable('12'), '12');
  assert.equal(normalizeTable('Patio'), 'Patio');
  assert.equal(normalizeTable(''), '');
  assert.equal(normalizeTable(undefined), '');
});

test('normalizeOrder stores the canonical table number', () => {
  const o = normalizeOrder({ table: 'Table 05', createdAt: 1, items: [{ name: 'Lassi', qty: 1, price: 40 }] });
  assert.equal(o?.table, '5');
});
