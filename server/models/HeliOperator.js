const mongoose = require('mongoose');

// A Heli Taxi operator login: a scoped account for the helicopter operator to
// view bookings on their own dashboard, separate from the admin panel.
const HeliOperatorSchema = new mongoose.Schema({
  name: { type: String, default: 'Operator', trim: true },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  active: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('HeliOperator', HeliOperatorSchema);
