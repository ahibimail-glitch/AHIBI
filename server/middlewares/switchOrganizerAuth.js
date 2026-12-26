const jwt = require('jsonwebtoken');

module.exports = function switchOrganizerAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ success: false, message: 'Please sign in again.' });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: 'ahibi',
      audience: 'switch-organiser',
    });
    if (decoded.role !== 'switch_organiser' || decoded.scope !== 'switch_bookings') {
      return res.status(403).json({ success: false, message: 'Switch organiser access required.' });
    }
    req.switchOrganiser = decoded;
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'Your session has expired. Please sign in again.' });
  }
};
