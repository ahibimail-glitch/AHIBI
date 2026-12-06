const express = require('express');
const { protect } = require('../middlewares/auth');
const controller = require('../controllers/nuscHomeMatchController');

const router = express.Router();

router.get('/sales-status', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, controller.getSalesPaused);
router.post('/checkout/create-order', protect, controller.createOrder);
router.post('/checkout/multi/create-order', protect, controller.createMultiMatchOrder);
router.post('/checkout/season/create-order', protect, controller.createSeasonPassOrder);
router.post('/checkout/verify-payment', protect, controller.verifyPayment);
router.post('/test-fixtures/seed', protect, controller.seedTestFixtures);

module.exports = router;
