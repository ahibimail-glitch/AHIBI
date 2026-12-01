const crypto = require('crypto');
const VipBoxConfig = require('../models/VipBoxConfig');
const VipBoxPass = require('../models/VipBoxPass');
const { DEFAULT_PASSES } = require('../models/VipBoxPass');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const VipBoxRep = require('../models/VipBoxRep');

const KEY = 'nusc-dempo-vip';

async function ensureConfig() {
  let c = await VipBoxConfig.findOne({ key: KEY });
  if (!c) c = await VipBoxConfig.create({ key: KEY });
  if (!c.masterToken) { c.masterToken = `NUSCVIP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`; await c.save(); }
  return c;
}

const makeRef = (box) => `G-${box || 'X'}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

// Seed the known box leads as guests (not arrived, unseated) once.
async function seedGuests() {
  const count = await VipBoxPass.countDocuments({ key: KEY });
  if (count > 0) return;
  await VipBoxPass.insertMany(DEFAULT_PASSES.map((p) => ({
    key: KEY, passRef: makeRef(p.homeBox), guestName: p.guestName,
    homeBox: p.homeBox, currentBox: null, present: false, isWalkIn: false, active: true,
  })));
}

function presentInBox(guests, box, exceptRef) {
  return guests.filter((g) => g.present && g.currentBox === box && g.passRef !== exceptRef).length;
}

async function snapshot() {
  const config = await ensureConfig();
  const guests = await VipBoxPass.find({ key: KEY, active: true }).sort({ homeBox: 1, guestName: 1 });
  const g = (x) => ({ passRef: x.passRef, guestName: x.guestName, homeBox: x.homeBox, currentBox: x.currentBox, present: x.present, isWalkIn: x.isWalkIn });
  return {
    matchLabel: config.matchLabel,
    boxes: config.boxes.map((b) => ({
      number: b.number, capacity: b.capacity, fixed: b.fixed,
      occupants: guests.filter((x) => x.present && x.currentBox === b.number).map(g),
    })),
    guests: guests.map(g),
  };
}

function actor(req) {
  if (req.scannerStaff) return { id: String(req.scannerStaff._id), name: req.scannerStaff.username };
  if (req.user) return { id: String(req.user._id), name: req.user.name || req.user.email };
  return { id: null, name: null };
}

// Core seat/move with capacity enforcement. toBox=null unseats (marks not-arrived).
async function seatGuest({ passRef, toBox, present, actorInfo }) {
  const guest = await VipBoxPass.findOne({ key: KEY, passRef });
  if (!guest) return { error: 'Guest not found.', status: 404 };
  const config = await ensureConfig();
  if (toBox !== null && toBox !== undefined) {
    const box = config.boxes.find((b) => b.number === Number(toBox));
    if (!box) return { error: 'Invalid box.', status: 400 };
    const guests = await VipBoxPass.find({ key: KEY, active: true });
    if (presentInBox(guests, box.number, passRef) + 1 > box.capacity) {
      return { error: `Box ${box.number} is full (capacity ${box.capacity}).`, status: 409 };
    }
    guest.currentBox = box.number;
    guest.present = present === undefined ? true : present;
  } else {
    guest.currentBox = null;
    guest.present = false;
  }
  guest.scanLog.push({ at: new Date(), by: actorInfo.id, byName: actorInfo.name, toBox: guest.currentBox });
  await guest.save();
  return { guest };
}

// ================= REP CONSOLE (scanner staff) =================
exports.openConsole = async (req, res) => {
  try {
    const token = String((req.body && (req.body.token || req.body.qr)) || '').trim();
    const config = await ensureConfig();
    await seedGuests();
    if (!token || token !== config.masterToken) {
      return res.status(403).json({ success: false, message: 'Invalid or missing VIP console code.' });
    }
    return res.json({ success: true, data: await snapshot() });
  } catch (e) { console.error('[VIP] openConsole', e); return res.status(500).json({ success: false, message: 'Could not open console.' }); }
};

exports.assign = async (req, res) => {
  try {
    const b = req.body || {};
    const r = await seatGuest({ passRef: String(b.passRef || ''), toBox: b.toBox === null ? null : Number(b.toBox), present: b.present, actorInfo: actor(req) });
    if (r.error) return res.status(r.status).json({ success: false, message: r.error });
    return res.json({ success: true, message: 'Updated', data: await snapshot() });
  } catch (e) { console.error('[VIP] assign', e); return res.status(500).json({ success: false, message: 'Update failed.' }); }
};

exports.addGuest = async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const toBox = Number(b.toBox);
    if (!name) return res.status(400).json({ success: false, message: 'Guest name required.' });
    const config = await ensureConfig();
    const box = config.boxes.find((x) => x.number === toBox);
    if (!box) return res.status(400).json({ success: false, message: 'Invalid box.' });
    const guests = await VipBoxPass.find({ key: KEY, active: true });
    if (presentInBox(guests, box.number) + 1 > box.capacity) return res.status(409).json({ success: false, message: `Box ${box.number} is full.` });
    await VipBoxPass.create({ key: KEY, passRef: makeRef(toBox), guestName: name, homeBox: toBox, currentBox: toBox, present: true, isWalkIn: true, active: true });
    return res.json({ success: true, message: 'Guest added', data: await snapshot() });
  } catch (e) { console.error('[VIP] addGuest', e); return res.status(500).json({ success: false, message: 'Could not add guest.' }); }
};

exports.removeGuest = async (req, res) => {
  try {
    const passRef = String((req.body && req.body.passRef) || '');
    const guest = await VipBoxPass.findOne({ key: KEY, passRef });
    if (!guest) return res.status(404).json({ success: false, message: 'Guest not found.' });
    if (guest.isWalkIn) await VipBoxPass.deleteOne({ _id: guest._id });
    else { guest.present = false; guest.currentBox = null; await guest.save(); }
    return res.json({ success: true, message: 'Removed', data: await snapshot() });
  } catch (e) { console.error('[VIP] removeGuest', e); return res.status(500).json({ success: false, message: 'Could not remove guest.' }); }
};

// ================= ADMIN =================
exports.getAdminConfig = async (req, res) => {
  try {
    await seedGuests();
    const c = await ensureConfig();
    return res.json({ success: true, data: { matchLabel: c.matchLabel, boxes: c.boxes, masterToken: c.masterToken } });
  } catch (e) { console.error('[VIP] getAdminConfig', e); return res.status(500).json({ success: false, message: 'Failed to load config' }); }
};

exports.updateBoxes = async (req, res) => {
  try {
    const c = await ensureConfig();
    const b = req.body || {};
    if (typeof b.matchLabel === 'string' && b.matchLabel.trim()) c.matchLabel = b.matchLabel.trim();
    if (Array.isArray(b.boxes)) {
      b.boxes.forEach((bin) => {
        const box = c.boxes.find((x) => x.number === bin.number);
        if (box && bin.capacity !== undefined) box.capacity = Math.max(0, Math.floor(Number(bin.capacity) || 0));
        if (box && typeof bin.fixed === 'boolean') box.fixed = bin.fixed;
      });
      c.markModified('boxes');
    }
    await c.save();
    return res.json({ success: true, message: 'Saved', data: { matchLabel: c.matchLabel, boxes: c.boxes, masterToken: c.masterToken } });
  } catch (e) { console.error('[VIP] updateBoxes', e); return res.status(500).json({ success: false, message: 'Failed to save' }); }
};

exports.getGuests = async (req, res) => {
  try {
    await seedGuests();
    const c = await ensureConfig();
    return res.json({ success: true, data: { matchLabel: c.matchLabel, ...(await snapshot()) } });
  } catch (e) { console.error('[VIP] getGuests', e); return res.status(500).json({ success: false, message: 'Failed to load guests' }); }
};

exports.createGuest = async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.guestName || b.name || '').trim();
    const homeBox = Number(b.homeBox);
    if (!name || !homeBox) return res.status(400).json({ success: false, message: 'guestName and homeBox required.' });
    await VipBoxPass.create({ key: KEY, passRef: makeRef(homeBox), guestName: name, homeBox, currentBox: null, present: false, isWalkIn: false, active: true });
    return res.json({ success: true, message: 'Guest added' });
  } catch (e) { console.error('[VIP] createGuest', e); return res.status(500).json({ success: false, message: 'Failed to add guest' }); }
};

exports.updateGuest = async (req, res) => {
  try {
    const guest = await VipBoxPass.findOne({ key: KEY, passRef: req.params.passRef });
    if (!guest) return res.status(404).json({ success: false, message: 'Guest not found.' });
    const b = req.body || {};
    if (typeof b.guestName === 'string' && b.guestName.trim()) guest.guestName = b.guestName.trim();
    if (b.homeBox !== undefined) guest.homeBox = Number(b.homeBox);
    if (typeof b.active === 'boolean') guest.active = b.active;
    await guest.save();
    return res.json({ success: true, message: 'Saved' });
  } catch (e) { console.error('[VIP] updateGuest', e); return res.status(500).json({ success: false, message: 'Failed to update' }); }
};

exports.deleteGuest = async (req, res) => {
  try { await VipBoxPass.deleteOne({ key: KEY, passRef: req.params.passRef }); return res.json({ success: true, message: 'Deleted' }); }
  catch (e) { return res.status(500).json({ success: false, message: 'Failed to delete' }); }
};

exports.getBoard = async (req, res) => {
  try { return res.json({ success: true, data: await snapshot() }); }
  catch (e) { console.error('[VIP] getBoard', e); return res.status(500).json({ success: false, message: 'Failed to load board' }); }
};

// Reset seating/arrival for a new match (keeps roster + same QR).
exports.resetMatch = async (req, res) => {
  try {
    await VipBoxPass.updateMany({ key: KEY }, { $set: { present: false, currentBox: null } });
    // optional: delete walk-ins from the previous match
    if (req.body && req.body.clearWalkIns) await VipBoxPass.deleteMany({ key: KEY, isWalkIn: true });
    const cfg = await ensureConfig();
    cfg.boxes.forEach((b) => { b.count = 0; });
    cfg.markModified('boxes');
    await cfg.save();
    return res.json({ success: true, message: 'Reset for new match', data: await snapshot() });
  } catch (e) { console.error('[VIP] resetMatch', e); return res.status(500).json({ success: false, message: 'Failed to reset' }); }
};

// Admin can also drive the console (same ops).
exports.adminAssign = exports.assign;
exports.adminAddGuest = exports.addGuest;
exports.adminRemoveGuest = exports.removeGuest;


// ================= VIP REP LOGINS (per-rep, box-scoped) =================
function genRepPassword() {
  // 8 chars, unambiguous alphabet (no 0/O/1/I/L) so reps can read/type it easily.
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function repView(r) {
  return { id: String(r._id), name: r.name, username: r.username, boxes: (r.boxes || []).slice().sort((a, b) => a - b), active: r.active };
}

function repSign(rep) {
  return jwt.sign({ role: 'viprep', id: String(rep._id), tokenVersion: rep.tokenVersion || 0, key: KEY }, process.env.JWT_SECRET, { expiresIn: '45d' });
}

async function repBoardData() {
  const config = await ensureConfig();
  await seedGuests();
  const guests = await VipBoxPass.find({ key: KEY, active: true });
  const boxes = config.boxes.map((b) => {
    const inBox = guests.filter((g) => g.present && g.currentBox === b.number);
    const leadDoc = guests.find((g) => !g.isWalkIn && g.homeBox === b.number);
    const occupants = inBox
      .map((g) => ({ passRef: g.passRef, name: g.guestName, isLead: !g.isWalkIn }))
      .sort((a, c) => (a.isLead === c.isLead ? 0 : a.isLead ? -1 : 1));
    return {
      number: b.number,
      capacity: b.capacity,
      fixed: !!b.fixed,
      leadName: leadDoc ? leadDoc.guestName : null,
      leadPresent: !!(leadDoc && leadDoc.present && leadDoc.currentBox === b.number),
      occupants,
      count: occupants.length,
    };
  });
  const open = boxes.filter((b) => !b.fixed);
  const totals = {
    openCount: open.reduce((s, b) => s + b.count, 0),
    openCapacity: open.reduce((s, b) => s + b.capacity, 0),
    boxesOpen: open.length,
    boxesFull: open.filter((b) => b.count >= b.capacity).length,
  };
  totals.seatsLeft = Math.max(0, totals.openCapacity - totals.openCount);
  return { matchLabel: config.matchLabel, boxes, totals };
}

function repActor(req) {
  return { id: req.vipRep && req.vipRep._id ? String(req.vipRep._id) : null, name: (req.vipRep && req.vipRep.name) || 'Rep' };
}

exports.repLogin = async (req, res) => {
  try {
    const username = String((req.body && req.body.username) || '').trim().toLowerCase();
    const password = String((req.body && req.body.password) || '');
    if (!username || !password) return res.status(400).json({ success: false, message: 'Username and password are required.' });
    const rep = await VipBoxRep.findOne({ key: KEY, username });
    if (!rep || !rep.active) return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    const ok = await bcrypt.compare(password, rep.passwordHash);
    if (!ok) return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    const token = repSign(rep);
    return res.json({ success: true, data: { token, who: rep.name, ...(await repBoardData()) } });
  } catch (e) { console.error('[VIP] repLogin', e); return res.status(500).json({ success: false, message: 'Login failed.' }); }
};

exports.repScan = async (req, res) => {
  try {
    const token = String((req.body && (req.body.token || req.body.qr)) || '').trim();
    const config = await ensureConfig();
    if (!token || token !== config.masterToken) return res.status(403).json({ success: false, message: 'Invalid or missing VIP QR code.' });
    const sessionToken = jwt.sign({ role: 'viprep', scan: true, key: KEY }, process.env.JWT_SECRET, { expiresIn: '1d' });
    return res.json({ success: true, data: { token: sessionToken, who: 'Scanned in', ...(await repBoardData()) } });
  } catch (e) { console.error('[VIP] repScan', e); return res.status(500).json({ success: false, message: 'Could not open board.' }); }
};

exports.repBoard = async (req, res) => {
  try {
    return res.json({ success: true, data: { who: (req.vipRep && req.vipRep.name) || 'Scanned in', ...(await repBoardData()) } });
  } catch (e) { console.error('[VIP] repBoard', e); return res.status(500).json({ success: false, message: 'Failed to load board.' }); }
};

exports.repAddGuest = async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const toBox = Number(b.box);
    if (!name) return res.status(400).json({ success: false, message: 'Guest name is required.' });
    const config = await ensureConfig();
    const box = config.boxes.find((x) => x.number === toBox);
    if (!box) return res.status(400).json({ success: false, message: 'Invalid box.' });
    if (box.fixed) return res.status(403).json({ success: false, message: `Box ${box.number} is permanently reserved and can't be changed.` });
    const guests = await VipBoxPass.find({ key: KEY, active: true });
    if (presentInBox(guests, box.number) + 1 > box.capacity) return res.status(409).json({ success: false, message: `Box ${box.number} is full (${box.capacity}).` });
    await VipBoxPass.create({ key: KEY, passRef: makeRef(toBox), guestName: name, homeBox: toBox, currentBox: toBox, present: true, isWalkIn: true, active: true });
    return res.json({ success: true, message: 'Guest added', data: await repBoardData() });
  } catch (e) { console.error('[VIP] repAddGuest', e); return res.status(500).json({ success: false, message: 'Could not add guest.' }); }
};

