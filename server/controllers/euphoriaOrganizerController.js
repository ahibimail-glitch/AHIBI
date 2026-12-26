const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const EuphoriaBooking = require('../models/EuphoriaBooking');

function sameSecret(provided, expected) {
  const left = Buffer.from(String(provided || ''), 'utf8');
  const right = Buffer.from(String(expected || ''), 'utf8');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

exports.login = async (req, res) => {
  const expectedUser = process.env.EUPHORIA_ORGANIZER_USERNAME;
  const expectedPassword = process.env.EUPHORIA_ORGANIZER_PASSWORD;
  if (!expectedUser || !expectedPassword || !process.env.JWT_SECRET) {
    return res.status(503).json({ success: false, message: 'Organiser access is not configured yet.' });
  }

  const { username, password } = req.body || {};
  if (!sameSecret(username, expectedUser) || !sameSecret(password, expectedPassword)) {
    return res.status(401).json({ success: false, message: 'Username or password is incorrect.' });
  }

  const token = jwt.sign(
    { role: 'euphoria_organizer', scope: 'euphoria_sales' },
    process.env.JWT_SECRET,
    { expiresIn: '12h', issuer: 'ahibi', audience: 'euphoria-organisers' },
  );
  return res.json({ success: true, data: { token, expiresIn: 43200 } });
};

exports.dashboard = async (_req, res) => {
  try {
    const paid = await EuphoriaBooking.find({ status: 'completed', test: { $ne: true } })
      .select('orderId paymentId contact entry camping amount tickets createdAt')
      .sort({ createdAt: -1 })
      .lean();

    let ticketsSold = 0;
    let checkedIn = 0;
    let campingPasses = 0;
    let tentPeople = 0;
    let tentRevenue = 0;
    const dayCounts = {};
    const bookings = paid.map((booking) => {
      const activeTickets = (booking.tickets || []).filter((ticket) => ticket.status === 'active');
      const entryTickets = activeTickets.filter((ticket) => ticket.type === 'entry');
      const campingTickets = activeTickets.filter((ticket) => ticket.type === 'camping');
      ticketsSold += entryTickets.length;
      checkedIn += entryTickets.filter((ticket) => (ticket.checkIns || []).length > 0).length;
      campingPasses += campingTickets.length;
      entryTickets.forEach((ticket) => {
        (ticket.validDays || []).forEach((day) => { dayCounts[day] = (dayCounts[day] || 0) + 1; });
      });
      const campingType = booking.camping?.type || 'none';
      const campingPeople = Number(booking.camping?.people || 0);
      const isTentBooking = campingType === 'tent' && campingPeople > 0;
      if (isTentBooking) {
        tentPeople += campingPeople;
        tentRevenue += Number(booking.camping?.amount || 0);
      }
      return {
        orderId: booking.orderId,
        customer: booking.contact?.name || '—',
        entryPeople: Number(booking.entry?.people || 0),
        entryDays: booking.entry?.days || [],
        campingPeople,
        campingType,
        campingDays: booking.camping?.days || [],
        campingAmount: Number(booking.camping?.amount || 0),
        isTentBooking,
        amount: Number(booking.amount || 0),
        ticketCount: entryTickets.length,
        campingPassCount: campingTickets.length,
        checkedInCount: entryTickets.filter((ticket) => (ticket.checkIns || []).length > 0).length,
        createdAt: booking.createdAt,
      };
    });

    return res.json({
      success: true,
      data: {
        bookingCount: paid.length,
        revenue: paid.reduce((sum, booking) => sum + Number(booking.amount || 0), 0),
        ticketsSold,
        checkedIn,
        campingPasses,
        tentPeople,
        tentRevenue,
        perDay: Object.entries(dayCounts).sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count })),
        bookings,
      },
    });
  } catch (error) {
    console.error('[Euphoria organiser] dashboard load failed:', error.message);
    return res.status(500).json({ success: false, message: 'Could not load Euphoria sales.' });
  }
};
