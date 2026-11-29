const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const controller = require('../controllers/hornbillFestivalMerchController');
const merchController = require('../controllers/merchController');
const merchAdminController = require('../controllers/hornbillFestivalMerchAdminController');
const merchManagerAuth = require('../middlewares/hornbillMerchManagerAuth');
const adminAuth = require('../middlewares/adminAuth');
const upload = require('../middlewares/uploadMiddleware');

router.get('/catalog', controller.getCatalog);
router.get('/track/:orderId', controller.getPublicOrderTracking);
router.post('/manager/login', merchAdminController.loginManager);
router.get('/manager/catalog', merchManagerAuth, merchAdminController.getCatalog);
router.get('/manager/orders', merchManagerAuth, merchAdminController.getManagerOrders);
router.patch('/manager/orders/:orderId/tracking', merchManagerAuth, merchAdminController.updateManagerOrderTracking);
router.put('/manager/catalog', merchManagerAuth, merchAdminController.saveCatalog);
router.post('/manager/upload', merchManagerAuth, upload.single('photo'), merchAdminController.uploadImage);
router.get('/admin/managers', adminAuth, merchAdminController.listManagers);
router.post('/admin/managers', adminAuth, merchAdminController.createManager);
router.patch('/admin/managers/:id', adminAuth, merchAdminController.updateManager);
router.post('/orders', protect, controller.createOrder);
// Reuse the existing signature, ownership and Razorpay payment verification.
router.post('/orders/verify-payment', protect, merchController.verifyCheckoutPayment);

module.exports = router;
