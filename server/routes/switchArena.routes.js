const express = require('express');
const router = express.Router();
const controller = require('../controllers/switchArenaController');
const { protect } = require('../middlewares/auth');
const switchOrganizerAuth = require('../middlewares/switchOrganizerAuth');

router.post('/bookings', protect, controller.createBooking);
router.post('/organiser/login', controller.organiserLogin);
router.get('/organiser/bookings', switchOrganizerAuth, controller.organiserBookings);

module.exports = router;
