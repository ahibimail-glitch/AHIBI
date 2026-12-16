const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const DailyEvent = require('../models/DailyEvent');
const { buildCanonicalCheckout, expandPaymentTicketUnits } = require('../services/eventPaymentSettlementService');
const eventId = new mongoose.Types.ObjectId();
const ticketId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();
const dates = Array.from({length: 8}, (_, i) => new Date('2026-12-' + (17 + i) + 'T00:00:00.000Z'));
DailyEvent.findById = async () => ({
  _id: eventId, title: 'Noel Christmas Wonderland', slug: 'noel-christmas-wonderland-2026',
  allowMultipleDates: true, status: 'approved', activeDates: dates, excludedDates: [],
  ticketTypes: [{ _id: ticketId, name: 'General Admission', price: 100 }]
});
const user = { _id: userId };
function checkout(days, quantity = 2) {
  return buildCanonicalCheckout({
    bookingDetails: {
      dailyEvent: eventId, selectedDate: days[0], user: { id: userId },
      tickets: days.map(selectedDate => ({ selectedDate, ticketTypeId: ticketId, quantity, price: 100 }))
    }, authenticatedUser: user
  });
}
(async () => {
  const result = await checkout(dates);
  assert.equal(result.amountPaise, 160000);
  assert.equal(result.bookingDetails.tickets.length, 8);
  assert.equal(new Date(result.bookingDetails.tickets[7].selectedDate).toISOString().slice(0,10), '2026-12-24');
  assert.equal(expandPaymentTicketUnits(result.bookingDetails.tickets, 'pay_test', 80).length, 16);
  await assert.rejects(checkout([dates[0], dates[0]]), /unavailable or repeated/);
  await assert.rejects(checkout([new Date('2026-12-25T00:00:00Z')]), /not available|unavailable/);
  console.log('Multi-date checkout smoke tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
