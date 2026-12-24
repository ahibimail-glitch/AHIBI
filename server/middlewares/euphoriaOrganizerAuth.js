const jwt = require('jsonwebtoken');

module.exports = function euphoriaOrganizerAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ success: false, message: 'Please sign in again.' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== 'euphoria_organizer' || decoded.scope !== 'euphoria_sales') {
      return res.status(403).json({ success: false, message: 'Euphoria organiser access required.' });
    }
    req.euphoriaOrganizer = decoded;
    return next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Your session has expired. Please sign in again.' });
  }
};