exports.repSeatLead = async (req, res) => {
  try {
    const toBox = Number((req.body || {}).box);
    const config = await ensureConfig();
    const box = config.boxes.find((x) => x.number === toBox);
    if (!box) return res.status(400).json({ success: false, message: 'Invalid box.' });
    if (box.fixed) return res.status(403).json({ success: false, message: `Box ${box.number} is permanently reserved and can't be changed.` });
    const lead = await VipBoxPass.findOne({ key: KEY, homeBox: toBox, isWalkIn: { $ne: true } });
    if (!lead) return res.status(404).json({ success: false, message: 'No VIP is set for this box.' });
    const r = await seatGuest({ passRef: lead.passRef, toBox, present: true, actorInfo: repActor(req) });
    if (r.error) return res.status(r.status).json({ success: false, message: r.error });
    return res.json({ success: true, message: 'VIP checked in', data: await repBoardData() });
  } catch (e) { console.error('[VIP] repSeatLead', e); return res.status(500).json({ success: false, message: 'Could not check in VIP.' }); }
};

exports.repMoveGuest = async (req, res) => {
  try {
    const b = req.body || {};
    const passRef = String(b.passRef || '');
    const toBox = Number(b.toBox);
    const config = await ensureConfig();
    const box = config.boxes.find((x) => x.number === toBox);
    if (!box) return res.status(400).json({ success: false, message: 'Invalid box.' });
    if (box.fixed) return res.status(403).json({ success: false, message: `Box ${box.number} is permanently reserved and can't be changed.` });
    const guest = await VipBoxPass.findOne({ key: KEY, passRef });
    if (!guest) return res.status(404).json({ success: false, message: 'Guest not found.' });
    const r = await seatGuest({ passRef, toBox, present: true, actorInfo: repActor(req) });
    if (r.error) return res.status(r.status).json({ success: false, message: r.error });
    return res.json({ success: true, message: 'Moved', data: await repBoardData() });
  } catch (e) { console.error('[VIP] repMoveGuest', e); return res.status(500).json({ success: false, message: 'Could not move guest.' }); }
};

