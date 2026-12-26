const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Razorpay = require('razorpay');
const QRCode = require('qrcode');
const PDFDocument = require('pdfkit');
const SwitchArenaBooking = require('../models/SwitchArenaBooking');
const Booking = require('../models/Booking');
const Event = require('../models/Event');
const Scan = require('../models/Scan');

function sameSecret(provided, expected) {
  const left = Buffer.from(String(provided || ''), 'utf8');
  const right = Buffer.from(String(expected || ''), 'utf8');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}
const holdWindowMs = 5 * 60 * 1000;
const prices = { 2: 10000, 4: 15000, 6: 18000, 8: 20000, 10: 25000 };
const drinks = {
  2: ['Jameson bottle', 'Absolut bottle', 'Baileys bottle'],
  4: ['Jameson bottle', 'Absolut bottle', 'Baileys bottle', 'Jägermeister bottle + 5 Red Bull'],
  6: ['Jameson x 2 bottles', 'Absolut x 2 bottles', 'Baileys x 2 bottles', 'Jägermeister x 1 bottle + 5 Red Bull'],
  8: ['Jameson x 2 bottles', 'Absolut x 2 bottles', 'Baileys x 2 bottles', 'Jägermeister x 1 bottle + bucket of beer'],
  10: ['Jameson x 2 bottles', 'Absolut x 2 bottles', 'Baileys x 2 bottles', 'Jägermeister x 1 bottle + bucket of beer'],
};
const inventories = { 'M2-': [2, 'main', 6], 'M4-': [4, 'main', 17], 'M6-': [6, 'main', 3], 'M8-': [8, 'main', 6], 'G4-': [4, 'gallery', 2], 'G6-': [6, 'gallery', 1], 'V8-': [8, 'vip', 2], 'V10-': [10, 'vip', 4] };
const foodLabels = { 'chilli-chicken': 'China Town chilli chicken', 'pork-bhujia': 'Pork bhujia', 'salt-corn': 'Salt corn & pepper', 'dragon-paneer': 'Dragon paneer' };
let razorpay;
try { razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET }); }
catch (error) { console.error('[Switch Arena] Razorpay init failed:', error.message); }

