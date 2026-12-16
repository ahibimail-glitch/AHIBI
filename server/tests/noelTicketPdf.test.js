const test = require('node:test');
const assert = require('node:assert/strict');
const { noelQrPayload, formatVisitDate, createNoelTicketsPdf } = require('../services/noelTicketPdfService');
test('QR contains scanner identity and optional replacement token', () => {
  assert.deepEqual(noelQrPayload({ _id: 'booking', ticketQrToken: 'token' }, 'event'), {
    bookingId: 'booking', eventId: 'event', ticketToken: 'token',
  });
  assert.match(formatVisitDate('2026-12-17T00:00:00Z'), /17 December 2026/);
});
test('PDF has a separate page for each dated entry', async () => {
  const pdf = await createNoelTicketsPdf([
    { _id: 'one', selectedDate: '2026-12-17T00:00:00Z' },
    { _id: 'two', selectedDate: '2026-12-18T00:00:00Z' },
  ], { _id: 'event', title: 'Noel Christmas Wonderland' });
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 2);
});