exports.repRemoveGuest = async (req, res) => {
  try {
    const passRef = String((req.body && req.body.passRef) || '');
    const guest = await VipBoxPass.findOne({ key: KEY, passRef });
    if (!guest) return res.status(404).json({ success: false, message: 'Guest not found.' });
    if (guest.isWalkIn) await VipBoxPass.deleteOne({ _id: guest._id });
    else { guest.present = false; guest.currentBox = null; await guest.save(); }
    return res.json({ success: true, message: 'Removed', data: await repBoardData() });
  } catch (e) { console.error('[VIP] repRemoveGuest', e); return res.status(500).json({ success: false, message: 'Could not remove guest.' }); }
};

// --- admin: manage reps ---
exports.listReps = async (req, res) => {
  try {
    const reps = await VipBoxRep.find({ key: KEY }).sort({ createdAt: 1 });
    return res.json({ success: true, data: reps.map(repView) });
  } catch (e) { console.error('[VIP] listReps', e); return res.status(500).json({ success: false, message: 'Failed to load reps.' }); }
};

exports.createRep = async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const username = String(b.username || '').trim().toLowerCase();
    const boxes = Array.isArray(b.boxes) ? [...new Set(b.boxes.map(Number).filter((n) => Number.isFinite(n)))] : [];
    if (!name || !username) return res.status(400).json({ success: false, message: 'Name and username are required.' });
    if (!/^[a-z0-9._-]{3,}$/.test(username)) return res.status(400).json({ success: false, message: 'Username must be 3+ chars: letters, numbers, . _ - only.' });
    const exists = await VipBoxRep.findOne({ username });
    if (exists) return res.status(409).json({ success: false, message: 'That username is already taken.' });
    const custom = (typeof b.password === 'string' && b.password.trim()) ? b.password.trim() : null;
    if (custom && custom.length < 6) return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    const password = custom || genRepPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const rep = await VipBoxRep.create({ key: KEY, name, username, passwordHash, boxes });
    return res.json({ success: true, message: 'Rep created', data: { rep: repView(rep), password } });
  } catch (e) { console.error('[VIP] createRep', e); return res.status(500).json({ success: false, message: 'Failed to create rep.' }); }
};

