const jwt = require('jsonwebtoken');
const Manager = require('../models/HornbillFestivalMerchManager');

module.exports = async function hornbillMerchManagerAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Please sign in to the merch dashboard.' });
    }
    const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    if (decoded.role !== 'hornbill_merch_manager' || !decoded.id) {
      return res.status(403).json({ success: false, message: 'Merch manager access is required.' });
    }
    const manager = await Manager.findById(decoded.id).select('-passwordHash');
    if (!manager || !manager.active || Number(manager.tokenVersion || 0) !== Number(decoded.tokenVersion || 0)) {
      return res.status(401).json({ success: false, message: 'This merch dashboard account is inactive. Contact the Ahibi administrator.' });
    }
    req.merchManager = manager;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Your merch dashboard session expired. Please sign in again.' });
    }
    next(error);
  }
};
