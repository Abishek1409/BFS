import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrom, isClosable, withBillNo, withPaid, withPayment, withStage } from '../../map3d/lib/progress.ts';

const raw = {
  orderNo: 'QR-LX2-K9F', table: 3, total: 120, createdAt: 1000, status: 'pending',
  items: [{ name: 'Mango Juice', qty: 2, price: 60, sugar: 'Less Sugar' }],
};

test('createFrom snapshots a valid order at stage placed', () => {
  const p = createFrom('id1', raw, 5000);
  assert.ok(p);
  assert.equal(p.table, '3');
  assert.equal(p.stage, 'placed');
  assert.equal(p.placedAt, 5000);
  assert.equal(p.paid, false);
  assert.deepEqual(p.items[0].prefs, ['Less Sugar']);
  assert.equal(p.items[0].total, 120);
});

test('createFrom rejects orders missing table or createdAt (Req 1.6)', () => {
  assert.equal(createFrom('id1', { ...raw, table: '' }, 0), null);
  assert.equal(createFrom('id1', { ...raw, createdAt: undefined }, 0), null);
  assert.equal(createFrom('id1', { status: 'served' }, 0), null);
});

test('withStage stamps the stage timestamp and is a no-op for the same stage', () => {
  const p = createFrom('id1', raw, 5000)!;
  const prep = withStage(p, 'preparing', 6000);
  assert.equal(prep.stage, 'preparing');
  assert.equal(prep.preparingAt, 6000);
  assert.equal(prep.updatedAt, 6000);
  assert.equal(withStage(prep, 'preparing', 7000), prep);
});

test('withPaid keeps the first paid timestamp and bill number', () => {
  const p = withPaid(createFrom('id1', raw, 5000)!, 'B12', 6000);
  assert.equal(p.paid, true);
  assert.equal(p.billNo, 'B12');
  assert.equal(withPaid(p, 'B99', 7000), p);
});

test('isClosable requires served and paid in either order (Req 8.7)', () => {
  const p = createFrom('id1', raw, 5000)!;
  assert.equal(isClosable(withStage(p, 'served', 6000)), false);
  assert.equal(isClosable(withPaid(p, 'B1', 6000)), false);
  assert.equal(isClosable(withPaid(withStage(p, 'served', 6000), 'B1', 7000)), true);
  assert.equal(isClosable(withStage(withPaid(p, 'B1', 6000), 'served', 7000)), true);
});

test('createFrom accepts the waiter app timestamp field', () => {
  const { createdAt, ...rest } = raw;
  const p = createFrom('id1', { ...rest, table: '2', timestamp: 4242 }, 5000);
  assert.ok(p);
  assert.equal(p.createdAt, 4242);
  assert.equal(p.table, '2');
});

test('withBillNo records the bill without marking paid', () => {
  const p = createFrom('id1', raw, 5000)!;
  const billed = withBillNo(p, '12', 6000);
  assert.equal(billed.billNo, '12');
  assert.equal(billed.paid, false);
  assert.equal(isClosable(billed), false);
  assert.equal(withBillNo(billed, '12', 7000), billed);
  assert.equal(withBillNo(p, undefined, 7000), p);
});

test('withPayment closes the order from any stage and keeps the bill number', () => {
  const p = withBillNo(createFrom('id1', raw, 5000)!, '12', 6000);
  const done = withPayment(p, undefined, 7000);
  assert.equal(done.paid, true);
  assert.equal(done.stage, 'served');
  assert.equal(done.billNo, '12');
  assert.equal(isClosable(done), true);
});