exports.createRepsBulk = async (req, res) => {
  try {
    const b = req.body || {};
    const password = typeof b.password === 'string' ? b.password.trim() : '';
    const list = Array.isArray(b.reps) ? b.reps : [];
    if (!password || password.length < 6) return res.status(400).json({ success: false, message: 'A shared password (6+ characters) is required.' });
    if (!list.length) return res.status(400).json({ success: false, message: 'No reps provided.' });
    const created = []; const skipped = [];
    for (const item of list) {
      const name = String((item && item.name) || '').trim();
      const username = String((item && item.username) || '').trim().toLowerCase();
      const boxes = Array.isArray(item && item.boxes) ? [...new Set(item.boxes.map(Number).filter((n) => Number.isFinite(n)))] : [];
      if (!name || !username) { skipped.push({ username: username || '(blank)', reason: 'missing name/username' }); continue; }
      if (!/^[a-z0-9._-]{3,}$/.test(username)) { skipped.push({ username, reason: 'invalid username' }); continue; }
      const exists = await VipBoxRep.findOne({ username });
      if (exists) { skipped.push({ username, reason: 'already exists' }); continue; }
      const passwordHash = await bcrypt.hash(password, 10);
      const rep = await VipBoxRep.create({ key: KEY, name, username, passwordHash, boxes });
      created.push(repView(rep));
    }
    return res.json({ success: true, message: `Created ${created.length}, skipped ${skipped.length}`, data: { created, skipped } });
  } catch (e) { console.error('[VIP] createRepsBulk', e); return res.status(500).json({ success: false, message: 'Bulk create failed.' }); }
};

