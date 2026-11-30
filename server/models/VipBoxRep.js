const mongoose = require('mongoose');

// A VIP-box rep: a named login scoped to a set of box numbers. Separate from
// gate ScannerStaff so VIP access can be granted/revoked without touching the
// scanner system, and so each rep only sees/acts on their assigned boxes.
const VipBoxRepSchema = new mongoose.Schema({
  key: { type: String, default: 'nusc-dempo-vip', index: true },
  name: { type: String, required: true, trim: true },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  boxes: { type: [Number], default: [] },
  active: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('VipBoxRep', VipBoxRepSchema);
