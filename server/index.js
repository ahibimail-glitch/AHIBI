const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

// Import routes
const authRoutes = require('./routes/auth.routes');
const scannerRoutes = require('./routes/scanner.routes');
const adminRoutes = require('./routes/admin.routes');
const adminAuthRoutes = require('./routes/adminAuth.routes');
const artistRoutes = require('./routes/artist.routes');
const venueRoutes = require('./routes/venue.routes');
const organizerRoutes = require('./routes/organizer.routes');
const eventTeamRoutes = require('./routes/eventTeam.routes');
const eventRoutes = require('./routes/event.routes');
const nuscHomeMatchRoutes = require('./routes/nuscHomeMatch.routes');
const nuscPartnerRoutes = require('./routes/nuscPartner.routes');
const { nuscSeasonPassReservationTiming } = require('./middlewares/nuscSeasonPassTiming');
const dailyEventRoutes = require('./routes/dailyEvent.routes');

const uploadRoutes = require('./routes/upload.routes');
// const ticketRoutes = require('./routes/ticket.routes');
// const userRoutes = require('./routes/user.routes');
// const paymentRoutes = require('./routes/payment.routes');
const notificationRoutes = require('./routes/notification.routes');
const bookingRoutes = require('./routes/booking.routes');
const spaceBookingRoutes = require('./routes/spaceBooking.routes');
const { userRouter: supportRoutes, adminRouter: adminSupportRoutes } = require('./routes/support.routes');
const { userRouter: supportChatRoutes, adminRouter: adminSupportChatRoutes } = require('./routes/supportChat.routes');
const qrRoutes = require('./routes/qr.routes');
const paymentRoutes = require('./routes/payment.routes');
const merchRoutes = require('./routes/merch.routes');
const hornbillFestivalMerchRoutes = require('./routes/hornbillFestivalMerch.routes');
const euphoriaRoutes = require('./routes/euphoria.routes');
const switchArenaRoutes = require('./routes/switchArena.routes');
const heliBookingRoutes = require('./routes/heliBooking.routes');
const vipBoxRoutes = require('./routes/vipBox.routes');
const heroImageRoutes = require('./routes/heroImageRoutes');
const annieMusicalRoutes = require('./routes/annieMusicalRoutes');
const nisRegistrationRoutes = require('./routes/nisRegistration.routes');
const bikerBashRoutes = require('./routes/bikerBash.routes');
const couponRoutes = require('./routes/coupon.routes');
const aikoHallRoutes = require('./routes/aikoHall.routes');
const melitaRoutes = require('./routes/melitaRoutes');
const heliTaxiiRoutes = require('./routes/heliTaxii.routes');
const arenaPartnerRoutes = require('./routes/arenaPartner.routes');
const sportsRoutes = require('./routes/sports.routes');
const sportsAdminRoutes = require('./routes/sportsAdmin.routes');
const venueAdminRoutes = require('./routes/venueAdmin.routes');
const systemConfigRoutes = require('./routes/systemConfig.routes');
const danceLeagueRoutes = require('./routes/danceLeague.routes');
const livestreamRoutes = require('./routes/livestream.routes');
const livestreamPaymentRoutes = require('./routes/livestreamPayment.routes');
const livestreamChatRoutes = require('./routes/livestreamChat.routes');
const donationRoutes = require('./routes/donation.routes');
const adminNotificationRoutes = require('./routes/adminNotification.routes');
const adminTermsRoutes = require('./routes/adminTermsRoutes');
const publicTermsRoutes = require('./routes/publicTermsRoutes');
const futsalTournamentRoutes = require('./routes/futsalTournament.routes');
const hornbillShowcaseRoutes = require('./routes/hornbillShowcase.routes');
const workshopRsvpRoutes = require('./routes/workshopRsvp.routes');
const geBlasterRoutes = require('./routes/geBlaster.routes');
const maintenanceRoutes = require('./routes/maintenance.routes');
const {
  adminAnalyticsRoutes,
  organizerAnalyticsRoutes,
  artistAnalyticsRoutes,
} = require('./routes/analytics.routes');
const { logRouterRoutes } = require('./utils/logRouterRoutes');