exports.resetRepPassword = async (req, res) => {
  try {
    const rep = await VipBoxRep.findOne({ key: KEY, _id: req.params.id });
    if (!rep) return res.status(404).json({ success: false, message: 'Rep not found.' });
    const password = genRepPassword();
    rep.passwordHash = await bcrypt.hash(password, 10);
    rep.tokenVersion = (rep.tokenVersion || 0) + 1;
    await rep.save();
    return res.json({ success: true, message: 'Password reset', data: { rep: repView(rep), password } });
  } catch (e) { console.error('[VIP] resetRepPassword', e); return res.status(500).json({ success: false, message: 'Failed to reset password.' }); }
};

exports.updateRep = async (req, res) => {
  try {
    const rep = await VipBoxRep.findOne({ key: KEY, _id: req.params.id });
    if (!rep) return res.status(404).json({ success: false, message: 'Rep not found.' });
    const b = req.body || {};
    if (typeof b.name === 'string' && b.name.trim()) rep.name = b.name.trim();
    if (Array.isArray(b.boxes)) rep.boxes = [...new Set(b.boxes.map(Number).filter((n) => Number.isFinite(n)))];
    if (typeof b.active === 'boolean') { rep.active = b.active; if (!b.active) rep.tokenVersion = (rep.tokenVersion || 0) + 1; }
    await rep.save();
    return res.json({ success: true, message: 'Saved', data: repView(rep) });
  } catch (e) { console.error('[VIP] updateRep', e); return res.status(500).json({ success: false, message: 'Failed to update rep.' }); }
};

exports.deleteRep = async (req, res) => {
  try {
    await VipBoxRep.deleteOne({ key: KEY, _id: req.params.id });
    return res.json({ success: true, message: 'Rep removed' });
  } catch (e) { console.error('[VIP] deleteRep', e); return res.status(500).json({ success: false, message: 'Failed to remove rep.' }); }
};

module.exports.ensureConfig = ensureConfig;
