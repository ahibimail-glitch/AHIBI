const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const controller = require('../controllers/hornbillFestivalMerchController');
const merchController = require('../controllers/merchController');

router.get('/catalog', controller.getCatalog);
router.post('/orders', protect, controller.createOrder);
// Reuse the existing signature, ownership and Razorpay payment verification.
router.post('/orders/verify-payment', protect, merchController.verifyCheckoutPayment);

module.exports = router;
