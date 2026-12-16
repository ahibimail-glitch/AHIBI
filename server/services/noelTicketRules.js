const { dateKey } = require('./hornbillFestivalAccess');
const NOEL_SLUG = 'noel-christmas-wonderland-2026';
const NOEL_ID = '6b22bdeea8c1de1286cc744c';
function isNoelEvent(event) {
  return String(event?._id || '') === NOEL_ID || event?.slug === NOEL_SLUG;
}
function noelTicketDateAllowed(event, booking, assignment, workDate = '', now = new Date()) {
  if (!booking || String(booking.event) !== String(event?._id)) return false;
  const ticketDate = dateKey(booking.selectedDate);
  const dates = (event.activeDates || []).map(dateKey);
  return Boolean(ticketDate && dates.includes(ticketDate) && ticketDate === dateKey(now) &&
    (!workDate || workDate === ticketDate) &&
    (!Array.isArray(assignment?.allowedDays) || !assignment.allowedDays.length || assignment.allowedDays.includes(ticketDate)));
}
module.exports = { NOEL_ID, NOEL_SLUG, isNoelEvent, noelTicketDateAllowed };