const User = require('./models/User');
const Booking = require('./models/Booking');
const Event = require('./models/Event');
const Scan = require('./models/Scan');
const WristbandBatch = require('./models/WristbandBatch');
const WristbandAssignment = require('./models/WristbandAssignment');
const ScannerActivity = require('./models/ScannerActivity');
const PendingPaymentSession = require('./models/PendingPaymentSession');
const PaymentTransaction = require('./models/PaymentTransaction');
const AdminNotification = require('./models/AdminNotification');
const paymentReconciliationService = require('./services/paymentReconciliationService');
const partnerWebhookRetryService = require('./services/partnerWebhookRetryService');
const { createGracefulShutdown } = require('./services/gracefulShutdownService');

let serverReady = false;
let shutdownRequested = false;

// Create Express app
const app = express();
const server = http.createServer(app);
const paymentController = require('./controllers/paymentController');

// Set up CORS with credentials support
const allowedOrigins = [

  'https://ahibi.in',
  'https://www.ahibi.in',
  'http://ahibi.in',
  'http://www.ahibi.in',
  'http://localhost:3000',
  'https://ahibi.vercel.app',
  'https://ahibi-lac.vercel.app/',
  'https://hornbillmusicfestival.com',
  'https://www.hornbillmusicfestival.com'
];

if (process.env.FRONTEND_URL && !allowedOrigins.includes(process.env.FRONTEND_URL)) {
  allowedOrigins.push(process.env.FRONTEND_URL);
}

// Additional allowed origins for partner sites (comma-separated), e.g. the
// Nagaland Tourism domain. Configured via env so no code change per partner.
if (process.env.ADDITIONAL_CORS_ORIGINS) {
  process.env.ADDITIONAL_CORS_ORIGINS
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .forEach((o) => {
      if (!allowedOrigins.includes(o)) allowedOrigins.push(o);
    });
}

const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.indexOf(origin) === -1) {
      const msg = 'The CORS policy for this site does not allow access from the specified Origin.';
      return callback(new Error(msg), false);
    }
    return callback(null, true);
  },
  credentials: true,
  exposedHeaders: ['Server-Timing'],
  optionsSuccessStatus: 200 // Some legacy browsers (IE11, various SmartTVs) choke on 204
};

// Set up Socket.IO
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST']
  }
});

// Set up livestream chat socket
const setupLivestreamChat = require('./socket/livestreamChat');
setupLivestreamChat(io);

// Set up middleware
app.use(cors(corsOptions));

// Handle preflight requests
app.options('*', cors(corsOptions));

// Mount Razorpay webhooks BEFORE json parser to preserve raw body for signature verification
app.post('/api/payments/webhook/razorpay', express.raw({ type: '*/*' }), (req, res, next) => {
  // Store the raw body for the webhook controller
  req.rawBody = req.body;
  next();
}, (req, res) => {
  // Import the controller dynamically to avoid circular dependencies
  const paymentController = require('./controllers/paymentController');
  paymentController.razorpayWebhook(req, res);
});

app.post('/api/merch/payments/webhook/razorpay', express.raw({ type: '*/*' }), (req, res, next) => {
  req.rawBody = req.body;
  next();
}, (req, res) => {
  const merchController = require('./controllers/merchController');
  merchController.razorpayWebhook(req, res);
});

app.post('/api/dance-league/webhook', express.raw({ type: '*/*' }), (req, res, next) => {
  req.rawBody = req.body;
  next();
}, (req, res) => {
  const danceLeagueController = require('./controllers/danceLeagueController');
  danceLeagueController.handleWebhook(req, res);
});

