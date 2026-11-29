const mongoose = require('mongoose');

const catalogSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'hornbill-festival-2026' },
  categories: { type: [String], default: [] },
  categoryShowcase: { type: mongoose.Schema.Types.Mixed, default: {} },
  products: { type: [mongoose.Schema.Types.Mixed], default: [] },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'HornbillFestivalMerchManager', default: null },
}, { timestamps: true });

module.exports = mongoose.models.HornbillFestivalMerchCatalog
  || mongoose.model('HornbillFestivalMerchCatalog', catalogSchema);
