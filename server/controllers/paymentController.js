const Razorpay = require('razorpay');
const crypto = require('crypto');
const Booking = require('../models/Booking');
const PaymentTransaction = require('../models/PaymentTransaction');
const Event = require('../models/Event');
const PendingPaymentSession = require('../models/PendingPaymentSession');
const NuscHomeMatchOrder = require('../models/NuscHomeMatchOrder');
const NuscHomeMatchInventory = require('../models/NuscHomeMatchInventory');
const nuscHomeMatchController = require('./nuscHomeMatchController');
const eventPaymentSettlement = require('../services/eventPaymentSettlementService');
const paymentFulfillmentAlertService = require('../services/paymentFulfillmentAlertService');
const whatsappService = require('../services/whatsappService');
const EuphoriaBooking = require('../models/EuphoriaBooking');
const euphoriaController = require('./euphoriaController');
const HeliBooking = require('../models/HeliBooking');
const heliBookingController = require('./heliBookingController');

// Per-event purchase limits
const LIMITED_EVENT_ID = '6a17f0cfcea3b566702e86a9';
const MAX_TICKETS_PER_USER_FOR_LIMITED_EVENT = 10;

async function getUserTicketCountForEvent({ eventId, userId }) {
  const rows = await Booking.find({
    event: eventId,
    user: userId,
    status: { $in: ['pending', 'confirmed', 'checked-in'] },
  }).select('quantity');

  return rows.reduce((sum, b) => sum + (Number(b.quantity) || 0), 0);
}

function verifyPaymentSignature(orderId, paymentId, signature) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

function sendHornbillTicketReadyMessage(bookingDetails, bookings) {
  const eventSnapshot = bookingDetails?.event || {};
  const eventTitle = String(eventSnapshot.title || '').toLowerCase();
  const selectedDate = bookingDetails?.selectedDate || bookings?.[0]?.selectedDate;
  const phone = bookingDetails?.user?.phone;
  const bookingId = bookings?.[0]?._id;
  const eventId = eventSnapshot._id || bookingDetails?.event;
  if (!phone || !bookingId || !eventId || !eventTitle.includes('hornbill') || !selectedDate) return;

  const displayEventDate = new Date(selectedDate).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  whatsappService.sendTicketReadyTemplate({
    phone,
    eventName: eventSnapshot.title,
    eventDate: displayEventDate,
    venue: eventSnapshot.location?.address || eventSnapshot.location?.city || 'The Naga Heritage Village, Kohima',
    bookingId,
    eventId,
  }).then((result) => {
    if (result?.success === false) {
      console.error('[Hornbill booking] WhatsApp ticket message failed:', result.message || result.error);
      return;
    }
    console.log('[Hornbill booking] WhatsApp ticket message sent');
  }).catch((error) => {
    console.error('[Hornbill booking] WhatsApp ticket message failed:', error?.message || error);
  });
}

// Debug environment variables

// Initialize Razorpay with error handling
let razorpay;
try {
  razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
  console.log('Razorpay initialized successfully');
} catch (error) {
  console.error('Failed to initialize Razorpay:', error.message);
}