app.post('/api/donations/webhook', express.raw({ type: '*/*' }), (req, res, next) => {
  req.rawBody = req.body;
  next();
}, (req, res) => {
  const donationController = require('./controllers/donationController');
  donationController.handleDonationWebhook(req, res);
});

app.use(
  '/api/nusc-partner/v1',
  nuscSeasonPassReservationTiming,
  express.raw({ type: 'application/json', limit: '64kb' })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// Serve static files from the uploads directory
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Log all incoming requests for debugging
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});

// Define API routes
app.use('/api/auth', authRoutes);
app.use('/api/scanner', scannerRoutes);

// Admin routes - auth first, then analytics (before catch-all admin router), then other admin routes
app.use('/api/admin', adminAuthRoutes);  // This will handle /api/admin/login
app.use('/api/admin/analytics', adminAnalyticsRoutes);
app.use('/api/admin', (req, res, next) => {
  console.log('Admin route accessed:', req.originalUrl);
  next();
}, adminRoutes);
app.use('/api/artist/analytics', artistAnalyticsRoutes);
app.use('/api/artist', artistRoutes);
app.use('/api/venue', venueRoutes);
app.use('/api/organizer/analytics', organizerAnalyticsRoutes);
app.use('/api/organizer', organizerRoutes);
app.use('/api/event-team', eventTeamRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/nusc-home-matches', nuscHomeMatchRoutes);
app.use('/api/nusc-partner/v1', nuscPartnerRoutes);
app.use('/api/daily-events', dailyEventRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/qrs', qrRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/hornbill-merch', merchRoutes);
app.use('/api/hornbill-festival-merch', hornbillFestivalMerchRoutes);
app.use('/api/euphoria', euphoriaRoutes);
app.use('/api/switch-arena', switchArenaRoutes);
app.use('/api/heli-2026', heliBookingRoutes);
app.use('/api/vip-box', vipBoxRoutes);
// app.use('/api/tickets', ticketRoutes);
// app.use('/api/users', userRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/space-booking', spaceBookingRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/admin/support', adminSupportRoutes);
app.use('/api/support', supportChatRoutes);
app.use('/api/admin/support', adminSupportChatRoutes);
app.use('/api/hero-images', heroImageRoutes);
app.use('/api/annie-musical', annieMusicalRoutes);
app.use('/api/nis/registrations', nisRegistrationRoutes);
app.use('/api/admin/bikerbash', bikerBashRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api/aiko', aikoHallRoutes);
app.use('/api/melita', melitaRoutes);
app.use('/api/helitaxii', heliTaxiiRoutes);
app.use('/api/arena-partner', arenaPartnerRoutes);
app.use('/api/sports', sportsRoutes);
app.use('/api/admin/sports', sportsAdminRoutes);
app.use('/api/admin/venues', venueAdminRoutes);
app.use('/api/system', systemConfigRoutes);
app.use('/api/dance-league', danceLeagueRoutes);
app.use('/api/livestream', livestreamRoutes);
app.use('/api/livestream/purchase', livestreamPaymentRoutes);
app.use('/api/livestream/chat', livestreamChatRoutes);
app.use('/api/donations', donationRoutes);
app.use('/api/admin/notifications', adminNotificationRoutes);
app.use('/api/admin/terms', adminTermsRoutes);
app.use('/api/public/terms', publicTermsRoutes);
app.use('/api/futsal', futsalTournamentRoutes);
app.use('/api/hornbill-showcase', hornbillShowcaseRoutes);
app.use('/api/workshop-rsvp', workshopRsvpRoutes);
app.use('/api/ge-blaster', geBlasterRoutes);
app.use('/api/maintenance', maintenanceRoutes);

logRouterRoutes('adminAnalyticsRoutes', adminAnalyticsRoutes, '/api/admin/analytics');

// Root route
app.get('/', (req, res) => {
  res.send('Welcome to Ahibi 3.0 API');
});

// Liveness check remains healthy until the process exits.
app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'Server is running',
    timestamp: new Date().toISOString()
  });
});

