const jwt = require('jsonwebtoken');
const HeliOperator = require('../models/HeliOperator');

module.exports = async function heliOperatorAuth(req, res, next) {
  const authorization = req.headers.authorization || '';
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ success: false, message: 'Operator sign-in is required.' });
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== 'helioperator' || !decoded.id) {
      return res.status(403).json({ success: false, message: 'Operator access required.' });
    }
    const operator = await HeliOperator.findById(decoded.id);
    if (!operator || !operator.active || operator.tokenVersion !== decoded.tokenVersion) {
      return res.status(401).json({ success: false, message: 'Operator session is no longer active.' });
    }
    req.heliOperator = operator;
    return next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Invalid or expired operator session.' });
    }
    console.error('[Heli] operatorAuth', error);
    return res.status(500).json({ success: false, message: 'Unable to authenticate operator session.' });
  }
};