exports.createOrder = async (req, res) => {
  try {
    const { currency, receipt, bookingDetails, coupon } = req.body;
    // NUSC home match orders must use the inventory-aware checkout flow.
    const requestedEventId = bookingDetails?.event?._id || bookingDetails?.event;
    if (requestedEventId) {
      const requestedEvent = await Event.findById(requestedEventId).select('slug title startDate');
      if (requestedEvent?.slug?.startsWith('nusc-home-match-')) {
        return res.status(409).json({ message: 'Use the NUSC home match checkout for these tickets.' });
      }
      // NUSC matches sold as standalone events still respect the NUSC ticket-sales pause.
      if (requestedEvent && (/nusc/i.test(String(requestedEvent.slug || '')) || /nusc/i.test(String(requestedEvent.title || '')))) {
        try {
          const nuscInv = await NuscHomeMatchInventory.findOne({ key: 'nusc-il-2026-27' }).select('ticketSalesPaused pausedCategories pausedMatchDates pausedMatchCategories').lean();
          const matchDate = requestedEvent.startDate ? new Date(requestedEvent.startDate).toISOString().slice(0, 10) : '';
          const matchPaused = matchDate && Array.isArray(nuscInv?.pausedMatchDates) && nuscInv.pausedMatchDates.includes(matchDate);
          const pausedCategories = new Set([...(nuscInv?.pausedCategories || []), ...((matchDate && Array.isArray(nuscInv?.pausedMatchCategories?.[matchDate])) ? nuscInv.pausedMatchCategories[matchDate] : [])]);
          const requestedCategory = (bookingDetails?.tickets || []).map((ticket) => String(ticket.ticketType || ticket.name || '')).find((category) => pausedCategories.has(category));
          if (nuscInv && (nuscInv.ticketSalesPaused || matchPaused)) {
            return res.status(409).json({ success: false, message: matchPaused && !nuscInv.ticketSalesPaused ? 'Ticket sales for this match are paused right now. Please check back shortly.' : 'Ticket sales are paused right now. Please check back shortly.', code: matchPaused && !nuscInv.ticketSalesPaused ? 'MATCH_SALES_PAUSED' : 'SALES_PAUSED' });
          }
          if (requestedCategory) {
            return res.status(409).json({ success: false, message: `${requestedCategory} sales for this match are paused right now. Please check back shortly.`, code: 'CATEGORY_PAUSED' });
          }
        } catch (e) { /* fail open — never block sales on a read error */ }
      }
    }

    // Enforce per-user ticket cap for specific event before taking payment
    try {
      const eventId = requestedEventId;
      const userId = req.user?._id;
      const requestedTickets = Array.isArray(bookingDetails?.tickets)
        ? bookingDetails.tickets.reduce((sum, t) => sum + (Number(t.quantity) || 0), 0)
        : 0;

      if (eventId && userId && String(eventId) === LIMITED_EVENT_ID && requestedTickets > 0) {
        const existingCount = await getUserTicketCountForEvent({ eventId, userId });
        if (existingCount + requestedTickets > MAX_TICKETS_PER_USER_FOR_LIMITED_EVENT) {
          return res.status(400).json({
            message: `You can buy at most ${MAX_TICKETS_PER_USER_FOR_LIMITED_EVENT} tickets for this event in total.`,
            limit: MAX_TICKETS_PER_USER_FOR_LIMITED_EVENT,
            alreadyBooked: existingCount,
            requested: requestedTickets,
            remaining: Math.max(0, MAX_TICKETS_PER_USER_FOR_LIMITED_EVENT - existingCount),
          });
        }
      }
    } catch (e) {
      // If limit check fails unexpectedly, do not block order creation here
    }

    // Enforce booking cutoff (bookingEndTime overrides endDate)
    try {
      const eventId = requestedEventId;
      if (eventId) {
        const eventDoc = await Event.findById(eventId).select('endDate bookingEndTime');
        if (eventDoc) {
          const now = new Date();
          const cutoff = eventDoc.bookingEndTime ? new Date(eventDoc.bookingEndTime) : (eventDoc.endDate ? new Date(eventDoc.endDate) : null);
          if (cutoff && !isNaN(cutoff.getTime()) && now > cutoff) {
            return res.status(400).json({ message: 'Bookings are closed for this event.' });
          }
        }
      }
    } catch (e) {
      // If event lookup fails, do not block order creation here
    }

    if (String(currency || 'INR').toUpperCase() !== 'INR') {
      return res.status(400).json({ message: 'Only INR checkout is supported.' });
    }

    const { order } = await eventPaymentSettlement.createPaymentOrder({
      razorpay,
      bookingDetails,
      coupon,
      authenticatedUser: req.user,
      receipt,
    });
    return res.status(200).json(order);
  } catch (error) {
    console.error('Error creating Razorpay order:', error);
    const statusCode = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600
      ? error.statusCode
      : 500;
    return res.status(statusCode).json({
      success: false,
      code: error?.code || 'PAYMENT_ORDER_CREATION_FAILED',
      message: error?.message || 'Unable to start payment. Please try again.',
    });
  }
};