// Configure Render's health check to this endpoint so traffic only reaches a
// process with MongoDB connected and payment idempotency indexes initialized.
app.get('/health/ready', (req, res) => {
  const ready = serverReady && !shutdownLifecycle.isDraining() && mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    draining: shutdownLifecycle.isDraining(),
    timestamp: new Date().toISOString(),
  });
});

// Import error handler
const errorHandler = require('./middlewares/errorHandler');

// Error handling middleware - must be after all other middleware and routes
app.use(errorHandler.errorHandler);

// MongoDB Connection
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('MongoDB Connected');

    await User.updateMany(
      { googleId: null },
      { $unset: { googleId: "" } }
    );

    await User.updateMany(
      { googleId: '' },
      { $unset: { googleId: "" } }
    );

    const userIndexes = await User.collection.indexes();
    const googleIdIndex = userIndexes.find((index) => index.name === 'googleId_1');
    const needsGoogleIdIndexMigration = !googleIdIndex || !googleIdIndex.partialFilterExpression;

    if (needsGoogleIdIndexMigration) {
      if (googleIdIndex) {
        await User.collection.dropIndex('googleId_1');
      }

      await User.collection.createIndex(
        { googleId: 1 },
        {
          name: 'googleId_1',
          unique: true,
          partialFilterExpression: {
            googleId: { $exists: true, $type: 'string' }
          }
        }
      );
    }

    // Finish additive payment/idempotency index builds before this instance
    // accepts traffic during a rolling deploy.
    await Promise.all([
      Booking.createIndexes(),
      Event.createIndexes(),
      Scan.createIndexes(),
      WristbandBatch.createIndexes(),
      WristbandAssignment.createIndexes(),
      ScannerActivity.createIndexes(),
      PendingPaymentSession.createIndexes(),
      PaymentTransaction.createIndexes(),
      AdminNotification.createIndexes(),
    ]);
  } catch (err) {
    console.error('MongoDB Connection Error:', err.message);
    process.exit(1);
  }
};

const shutdownLifecycle = createGracefulShutdown({
  server,
  socketServer: io,
  stopBackgroundJobs: () => { paymentReconciliationService.stop(); partnerWebhookRetryService.stop(); },
  disconnectDatabase: () => mongoose.disconnect(),
});

let shutdownPromise;
function handleShutdown(signal) {
  if (shutdownPromise) return shutdownPromise;
  shutdownRequested = true;
  serverReady = false;

  const forceExitTimer = setTimeout(() => {
    console.error(`[Shutdown] ${signal} grace period elapsed; forcing process exit.`);
    process.exit(1);
  }, 25_000);
  forceExitTimer.unref?.();

  shutdownPromise = shutdownLifecycle.shutdown(signal)
    .then(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    })
    .catch((error) => {
      clearTimeout(forceExitTimer);
      console.error('[Shutdown] Graceful shutdown failed:', error.message);
      process.exit(1);
    });
  return shutdownPromise;
}

process.once('SIGTERM', () => handleShutdown('SIGTERM'));
process.once('SIGINT', () => handleShutdown('SIGINT'));

// Initialize server
const PORT = process.env.PORT || 5000;
connectDB().then(async () => {
  if (shutdownRequested) return;
  try {
    await require('./services/seedNoelChristmasWonderland')();
  } catch (error) {
    console.error('[Noel Christmas Wonderland] Event setup failed:', error.message);
  }
  paymentReconciliationService.start();
  partnerWebhookRetryService.start();
  // // Start the booking cleanup service
  // const bookingCleanupService = require('./services/bookingCleanupService');
  // bookingCleanupService.start();
  
  server.listen(PORT, () => {
    serverReady = true;
    console.log(`Server running on port ${PORT}`);
    console.log(`Socket.IO server ready for livestream chat`);
  });
});
