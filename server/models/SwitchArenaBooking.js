const mongoose = require('mongoose');

const SwitchArenaBookingSchema = new mongoose.Schema({
  bookingRef: { type: String, required: true, unique: true, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  customerName: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 18 },
  tableId: { type: String, required: true, trim: true },
  capacity: { type: Number, required: true, enum: [2, 4, 6, 8, 10] },
  zone: { type: String, required: true, enum: ['main', 'gallery', 'vip'] },
  packagePrice: { type: Number, required: true },
  extraGuests: { type: Number, min: 0, max: 10, default: 0 },
  extraGuestRate: { type: Number, default: 1500 },
  estimatedTotal: { type: Number, required: true },
  drink: { type: String, required: true },
  food: { type: String, required: true, enum: ['chilli-chicken', 'pork-bhujia', 'salt-corn', 'dragon-paneer'] },
  preferredSeats: { type: [Number], default: [] },
  status: { type: String, enum: ['pending_confirmation', 'confirmed', 'cancelled'], default: 'pending_confirmation', index: true },
}, { timestamps: true });

SwitchArenaBookingSchema.index({ status: 1, createdAt: -1 });
module.exports = mongoose.model('SwitchArenaBooking', SwitchArenaBookingSchema);
