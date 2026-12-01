const test = require('node:test');
const assert = require('node:assert/strict');
const WristbandAssignment = require('../models/WristbandAssignment');

test('a band code is unique per event (no duplicate physical serials)', () => {
  const idx = WristbandAssignment.schema.indexes().find(([keys]) => keys.event === 1 && keys.bandCode === 1);
  assert.ok(idx, 'expected a unique index on {event, bandCode}');
  assert.equal(idx[1].unique, true);
});

test('a ticket unit can hold only one issued band at a time', () => {
  const idx = WristbandAssignment.schema.indexes().find(([keys]) => keys.event === 1 && keys.booking === 1 && keys.ticketUnitIndex === 1);
  assert.ok(idx, 'expected the per-unit uniqueness index');
  assert.equal(idx[1].unique, true);
  assert.deepEqual(idx[1].partialFilterExpression, { status: 'issued' });
});