exports.verifyPayment = async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
  try {
    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ success: false, message: 'Missing required payment parameters.' });
    }
    if (!verifyPaymentSignature(orderId, paymentId, signature)) {
      return res.status(400).json({ success: false, message: 'Transaction not legitimate.' });
    }

    let savedCheckout = await eventPaymentSettlement.findSession(orderId);
    if (!savedCheckout) {
      let payment;
      try {
        payment = await razorpay.payments.fetch(paymentId);
      } catch (providerError) {
        return res.status(503).json({
          success: false,
          pending: true,
          code: 'PAYMENT_LOOKUP_FAILED',
          message: 'Payment is being checked. Please do not pay again.',
        });
      }
      if (payment?.status !== 'captured' || payment?.captured !== true || payment?.order_id !== orderId) {
        return res.status(409).json({ success: false, message: 'Razorpay has not confirmed this payment as captured.' });
      }
      try {
        savedCheckout = await eventPaymentSettlement.recoverCheckoutFromProviderOrder({ razorpay, orderId });
      } catch (recoveryError) {
        if (recoveryError.terminal) {
          await eventPaymentSettlement.recordPaymentNeedsReview({
            orderId,
            paymentId,
            payment,
            signature,
            message: recoveryError.message,
          });
        }
        return res.status(recoveryError.statusCode || 503).json({
          success: false,
          pending: true,
          code: recoveryError.code || 'CHECKOUT_RECOVERY_PENDING',
          message: 'Payment was captured. Ticket issuance is being reconciled automatically; please do not pay again.',
        });
      }
    }

    if (savedCheckout.user?.toString() !== req.user?._id?.toString()) {
      return res.status(403).json({ success: false, message: 'This checkout belongs to a different account.' });
    }

    let settled;
    try {
      settled = await eventPaymentSettlement.settleCapturedPayment({
        razorpay,
        orderId,
        paymentId,
        signature,
      });
    } catch (settlementError) {
      return res.status(settlementError.statusCode || 503).json({
        success: false,
        pending: true,
        code: settlementError.code || 'SETTLEMENT_PENDING',
        message: settlementError.terminal
          ? 'Payment was received, but ticket issuance needs reconciliation. Please do not pay again.'
          : 'Payment is being checked and ticket issuance will retry. Please do not pay again.',
      });
    }

    if (!settled.alreadyCompleted) {
      sendHornbillTicketReadyMessage(savedCheckout.bookingDetails, settled.bookings);
    }

    return res.status(201).json({
      success: true,
      message: 'Bookings created successfully.',
      booking: settled.bookings[0],
      allBookings: settled.bookings,
      bookingIds: settled.bookings.map((booking) => booking._id),
      totalTickets: settled.bookings.length,
      ticketTypes: savedCheckout.bookingDetails.tickets.map((ticket) => ({
        type: ticket.ticketType,
        quantity: ticket.quantity,
        price: ticket.price,
      })),
      alreadyProcessed: settled.alreadyCompleted,
    });
  } catch (error) {
    console.error('[Payment verification] Request failed:', error?.code || error?.message || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Payment verification could not be completed yet. Please do not pay again.' });
  }
};

exports.getPaymentStatus = async (req, res) => {
  try {
    let checkout = await eventPaymentSettlement.findSession(req.params.orderId);
    if (!checkout) return res.status(404).json({ success: false, message: 'Checkout was not found.' });
    if (checkout.user?.toString() !== req.user?._id?.toString()) {
      return res.status(403).json({ success: false, message: 'This checkout belongs to a different account.' });
    }

    if (checkout.status === 'completed' && checkout.paymentId) {
      let bookings = await Booking.find({
        paymentId: checkout.paymentId,
        user: req.user._id,
        paymentTicketKey: { $exists: true },
        status: { $in: ['confirmed', 'checked-in'] },
        paymentStatus: 'completed',
        qrCode: { $type: 'string', $ne: '' },
      }).sort({ ticketIndex: 1 }).select('_id status paymentStatus');
      const expectedCount = (checkout.bookingDetails?.tickets || []).reduce((sum, ticket) => sum + Number(ticket.quantity || 0), 0);
      const complete = bookings.length === expectedCount && bookings.every((booking) => (
        ['confirmed', 'checked-in'].includes(booking.status) &&
        booking.paymentStatus === 'completed'
      ));
      if (!complete && expectedCount > 0) {
        try {
          await eventPaymentSettlement.settleCapturedPayment({
            razorpay,
            orderId: checkout.orderId,
            paymentId: checkout.paymentId,
          });
          checkout = await PendingPaymentSession.findById(checkout._id);
          bookings = await Booking.find({
            paymentId: checkout.paymentId,
            user: req.user._id,
            paymentTicketKey: { $exists: true },
            status: { $in: ['confirmed', 'checked-in'] },
            paymentStatus: 'completed',
            qrCode: { $type: 'string', $ne: '' },
          }).sort({ ticketIndex: 1 }).select('_id status paymentStatus');
        } catch (settlementError) {
          // The scheduled reconciler will continue retrying this captured checkout.
        }
      }
      const issued = bookings.filter((booking) => ['confirmed', 'checked-in'].includes(booking.status) && booking.paymentStatus === 'completed');
      if (issued.length === expectedCount && expectedCount > 0) {
        return res.json({
          success: true,
          pending: false,
          status: 'completed',
          bookingIds: issued.map((booking) => booking._id),
          booking: { _id: issued[0]._id },
        });
      }
    }

    return res.json({
      success: false,
      pending: true,
      status: checkout.status,
      message: 'Payment is being checked and tickets will appear automatically. Please do not pay again.',
    });
  } catch (error) {
    console.error('[Payment status] Lookup failed:', error?.code || error?.message || 'Unknown error');
    return res.status(500).json({ success: false, pending: true, message: 'Payment status is temporarily unavailable. Please do not pay again.' });
  }
};

