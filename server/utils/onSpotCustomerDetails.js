'use strict';

// Box-office attendee details are OPTIONAL. A sale (and its wristband
// issuance) must succeed when the attendee name and/or phone are blank.
// Only a provided value is validated for format/length.
function validateOnSpotCustomerDetails({ customerName = '', customerPhone = '', customerEmail = '' } = {}) {
  const name = String(customerName || '').trim();
  const phone = String(customerPhone || '').trim();
  const email = String(customerEmail || '').trim().toLowerCase();

  if (name.length > 100) {
    return { code: 'INVALID_CUSTOMER_NAME', message: 'Customer name must be 100 characters or fewer.' };
  }
  if (phone) {
    const phoneDigits = phone.replace(/\D/g, '');
    if (phone.length > 25 || phoneDigits.length < 7 || phoneDigits.length > 15) {
      return { code: 'INVALID_CUSTOMER_PHONE', message: 'Enter a valid customer phone number.' };
    }
  }
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return { code: 'INVALID_CUSTOMER_EMAIL', message: 'Enter a valid customer email address.' };
  }
  return null;
}

module.exports = { validateOnSpotCustomerDetails };
