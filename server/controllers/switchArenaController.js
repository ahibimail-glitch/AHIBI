const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const SwitchArenaBooking = require('../models/SwitchArenaBooking');

function sameSecret(provided, expected) {
  const left = Buffer.from(String(provided || ''), 'utf8');
  const right = Buffer.from(String(expected || ''), 'utf8');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

const prices = { 2: 10000, 4: 15000, 6: 18000, 8: 20000, 10: 25000 };
const drinks = {
  2: ['Jameson bottle', 'Absolut bottle', 'Baileys bottle'],
  4: ['Jameson bottle', 'Absolut bottle', 'Baileys bottle', 'Jägermeister bottle + 5 Red Bull'],
  6: ['Jameson x 2 bottles', 'Absolut x 2 bottles', 'Baileys x 2 bottles', 'Jägermeister x 1 bottle + 5 Red Bull'],
  8: ['Jameson x 2 bottles', 'Absolut x 2 bottles', 'Baileys x 2 bottles', 'Jägermeister x 1 bottle + bucket of beer'],
  10: ['Jameson x 2 bottles', 'Absolut x 2 bottles', 'Baileys x 2 bottles', 'Jägermeister x 1 bottle + bucket of beer'],
};
const inventories = { 'M2-': [2, 'main', 6], 'M4-': [4, 'main', 17], 'M6-': [6, 'main', 3], 'M8-': [8, 'main', 6], 'G4-': [4, 'gallery', 2], 'G6-': [6, 'gallery', 1], 'V8-': [8, 'vip', 2], 'V10-': [10, 'vip', 4] };

function tableDetails(tableId) {
  const prefix = Object.keys(inventories).find((key) => tableId.startsWith(key));
  if (!prefix) return null;
  const [capacity, zone, count] = inventories[prefix];
  const index = Number(tableId.slice(prefix.length));
  if (!Number.isInteger(index) || index < 1 || index > count) return null;
  return { capacity, zone };
}

exports.createBooking = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'user') {
      return res.status(403).json({ success: false, message: 'Please sign in with a customer account to request a table.' });
    }
    const body = req.body || {};
    const customerName = String(body.customerName || '').trim().slice(0, 100);
    const phone = String(body.phone || '').trim();
    const tableId = String(body.tableId || '').trim().toUpperCase();
    const table = tableDetails(tableId);
    if (!customerName) return res.status(400).json({ success: false, message: 'Enter the booking name.' });
    if (!/^\+?[0-9\s()-]{7,18}$/.test(phone) || phone.replace(/\D/g, '').length < 7) {
      return res.status(400).json({ success: false, message: 'Enter a valid phone number.' });
    }
    if (!table) return res.status(400).json({ success: false, message: 'That table selection is not valid.' });
    if (!drinks[table.capacity].includes(body.drink)) return res.status(400).json({ success: false, message: 'Choose a drink package for your table.' });
    const food = String(body.food || '');
    if (!['chilli-chicken', 'pork-bhujia', 'salt-corn', 'dragon-paneer'].includes(food)) {
      return res.status(400).json({ success: false, message: 'Choose one food option.' });
    }
    const seats = Array.isArray(body.preferredSeats) ? [...new Set(body.preferredSeats.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= table.capacity))].sort((a, b) => a - b) : [];
    const extraGuests = table.capacity === 2 ? 0 : Math.max(0, Math.min(10, Number.parseInt(body.extraGuests, 10) || 0));
    const booking = await SwitchArenaBooking.create({
      bookingRef: 'SW-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      user: req.user._id,
      customerName,
      phone,
      tableId,
      capacity: table.capacity,
      zone: table.zone,
      packagePrice: prices[table.capacity],
      extraGuests,
      extraGuestRate: 1500,
      estimatedTotal: prices[table.capacity] + extraGuests * 1500,
      drink: body.drink,
      food,
      preferredSeats: seats,
    });
    return res.status(201).json({ success: true, data: { bookingRef: booking.bookingRef, status: booking.status } });
  } catch (error) {
    console.error('[Switch Arena] booking request failed:', error.message);
    return res.status(500).json({ success: false, message: 'Could not save your table request. Please try again.' });
  }
};

exports.organiserLogin = async (req, res) => {
  const expectedUser = process.env.SWITCH_ORGANIZER_USERNAME;
  const expectedPassword = process.env.SWITCH_ORGANIZER_PASSWORD;
  if (!expectedUser || !expectedPassword || !process.env.JWT_SECRET) {
    return res.status(503).json({ success: false, message: 'Switch organiser access is not configured yet.' });
  }
  const { username, password } = req.body || {};
  if (!sameSecret(username, expectedUser) || !sameSecret(password, expectedPassword)) {
    return res.status(401).json({ success: false, message: 'Username or password is incorrect.' });
  }
  const token = jwt.sign({ role: 'switch_organiser', scope: 'switch_bookings' }, process.env.JWT_SECRET, {
    expiresIn: '12h', issuer: 'ahibi', audience: 'switch-organiser',
  });
  return res.json({ success: true, data: { token, expiresIn: 43200 } });
};

exports.organiserBookings = async (_req, res) => {
  try {
    const bookings = await SwitchArenaBooking.find({})
      .select('bookingRef customerName phone tableId capacity zone packagePrice extraGuests extraGuestRate estimatedTotal drink food preferredSeats status createdAt')
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, data: { bookings } });
  } catch (error) {
    console.error('[Switch Arena] organiser bookings failed:', error.message);
    return res.status(500).json({ success: false, message: 'Could not load Switch Arena bookings.' });
  }
};
