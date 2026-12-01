const jwt = require('jsonwebtoken');
const VipBoxRep = require('../models/VipBoxRep');

// Authenticates a VIP-box rep session (role 'viprep'). Mirrors scannerAuth.
module.exports = async function vipRepAuth(req, res, next) {
  const authorization = req.headers.authorization || '';
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ success: false, message: 'Rep sign-in is required.' });
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== 'viprep') {
      return res.status(403).json({ success: false, message: 'Rep access required.' });
    }
    if (decoded.scan === true) {
      req.vipRep = { _id: null, name: 'Scanned in', scan: true };
      return next();
    }
    if (!decoded.id) {
      return res.status(403).json({ success: false, message: 'Rep access required.' });
    }
    const rep = await VipBoxRep.findById(decoded.id);
    if (!rep || !rep.active || rep.tokenVersion !== decoded.tokenVersion) {
      return res.status(401).json({ success: false, message: 'Rep session is no longer active.' });
    }
    req.vipRep = rep;
    return next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Invalid or expired rep session.' });
    }
    console.error('[VIP] repAuth', error);
    return res.status(500).json({ success: false, message: 'Unable to authenticate rep session.' });
  }
};
