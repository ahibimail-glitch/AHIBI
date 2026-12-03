const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const HeliOperator = require('../models/HeliOperator');
const HeliBooking = require('../models/HeliBooking');
const HeliTaxiiLead = require('../models/HeliTaxiiLead');

function genPassword() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}
function opView(o) { return { id: String(o._id), name: o.name, username: o.username, active: o.active }; }
function sign(op) {
  return jwt.sign({ role: 'helioperator', id: String(op._id), tokenVersion: op.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '30d' });
}
function bookingView(b) {
  return {
    orderId: b.orderId, bookingRef: b.bookingRef, paymentId: b.paymentId,
    name: b.contact && b.contact.name, email: b.contact && b.contact.email, phone: b.contact && b.contact.phone,
    productName: b.productName, sector: b.sector, date: b.date, slotLabel: b.slotLabel,
    seats: b.seats, passengers: b.passengers || [], amount: b.amount, status: b.status, createdAt: b.createdAt,
  };
}
const PENDING = ['created', 'settling'];
const OTHER = ['failed', 'no_seats', 'refunded'];

async function buildDashboard(operator) {
  const bookings = await HeliBooking.find({ test: { $ne: true } }).sort({ date: 1, createdAt: -1 }).limit(2000).lean();
  const confirmed = bookings.filter((b) => b.status === 'completed').map(bookingView);
  const pending = bookings.filter((b) => PENDING.includes(b.status)).map(bookingView);
  const other = bookings.filter((b) => OTHER.includes(b.status)).map(bookingView);
  const leadDocs = await HeliTaxiiLead.find({}).populate('user', 'name email phone').sort({ createdAt: -1 }).limit(1000).lean();
  const leads = leadDocs.map((l) => ({
    name: l.user && l.user.name, email: l.user && l.user.email, phone: l.user && l.user.phone,
    packageName: l.packageName, price: l.price, duration: l.duration, createdAt: l.createdAt,
  }));
  const sum = (arr, key) => arr.reduce((s, x) => s + (Number(x[key]) || 0), 0);
  const summary = {
    confirmedCount: confirmed.length, confirmedSeats: sum(confirmed, 'seats'), confirmedRevenue: sum(confirmed, 'amount'),
    pendingCount: pending.length, pendingSeats: sum(pending, 'seats'),
    otherCount: other.length, leadsCount: leads.length,
  };
  return { operator: opView(operator), summary, confirmed, pending, other, leads };
}

exports.operatorLogin = async (req, res) => {
  try {
    const username = String((req.body && req.body.username) || '').trim().toLowerCase();
    const password = String((req.body && req.body.password) || '');
    if (!username || !password) return res.status(400).json({ success: false, message: 'Username and password are required.' });
    const operator = await HeliOperator.findOne({ username });
    if (!operator || !operator.active) return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    const ok = await bcrypt.compare(password, operator.passwordHash);
    if (!ok) return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    const token = sign(operator);
    const data = await buildDashboard(operator);
    return res.json({ success: true, data: { token, ...data } });
  } catch (e) { console.error('[Heli] operatorLogin', e); return res.status(500).json({ success: false, message: 'Login failed.' }); }
};

exports.operatorDashboard = async (req, res) => {
  try { return res.json({ success: true, data: await buildDashboard(req.heliOperator) }); }
  catch (e) { console.error('[Heli] operatorDashboard', e); return res.status(500).json({ success: false, message: 'Failed to load dashboard.' }); }
};

exports.adminListOperators = async (req, res) => {
  try { const ops = await HeliOperator.find({}).sort({ createdAt: 1 }); return res.json({ success: true, data: ops.map(opView) }); }
  catch (e) { console.error('[Heli] adminListOperators', e); return res.status(500).json({ success: false, message: 'Failed to load operators.' }); }
};

exports.adminCreateOperator = async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || 'Operator').trim();
    const username = String(b.username || '').trim().toLowerCase();
    const custom = (typeof b.password === 'string' && b.password.trim()) ? b.password.trim() : null;
    if (!username) return res.status(400).json({ success: false, message: 'A username is required.' });
    if (!/^[a-z0-9._-]{3,}$/.test(username)) return res.status(400).json({ success: false, message: 'Username must be 3+ chars: letters, numbers, . _ - only.' });
    if (custom && custom.length < 6) return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    const exists = await HeliOperator.findOne({ username });
    if (exists) return res.status(409).json({ success: false, message: 'That username is already taken.' });
    const password = custom || genPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const operator = await HeliOperator.create({ name: name || 'Operator', username, passwordHash });
    return res.json({ success: true, message: 'Operator created', data: { operator: opView(operator), password } });
  } catch (e) { console.error('[Heli] adminCreateOperator', e); return res.status(500).json({ success: false, message: 'Failed to create operator.' }); }
};

exports.adminResetOperatorPassword = async (req, res) => {
  try {
    const operator = await HeliOperator.findById(req.params.id);
    if (!operator) return res.status(404).json({ success: false, message: 'Operator not found.' });
    const password = genPassword();
    operator.passwordHash = await bcrypt.hash(password, 10);
    operator.tokenVersion = (operator.tokenVersion || 0) + 1;
    await operator.save();
    return res.json({ success: true, message: 'Password reset', data: { operator: opView(operator), password } });
  } catch (e) { console.error('[Heli] adminResetOperatorPassword', e); return res.status(500).json({ success: false, message: 'Failed to reset password.' }); }
};

exports.adminUpdateOperator = async (req, res) => {
  try {
    const operator = await HeliOperator.findById(req.params.id);
    if (!operator) return res.status(404).json({ success: false, message: 'Operator not found.' });
    const b = req.body || {};
    if (typeof b.name === 'string' && b.name.trim()) operator.name = b.name.trim();
    if (typeof b.active === 'boolean') { operator.active = b.active; if (!b.active) operator.tokenVersion = (operator.tokenVersion || 0) + 1; }
    await operator.save();
    return res.json({ success: true, message: 'Saved', data: opView(operator) });
  } catch (e) { console.error('[Heli] adminUpdateOperator', e); return res.status(500).json({ success: false, message: 'Failed to update operator.' }); }
};

exports.adminDeleteOperator = async (req, res) => {
  try { await HeliOperator.deleteOne({ _id: req.params.id }); return res.json({ success: true, message: 'Operator removed' }); }
  catch (e) { console.error('[Heli] adminDeleteOperator', e); return res.status(500).json({ success: false, message: 'Failed to remove operator.' }); }
};
