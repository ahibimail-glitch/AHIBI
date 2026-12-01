const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const WristbandBatch = require('../models/WristbandBatch');
const WristbandAssignment = require('../models/WristbandAssignment');
const { issueWristbands, issuesWristbandOnScan, WristbandError } = require('../services/wristbandService');

function query(value) {
  return {
    session() { return this; },
    sort() { return this; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

test('issuesWristbandOnScan: only on-spot bookings issue a band at scan time', () => {
  assert.equal(issuesWristbandOnScan({ bookingSource: 'on-spot' }), true);
  assert.equal(issuesWristbandOnScan({ bookingSource: 'online' }), false);
  assert.equal(issuesWristbandOnScan({}), false);
  assert.equal(issuesWristbandOnScan(null), false);
});

test('issueWristbands issues nothing when tracking is disabled', async () => {
  const result = await issueWristbands({
    booking: { _id: new mongoose.Types.ObjectId(), quantity: 2, ticketType: 'GA' },
    event: { _id: new mongoose.Types.ObjectId(), wristbandTrackingEnabled: false },
  });
  assert.deepEqual(result, []);
});

test('issueWristbands attributes the band to the assigned staff and their batch', async (t) => {
  const ticketTypeId = new mongoose.Types.ObjectId();
  const staffId = new mongoose.Types.ObjectId();
  const batchId = new mongoose.Types.ObjectId();
  t.mock.method(WristbandAssignment, 'find', () => query([]));
  const attemptedFilters = [];
  t.mock.method(WristbandBatch, 'findOneAndUpdate', async (filter) => {
    attemptedFilters.push(filter);
    if (String(filter.assignedScannerStaff) === String(staffId)) {
      return { _id: batchId, color: 'RED', prefix: 'VIP-', nextNumber: 10, endNumber: 100, assignedScannerStaff: staffId };
    }
    return null;
  });
  t.mock.method(WristbandAssignment.prototype, 'save', async function save() { return this; });

  const booking = { _id: new mongoose.Types.ObjectId(), quantity: 1, ticketType: 'VIP', ticketTypeId, bookingSource: 'on-spot' };
  const event = { _id: new mongoose.Types.ObjectId(), wristbandTrackingEnabled: true, ticketTypes: [{ _id: ticketTypeId, name: 'VIP' }] };
  const result = await issueWristbands({ booking, event, staffId, canIssueWristbands: true });

  assert.equal(result.length, 1);
  assert.equal(String(result[0].issuedBy), String(staffId));
  assert.equal(result[0].bandCode, 'RED:VIP-10');
  assert.equal(String(attemptedFilters[0].assignedScannerStaff), String(staffId), 'the staff-assigned batch is tried first');
});

test('issueWristbands reports exhausted stock when no batch remains', async (t) => {
  t.mock.method(WristbandAssignment, 'find', () => query([]));
  t.mock.method(WristbandBatch, 'findOneAndUpdate', async () => null);
  const booking = { _id: new mongoose.Types.ObjectId(), quantity: 1, ticketType: 'GA', ticketTypeId: new mongoose.Types.ObjectId(), bookingSource: 'on-spot' };
  const event = { _id: new mongoose.Types.ObjectId(), wristbandTrackingEnabled: true, ticketTypes: [] };
  await assert.rejects(
    () => issueWristbands({ booking, event, adminId: new mongoose.Types.ObjectId() }),
    (err) => { assert.ok(err instanceof WristbandError); assert.equal(err.code, 'WRISTBAND_STOCK_EXHAUSTED'); return true; },
  );
});
