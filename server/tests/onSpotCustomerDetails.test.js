const test = require('node:test');
const assert = require('node:assert/strict');
const { validateOnSpotCustomerDetails } = require('../utils/onSpotCustomerDetails');

test('attendee name and phone are optional (blank is accepted)', () => {
  assert.equal(validateOnSpotCustomerDetails({ customerName: '', customerPhone: '' }), null);
  assert.equal(validateOnSpotCustomerDetails({}), null);
  assert.equal(validateOnSpotCustomerDetails({ customerName: 'Jane' }), null); // phone blank ok
  assert.equal(validateOnSpotCustomerDetails({ customerPhone: '9876543210' }), null); // name blank ok
});

test('a provided phone is still format-checked', () => {
  const r = validateOnSpotCustomerDetails({ customerPhone: '123' });
  assert.equal(r && r.code, 'INVALID_CUSTOMER_PHONE');
});

test('a provided email is still format-checked', () => {
  const r = validateOnSpotCustomerDetails({ customerEmail: 'not-an-email' });
  assert.equal(r && r.code, 'INVALID_CUSTOMER_EMAIL');
});

test('an over-long name is rejected', () => {
  const r = validateOnSpotCustomerDetails({ customerName: 'x'.repeat(101) });
  assert.equal(r && r.code, 'INVALID_CUSTOMER_NAME');
});

test('fully specified valid details pass', () => {
  assert.equal(validateOnSpotCustomerDetails({ customerName: 'Jane Doe', customerPhone: '+91 98765 43210', customerEmail: 'jane@example.com' }), null);
});