exports.getMyPendingTicketPayments = async (req, res) => {
  try {
    const userId = req.user?._id;
    if (!userId) return res.status(401).json({ success: false, message: 'Authentication is required to view pending ticket payments.' });

    const [sessions, nuscOrders, transactions] = await Promise.all([
      PendingPaymentSession.find({
        user: userId,
        paymentId: { $type: 'string', $ne: '' },
        status: { $in: ['settling', 'paid_no_booking'] },
      }).sort({ updatedAt: -1 }).limit(50).populate('event', 'title').populate('dailyEvent', 'title').lean(),
      NuscHomeMatchOrder.find({
        user: userId,
        paymentId: { $type: 'string', $ne: '' },
        status: { $in: ['created', 'settling', 'paid_no_booking'] },
      }).sort({ updatedAt: -1 }).limit(50).populate('event', 'title').lean(),
      PaymentTransaction.find({
        user: userId,
        orderId: { $type: 'string', $ne: '' },
        paymentId: { $type: 'string', $ne: '' },
        status: 'paid_no_booking',
      }).sort({ updatedAt: -1 }).limit(50).populate('event', 'title').lean(),
    ]);

    const itemsByOrder = new Map();
    const toItem = (item, type) => ({
      orderId: item.orderId,
      status: item.status,
      type,
      eventName: item.event?.title || item.dailyEvent?.title || item.bookingDetails?.event?.title ||
        item.bookingDetails?.dailyEvent?.title || (type === 'NUSC' ? 'NUSC Home Match Tickets' : 'Event tickets'),
      updatedAt: item.updatedAt || item.createdAt,
    });

    for (const item of sessions) itemsByOrder.set(item.orderId, toItem(item, 'Event'));
    for (const item of transactions) {
      if (!itemsByOrder.has(item.orderId)) itemsByOrder.set(item.orderId, toItem(item, 'Event'));
    }
    for (const item of nuscOrders) itemsByOrder.set(item.orderId, toItem(item, 'NUSC'));

    const items = [...itemsByOrder.values()]
      .sort((left, right) => new Date(right.updatedAt || 0) - new Date(left.updatedAt || 0))
      .slice(0, 50);
    return res.json({ success: true, data: { items } });
  } catch (error) {
    console.error('[Payment status] Pending ticket lookup failed:', error?.code || error?.message || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Pending ticket status is temporarily unavailable.' });
  }
};

exports.razorpayWebhook = async (req, res) => {
  let signatureVerified = false;
  let eventType;
  let orderId;
  let paymentId;
  const webhookEventId = req.headers['x-razorpay-event-id'];

  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers['x-razorpay-signature'];
    const body = req.rawBody || req.body;
    if (!secret) {
      console.error('[Razorpay Webhook] Missing webhook secret.');
      return res.status(500).send('Server webhook not configured');
    }
    if (!Buffer.isBuffer(body) || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) {
      return res.status(400).send('Invalid webhook request');
    }

    const expected = crypto.createHmac('sha256', secret).update(body).digest();
    const received = Buffer.from(signature, 'hex');
    if (received.length !== expected.length || !crypto.timingSafeEqual(expected, received)) {
      console.error('[Razorpay Webhook] Invalid signature.');
      return res.status(400).send('Invalid signature');
    }
    signatureVerified = true;

    let event;
    try {
      event = JSON.parse(body.toString('utf8'));
    } catch (error) {
      throw Object.assign(new Error('Signed webhook payload is not valid JSON.'), { code: 'WEBHOOK_INVALID_JSON' });
    }
    eventType = event.event;
    const payment = event.payload?.payment?.entity;
    const order = event.payload?.order?.entity;
    orderId = payment?.order_id || order?.id;
    paymentId = payment?.id;

    if (eventType === 'payment.failed') {
      if (!paymentId || !orderId) return res.json({ status: 'failed_payment_without_order_ignored' });
      const pending = await eventPaymentSettlement.findSession(orderId, payment?.notes?.orderIntentId);
      if (!pending) return res.json({ status: 'failed_payment_session_not_found' });
      await PendingPaymentSession.updateOne(
        { _id: pending._id, 'paymentFailures.paymentId': { $ne: paymentId } },
        { $push: { paymentFailures: {
          $each: [{
            paymentId,
            code: payment?.error_code || payment?.error_reason || null,
            description: payment?.error_description || payment?.error_reason || 'Payment attempt failed.',
            method: payment?.method || null,
            amount: Number.isFinite(Number(payment?.amount)) ? Number(payment.amount) / 100 : null,
            occurredAt: payment?.created_at ? new Date(Number(payment.created_at) * 1000) : new Date(),
          }],
          $slice: -20,
        } } },
      );
      return res.json({ status: 'failed_payment_recorded' });
    }

    if (eventType !== 'payment.captured' && eventType !== 'order.paid') {
      return res.json({ status: 'ok' });
    }
    if (!paymentId || !orderId) {
      if (eventType === 'order.paid') return res.json({ status: 'awaiting_payment_capture_webhook' });
      throw new Error('Captured payment webhook is missing its order or payment ID.');
    }

    // Euphoria Festival 2026 — settle in its own isolated flow, bypassing event/NUSC machinery.
    {
      const euphoriaBooking = await EuphoriaBooking.findOne({ orderId }).select('_id');
      if (euphoriaBooking) {
        try {
          const euPayment = await razorpay.payments.fetch(paymentId);
          if (euPayment && euPayment.status === 'captured' && euPayment.captured === true && euPayment.order_id === orderId) {
            await euphoriaController.settleFromWebhook(orderId, euPayment);
          }
          return res.json({ status: 'ok', product: 'euphoria-2026' });
        } catch (euErr) {
          if (euErr.code === 'CAMPING_SOLD_OUT') return res.json({ status: 'ok', product: 'euphoria-2026', note: 'camping_sold_out_refunded' });
          console.error('[Razorpay Webhook] Euphoria settlement failed:', euErr && euErr.message);
          return res.status(500).send('Webhook processing failed');
        }
      }
    }

    // Hornbill Heli Taxi 2026 — isolated settlement path.
    {
      const heliBooking = await HeliBooking.findOne({ orderId }).select('_id');
      if (heliBooking) {
        try {
          const hPayment = await razorpay.payments.fetch(paymentId);
          if (hPayment && hPayment.status === 'captured' && hPayment.captured === true && hPayment.order_id === orderId) {
            await heliBookingController.settleFromWebhook(orderId, hPayment);
          }
          return res.json({ status: 'ok', product: 'heli-2026' });
        } catch (hErr) {
          if (hErr.code === 'NO_SEATS') return res.json({ status: 'ok', product: 'heli-2026', note: 'no_seats_refunded' });
          console.error('[Razorpay Webhook] Heli settlement failed:', hErr && hErr.message);
          return res.status(500).send('Webhook processing failed');
        }
      }
    }

    const captureConfirmedByWebhook = payment?.status === 'captured' &&
      payment?.captured === true &&
      payment?.id === paymentId &&
      payment?.order_id === orderId;
    if (captureConfirmedByWebhook) {
      // The signed webhook contains the capture snapshot; persist it before a
      // provider lookup can fail and leave the captured payment invisible.
      const pending = await eventPaymentSettlement.findSession(orderId, payment?.notes?.orderIntentId);
      await eventPaymentSettlement.recordCapturedPaymentPending({
        orderId,
        paymentId,
        payment,
        pending,
        confirmedByWebhook: true,
      });

      const nuscOrder = await NuscHomeMatchOrder.findOne({ orderId });
      if (nuscOrder) {
        const persisted = await NuscHomeMatchOrder.updateOne({
          _id: nuscOrder._id,
          status: { $nin: ['refund_pending', 'refunded'] },
          $or: [{ paymentId: null }, { paymentId: { $exists: false } }, { paymentId }],
        }, {
          $set: {
            paymentId,
            capturedAt: nuscOrder.capturedAt || new Date(),
            nextReconciliationAt: new Date(),
            needsAdminIntervention: false,
            reconciliationAttemptCount: 0,
            lastReconciliationErrorCode: null,
            lastReconciliationError: null,
          },
        });
        if (persisted.matchedCount !== 1) {
          const current = await NuscHomeMatchOrder.findById(nuscOrder._id).select('paymentId');
          if (current?.paymentId && current.paymentId !== paymentId) {
            await paymentFulfillmentAlertService.alertAdditionalCapture({ orderId, paymentId });
            return res.json({ status: 'additional_capture_review_required' });
          }
        }
      }
    }

    const providerPayment = await razorpay.payments.fetch(paymentId);
    if (providerPayment?.status !== 'captured' || providerPayment?.captured !== true ||
        providerPayment?.id !== paymentId || providerPayment?.order_id !== orderId) {
      throw new Error('Razorpay has not confirmed the payment capture for this order.');
    }

    const nuscOrder = await NuscHomeMatchOrder.findOne({ orderId });
    if (nuscOrder) {
      try {
        await nuscHomeMatchController.settleCapturedPayment(orderId, providerPayment);
      } catch (settlementError) {
        if (settlementError.code !== 'PAID_NO_BOOKING') throw settlementError;
        await paymentFulfillmentAlertService.alertCapturedPaymentNeedsTickets({
          orderId,
          paymentId,
          error: settlementError.message,
          errorCode: settlementError.code,
          needsAdminIntervention: false,
        });
      }
      return res.json({ status: 'ok' });
    }

    let pending = await eventPaymentSettlement.findSession(orderId, payment?.notes?.orderIntentId);
    if (!pending) {
      try {
        pending = await eventPaymentSettlement.recoverCheckoutFromProviderOrder({ razorpay, orderId });
      } catch (recoveryError) {
        if (recoveryError.terminal) {
          await eventPaymentSettlement.recordPaymentNeedsReview({
            orderId,
            paymentId,
            payment: providerPayment,
            signature,
            message: recoveryError.message,
          });
          return res.json({ status: 'manual_reconciliation_required' });
        }
        throw recoveryError;
      }
    }

    await eventPaymentSettlement.recordCapturedPaymentPending({
      orderId,
      paymentId,
      payment: providerPayment,
      pending,
      signature,
    });
    try {
      const settled = await eventPaymentSettlement.settleCapturedPayment({
        razorpay,
        orderId,
        paymentId,
        orderIntentId: payment?.notes?.orderIntentId,
        signature,
      });
      if (!settled.alreadyCompleted) {
        sendHornbillTicketReadyMessage(pending.bookingDetails, settled.bookings);
      }
      return res.json({ status: 'ok', settled: true, alreadyCompleted: settled.alreadyCompleted });
    } catch (settlementError) {
      if (settlementError.terminal) {
        return res.json({ status: 'manual_reconciliation_required' });
      }
      throw settlementError;
    }
  } catch (error) {
    console.error('[Razorpay Webhook] Processing failed:', error?.code || error?.message || 'Unknown error');
    if (signatureVerified) {
      try {
        await paymentFulfillmentAlertService.alertWebhookProcessingFailure({
          orderId,
          paymentId,
          webhookEventId,
          eventType,
          error,
        });
      } catch (alertError) {
        console.error('[Razorpay Webhook] Could not create administrator alert:', alertError.message);
      }
    }
    return res.status(500).send('Webhook processing failed');
  }
};
