const express = require('express');
const router = express.Router();
const c = require('../controllers/vipBoxController');
const { protect, authorize } = require('../middlewares/auth');
const scannerAuth = require('../middlewares/scannerAuth');
const vipRepAuth = require('../middlewares/vipRepAuth');

// Rep console (scanner-staff login). One master QR opens it.
router.post('/console', scannerAuth, c.openConsole);
router.post('/assign', scannerAuth, c.assign);
router.post('/add-guest', scannerAuth, c.addGuest);
router.post('/remove-guest', scannerAuth, c.removeGuest);
router.get('/board', scannerAuth, c.getBoard);

// Admin
router.get('/admin/config', protect, authorize('admin'), c.getAdminConfig);
router.put('/admin/boxes', protect, authorize('admin'), c.updateBoxes);
router.get('/admin/guests', protect, authorize('admin'), c.getGuests);
router.post('/admin/guest', protect, authorize('admin'), c.createGuest);
router.put('/admin/guest/:passRef', protect, authorize('admin'), c.updateGuest);
router.delete('/admin/guest/:passRef', protect, authorize('admin'), c.deleteGuest);
router.get('/admin/board', protect, authorize('admin'), c.getBoard);
router.post('/admin/reset', protect, authorize('admin'), c.resetMatch);
router.post('/admin/assign', protect, authorize('admin'), c.adminAssign);
router.post('/admin/add-guest', protect, authorize('admin'), c.adminAddGuest);
router.post('/admin/remove-guest', protect, authorize('admin'), c.adminRemoveGuest);


// Rep logins (per-rep, box-scoped VIP console)
router.post('/rep/login', c.repLogin);
router.post('/rep/scan', c.repScan);
router.get('/rep/board', vipRepAuth, c.repBoard);
router.post('/rep/add-guest', vipRepAuth, c.repAddGuest);
router.post('/rep/remove-guest', vipRepAuth, c.repRemoveGuest);
router.post('/rep/seat-lead', vipRepAuth, c.repSeatLead);
router.post('/rep/move-guest', vipRepAuth, c.repMoveGuest);

// Admin: manage VIP reps
router.get('/admin/reps', protect, authorize('admin'), c.listReps);
router.post('/admin/reps', protect, authorize('admin'), c.createRep);
router.post('/admin/reps/bulk', protect, authorize('admin'), c.createRepsBulk);
router.post('/admin/reps/:id/reset-password', protect, authorize('admin'), c.resetRepPassword);
router.put('/admin/reps/:id', protect, authorize('admin'), c.updateRep);
router.delete('/admin/reps/:id', protect, authorize('admin'), c.deleteRep);

module.exports = router;
