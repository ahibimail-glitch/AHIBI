const test = require('node:test');
const assert = require('node:assert/strict');
const { isNoelEvent, noelTicketDateAllowed, NOEL_ID } = require('../services/noelTicketRules');
const event = { _id: NOEL_ID, activeDates: ['2026-12-17T00:00:00Z', '2026-12-18T00:00:00Z'] };
const booking = { event: NOEL_ID, selectedDate: '2026-12-17T00:00:00Z' };
const now = new Date('2026-12-17T12:00:00+05:30');
test('recognizes Noel by ID or slug', () => {
  assert.equal(isNoelEvent(event), true);
  assert.equal(isNoelEvent({ slug: 'noel-christmas-wonderland-2026' }), true);
  assert.equal(isNoelEvent({ slug: 'other' }), false);
});
test('permits only the booked and assigned India date', () => {
  assert.equal(noelTicketDateAllowed(event, booking, { allowedDays: ['2026-12-17'] }, '', now), true);
  assert.equal(noelTicketDateAllowed(event, booking, { allowedDays: ['2026-12-18'] }, '', now), false);
  assert.equal(noelTicketDateAllowed(event, booking, null, '2026-12-18', now), false);
  assert.equal(noelTicketDateAllowed(event, booking, null, '', new Date('2026-12-17T20:00:00Z')), false);
  assert.equal(noelTicketDateAllowed(event, { ...booking, event: 'other' }, null, '', now), false);
  assert.equal(noelTicketDateAllowed(event, { ...booking, selectedDate: null }, null, '', now), false);
});