function tableDetails(tableId) {
  const prefix = Object.keys(inventories).find((key) => tableId.startsWith(key));
  if (!prefix) return null;
  const [capacity, zone, count] = inventories[prefix];
  const index = Number(tableId.slice(prefix.length));
  return Number.isInteger(index) && index >= 1 && index <= count ? { capacity, zone } : null;
}
function signatureValid(orderId, paymentId, signature) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature) || !process.env.RAZORPAY_KEY_SECRET) return false;
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(orderId + '|' + paymentId).digest();
  const got = Buffer.from(signature, 'hex');
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}
async function ensureScannerEvent(userId) {
  let event = await Event.findOne({ slug: 'switch-arena-new-years-eve-2026' });
  if (event) return event;
  try {
    event = await Event.create({
      title: 'Switch Arena · New Year’s Eve Table Reservations',
      slug: 'switch-arena-new-years-eve-2026',
      description: 'Paid table reservations for the Switch Arena New Year’s Eve event. Scan each table ticket once at entry.',
      banner: '/switch-arena-assets/switch-nye-poster.webp',
      coverImage: '/switch-arena-assets/switch-nye-poster.webp',
      organizer: userId, createdBy: userId,
      startDate: new Date('2026-12-31T19:00:00+05:30'), endDate: new Date('2027-01-01T01:00:00+05:30'),
      category: 'Music', status: 'approved', approvalStatus: 'approved', approvedAt: new Date(), approvedBy: userId,
      isPublic: false, isFeatured: false, isFreeEvent: false,
      location: { address: 'Switch Arena', city: 'Dimapur', state: 'Nagaland', country: 'India', coordinates: { type: 'Point', coordinates: [0, 0] } },
      ticketTypes: [2,4,6,8,10].map((capacity) => ({ name: 'Table for ' + capacity, description: 'One table reservation; one table ticket admits the booked group.', price: prices[capacity], basePrice: prices[capacity], quantity: 100, capacity: 1, sold: 0 })),
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    event = await Event.findOne({ slug: 'switch-arena-new-years-eve-2026' });
  }
  if (!event) throw new Error('Could not prepare the hidden Switch Arena scanner event.');
  return event;
}
async function attachCheckInData(bookings) {
  const ids = bookings.map((item) => item.scannerBooking).filter(Boolean);
  if (!ids.length) return bookings.map((item) => ({ ...item, checkInStatus: 'not_checked_in', checkInCount: 0 }));
  const [scannerBookings, counts] = await Promise.all([
    Booking.find({ _id: { $in: ids } }).select('_id status entryVerifiedAt').lean(),
    Scan.aggregate([{ $match: { ticket: { $in: ids } } }, { $group: { _id: '$ticket', count: { $sum: 1 }, latest: { $max: '$timestamp' } } }]),
  ]);
  const byId = new Map(scannerBookings.map((b) => [String(b._id), b]));
  const countById = new Map(counts.map((c) => [String(c._id), c]));
  return bookings.map((item) => {
    const linked = item.scannerBooking ? byId.get(String(item.scannerBooking)) : null;
    const scan = item.scannerBooking ? countById.get(String(item.scannerBooking)) : null;
    const checkedIn = linked?.status === 'checked-in' || Number(scan?.count || 0) > 0;
    return { ...item, checkInStatus: checkedIn ? 'checked_in' : 'not_checked_in', checkedInAt: linked?.entryVerifiedAt || scan?.latest || null, checkInCount: Number(scan?.count || 0) };
  });
}

exports.createBooking = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'user') return res.status(403).json({ success: false, message: 'Please sign in with a customer account to book a table.' });
    if (!razorpay) return res.status(503).json({ success: false, message: 'Payments are temporarily unavailable.' });
    const body = req.body || {};
    const customerName = String(body.customerName || '').trim().slice(0, 100);
    const phone = String(body.phone || '').trim();
    const tableId = String(body.tableId || '').trim().toUpperCase();
    const table = tableDetails(tableId);
    if (!customerName) return res.status(400).json({ success: false, message: 'Enter the booking name.' });
    if (!/^\+?[0-9\s()-]{7,18}$/.test(phone) || phone.replace(/\D/g, '').length < 7) return res.status(400).json({ success: false, message: 'Enter a valid phone number.' });
    if (!table) return res.status(400).json({ success: false, message: 'That table selection is not valid.' });
    if (!drinks[table.capacity].includes(body.drink)) return res.status(400).json({ success: false, message: 'Choose a drink package for your table.' });
    const food = String(body.food || '');
    if (!Object.hasOwn(foodLabels, food)) return res.status(400).json({ success: false, message: 'Choose one food option.' });
    const seats = Array.isArray(body.preferredSeats) ? [...new Set(body.preferredSeats.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= table.capacity))].sort((a,b) => a-b) : [];
    const extraGuests = table.capacity === 2 ? 0 : Math.max(0, Math.min(10, Number.parseInt(body.extraGuests, 10) || 0));
    const now = new Date();
    const occupied = await SwitchArenaBooking.findOne({ tableId, $or: [{ status: 'confirmed' }, { status: 'pending_confirmation', createdAt: { $gte: new Date(now.getTime() - holdWindowMs) } }] }).lean();
    if (occupied) {
      const holdExpiresAt = new Date(new Date(occupied.createdAt).getTime() + holdWindowMs).toISOString();
      const sameCheckout = String(occupied.user) === String(req.user._id) && occupied.paymentStatus === 'pending' &&
        occupied.customerName === customerName && occupied.phone === phone && occupied.drink === body.drink &&
        occupied.food === food && occupied.extraGuests === extraGuests &&
        JSON.stringify(occupied.preferredSeats || []) === JSON.stringify(seats);
      if (sameCheckout && occupied.razorpayOrderId) {
        const existingOrder = await razorpay.orders.fetch(occupied.razorpayOrderId);
        if (existingOrder.status === 'created') {
          return res.status(200).json({ success: true, data: { bookingRef: occupied.bookingRef, status: occupied.status, orderId: existingOrder.id, amount: existingOrder.amount, currency: existingOrder.currency, key: process.env.RAZORPAY_KEY_ID, name: 'Switch Arena', description: 'Table for ' + table.capacity + ' · New Year’s Eve', prefill: { name: occupied.customerName, contact: occupied.phone }, holdExpiresAt } });
        }
      }
      return res.status(409).json({
        success: false,
        message: 'This table is temporarily reserved during another checkout. Please try again after the countdown.',
        data: { holdExpiresAt },
      });
    }
    const amount = prices[table.capacity] + extraGuests * 2000;
    const bookingRef = 'SW-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const receipt = bookingRef.slice(0, 40);
    const order = await razorpay.orders.create({ amount: amount * 100, currency: 'INR', receipt, notes: { product: 'switch-arena-table', userId: String(req.user._id), bookingRef, tableId } });
    const event = await ensureScannerEvent(req.user._id);
    const booking = await SwitchArenaBooking.create({
      bookingRef, user: req.user._id, customerName, phone, tableId, capacity: table.capacity, zone: table.zone,
      packagePrice: prices[table.capacity], extraGuests, extraGuestRate: 2000, estimatedTotal: amount,
      drink: body.drink, food, preferredSeats: seats, status: 'pending_confirmation',
      paymentStatus: 'pending', razorpayOrderId: order.id, scannerEvent: event._id,
    });
    return res.status(201).json({ success: true, data: { bookingRef, status: booking.status, orderId: order.id, amount: order.amount, currency: order.currency, key: process.env.RAZORPAY_KEY_ID, name: 'Switch Arena', description: 'Table for ' + table.capacity + ' · New Year’s Eve', prefill: { name: customerName, contact: phone }, holdExpiresAt: new Date(new Date(booking.createdAt).getTime() + holdWindowMs).toISOString() } });
  } catch (error) {
    const razorpayError = error?.error || {};
    console.error('[Switch Arena] create payment order failed:', razorpayError.description || error?.message || razorpayError.code || 'unknown Razorpay error', { code: razorpayError.code, field: razorpayError.field, statusCode: error?.statusCode });
    return res.status(500).json({ success: false, message: 'Could not start your table payment. Please try again.' });
  }
};

