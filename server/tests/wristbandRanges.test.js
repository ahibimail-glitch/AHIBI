const test = require('node:test');
const assert = require('node:assert/strict');
const { rangesOverlap } = require('../utils/wristbandRanges');

const existing = [{ color: 'RED', prefix: 'VIP-', startNumber: 1, endNumber: 100 }];

test('overlapping same color+prefix range is detected', () => {
  assert.equal(rangesOverlap(existing, { color: 'red', prefix: 'VIP-', start: 50, end: 150 }), true);
});

test('a top-up range after the last serial does NOT overlap', () => {
  assert.equal(rangesOverlap(existing, { color: 'RED', prefix: 'VIP-', start: 101, end: 200 }), false);
});

test('different color never overlaps', () => {
  assert.equal(rangesOverlap(existing, { color: 'BLUE', prefix: 'VIP-', start: 1, end: 100 }), false);
});

test('different prefix never overlaps', () => {
  assert.equal(rangesOverlap(existing, { color: 'RED', prefix: 'GA-', start: 1, end: 100 }), false);
});

test('no existing stock means no overlap', () => {
  assert.equal(rangesOverlap([], { color: 'RED', prefix: 'VIP-', start: 1, end: 100 }), false);
});
