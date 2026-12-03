const express = require('express');
const router = express.Router();
const c = require('../controllers/heliBookingController');
const { protect, authorize } = require('../middlewares/auth');
const op = require('../controllers/heliOperatorController');
const heliOperatorAuth = require('../middlewares/heliOperatorAuth');

// Public
router.get('/config', c.getPublicConfig);
router.get('/availability', c.getAvailability);

// Buyer
router.post('/order', protect, c.createOrder);
router.post('/verify', protect, c.verifyPayment);
router.get('/my-bookings', protect, c.getMyBookings);
router.get('/booking/:orderId', protect, c.getBooking);
router.get('/booking/:orderId/ticket.pdf', protect, c.getTicketPdf);

// Admin
router.get('/admin/config', protect, authorize('admin'), c.getAdminConfig);
router.put('/admin/config', protect, authorize('admin'), c.updateAdminConfig);
router.get('/admin/bookings', protect, authorize('admin'), c.adminListBookings);
router.get('/admin/stats', protect, authorize('admin'), c.adminStats);
router.get('/admin/manifest.csv', protect, authorize('admin'), c.adminManifestCsv);

// Operator dashboard (separate login from admin)
router.post('/operator/login', op.operatorLogin);
router.get('/operator/dashboard', heliOperatorAuth, op.operatorDashboard);

// Admin: manage operator logins
router.get('/admin/operators', protect, authorize('admin'), op.adminListOperators);
router.post('/admin/operators', protect, authorize('admin'), op.adminCreateOperator);
router.post('/admin/operators/:id/reset-password', protect, authorize('admin'), op.adminResetOperatorPassword);
router.put('/admin/operators/:id', protect, authorize('admin'), op.adminUpdateOperator);
router.delete('/admin/operators/:id', protect, authorize('admin'), op.adminDeleteOperator);

module.exports = router;