exports.verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
    if (!orderId || !paymentId || !signature || !signatureValid(orderId, paymentId, signature)) return res.status(400).json({ success: false, message: 'Payment verification failed.' });
    const booking = await SwitchArenaBooking.findOne({ razorpayOrderId: orderId });
    if (!booking) return res.status(404).json({ success: false, message: 'Table reservation was not found.' });
    if (String(booking.user) !== String(req.user._id)) return res.status(403).json({ success: false, message: 'This checkout belongs to a different account.' });
    if (booking.status === 'confirmed' && booking.scannerBooking) {
      const scannerBooking = await Booking.findById(booking.scannerBooking).select('qrCode event ticketType').lean();
      return res.json({ success: true, message: 'Table booking confirmed.', data: { bookingRef: booking.bookingRef, qrCode: scannerBooking?.qrCode, ticketType: scannerBooking?.ticketType, eventId: String(booking.scannerEvent) } });
    }
    const payment = await razorpay.payments.fetch(paymentId);
    if (payment.order_id !== orderId || payment.status !== 'captured' || payment.captured !== true || Number(payment.amount) !== Math.round(booking.estimatedTotal * 100)) {
      return res.status(409).json({ success: false, pending: true, message: 'Payment is not captured yet. Please do not pay again; refresh your booking shortly.' });
    }
    const type = 'Table for ' + booking.capacity;
    const scannerBooking = await Booking.findOne({ razorpayOrderId: orderId }).select('+ticketQrToken');
    let ticketBooking = scannerBooking;
    if (!ticketBooking) {
      const ticketToken = crypto.randomBytes(24).toString('hex');
      ticketBooking = await Booking.create({
        event: booking.scannerEvent, eventSnapshot: { _id: booking.scannerEvent, title: 'Switch Arena · New Year’s Eve Table Reservation', banner: '/switch-arena-assets/switch-nye-poster.webp', startDate: new Date('2026-12-31T19:00:00+05:30'), endDate: new Date('2027-01-01T01:00:00+05:30'), location: { address: 'Switch Arena', city: 'Dimapur' } },
        user: req.user._id, bookingSource: 'online', ticketType: type, quantity: 1, price: booking.estimatedTotal, total: booking.estimatedTotal,
        status: 'confirmed', paymentStatus: 'completed', paymentProvider: 'razorpay', paymentId, razorpayPaymentId: paymentId,
        razorpayOrderId: orderId, customerName: booking.customerName, customerPhone: booking.phone,
        selectedDate: new Date('2026-12-31T19:00:00+05:30'), bookedAt: new Date(), ticketQrToken: ticketToken,
      });
    }
    if (!ticketBooking.qrCode) {
      if (!ticketBooking.ticketQrToken) ticketBooking.ticketQrToken = crypto.randomBytes(24).toString('hex');
      const payload = JSON.stringify({ bookingId: String(ticketBooking._id), ticketToken: ticketBooking.ticketQrToken, name: booking.customerName, ticketType: type, bookingDate: '2026-12-31T19:00:00+05:30', eventName: 'Switch Arena · New Year’s Eve Table Reservation', tableId: booking.tableId });
      ticketBooking.qrCode = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'H', margin: 2, width: 640 });
      await ticketBooking.save();
    }
    booking.status = 'confirmed';
    booking.paymentStatus = 'completed';
    booking.paymentId = paymentId;
    booking.scannerBooking = ticketBooking._id;
    booking.paidAt = new Date();
    await booking.save();
    return res.status(201).json({ success: true, message: 'Table booking confirmed.', data: { bookingRef: booking.bookingRef, qrCode: ticketBooking.qrCode, ticketType: type, eventId: String(booking.scannerEvent) } });
  } catch (error) {
    console.error('[Switch Arena] payment settlement failed:', error.message);
    return res.status(500).json({ success: false, pending: true, message: 'Payment was received or is still being checked. Please do not pay again; refresh shortly.' });
  }
};

exports.downloadTicket = async (req, res) => {
  try {
    const booking = await SwitchArenaBooking.findOne({ bookingRef: req.params.bookingRef, user: req.user._id, status: 'confirmed' }).lean();
    if (!booking?.scannerBooking) return res.status(404).json({ success: false, message: 'Paid table ticket not found.' });
    const ticket = await Booking.findById(booking.scannerBooking).select('+ticketQrToken qrCode ticketType').lean();
    if (!ticket?.qrCode) return res.status(404).json({ success: false, message: 'Ticket QR is not ready yet. Please refresh in a moment.' });
    const doc = new PDFDocument({ size: 'A5', margin: 34 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="switch-arena-' + booking.bookingRef + '-ticket.pdf"');
    doc.pipe(res);
    doc.rect(0,0,420,595).fill('#fbf8ff');
    doc.fillColor('#30134f').fontSize(22).font('Helvetica-Bold').text('SWITCH ARENA', 34, 34);
    doc.fillColor('#5d3b7d').fontSize(11).font('Helvetica').text('NEW YEAR’S EVE · 31 DECEMBER 2026', 34, 64);
    doc.moveTo(34,88).lineTo(386,88).strokeColor('#cdb5e8').stroke();
    doc.fillColor('#181421').fontSize(26).font('Helvetica-Bold').text('TABLE FOR ' + booking.capacity, 34, 112);
    doc.fillColor('#474052').fontSize(12).font('Helvetica').text('Event: Switch Arena · New Year’s Eve', 34, 154);
    doc.text('Date: Thursday, 31 December 2026 · 7:00 PM onwards', 34, 176);
    doc.text('Table: ' + booking.tableId + ' · ' + booking.zone.toUpperCase(), 34, 198);
    doc.text('Booking under: ' + booking.customerName, 34, 220);
    doc.text('Booking ref: ' + booking.bookingRef, 34, 242);
    doc.image(Buffer.from(ticket.qrCode.split(',')[1], 'base64'), 135, 278, { width: 150, height: 150 });
    doc.fillColor('#5d3b7d').fontSize(10).text('Show this QR at the entrance. One scan checks in the complete table booking.', 48, 446, { width: 324, align: 'center' });
    doc.fillColor('#6b6472').fontSize(8).text('Paid booking · Keep this ticket ready for scanning.', 34, 492, { width: 352, align: 'center' });
    doc.end();
  } catch (error) {
    console.error('[Switch Arena] ticket PDF failed:', error.message);
    return res.status(500).json({ success: false, message: 'Could not create the ticket PDF.' });
  }
};

exports.organiserLogin = async (req, res) => {
  const expectedUser = process.env.SWITCH_ORGANIZER_USERNAME;
  const expectedPassword = process.env.SWITCH_ORGANIZER_PASSWORD;
  if (!expectedUser || !expectedPassword || !process.env.JWT_SECRET) return res.status(503).json({ success: false, message: 'Switch organiser access is not configured yet.' });
  const { username, password } = req.body || {};
  if (!sameSecret(username, expectedUser) || !sameSecret(password, expectedPassword)) return res.status(401).json({ success: false, message: 'Username or password is incorrect.' });
  const token = jwt.sign({ role: 'switch_organiser', scope: 'switch_bookings' }, process.env.JWT_SECRET, { expiresIn: '12h', issuer: 'ahibi', audience: 'switch-organiser' });
  return res.json({ success: true, data: { token, expiresIn: 43200 } });
};

exports.organiserBookings = async (_req, res) => {
  try {
    const raw = await SwitchArenaBooking.find({}).select('bookingRef customerName phone tableId capacity zone packagePrice extraGuests extraGuestRate estimatedTotal drink food preferredSeats status paymentStatus paymentId scannerBooking scannerEvent paidAt createdAt').sort({ createdAt: -1 }).lean();
    const bookings = await attachCheckInData(raw);
    const paid = bookings.filter((item) => item.paymentStatus === 'completed' && item.status === 'confirmed');
    return res.json({ success: true, data: { bookings, stats: { paid: paid.length, checkedIn: paid.filter((item) => item.checkInStatus === 'checked_in').length, notCheckedIn: paid.filter((item) => item.checkInStatus !== 'checked_in').length, revenue: paid.reduce((sum, item) => sum + Number(item.estimatedTotal || 0), 0) } } });
  } catch (error) {
    console.error('[Switch Arena] organiser bookings failed:', error.message);
    return res.status(500).json({ success: false, message: 'Could not load Switch Arena bookings.' });
  }
};
