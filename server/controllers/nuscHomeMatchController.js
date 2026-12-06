const crypto = require('crypto');
const mongoose = require('mongoose');
const Razorpay = require('razorpay');
const Booking = require('../models/Booking');
const Event = require('../models/Event');
const NuscHomeMatchOrder = require('../models/NuscHomeMatchOrder');
const PaymentTransaction = require('../models/PaymentTransaction');
const User = require('../models/User');
const inventory = require('../services/nuscHomeMatchInventoryService');
const NuscHomeMatchInventory = require('../models/NuscHomeMatchInventory');
const NUSC_INVENTORY_KEY = 'nusc-il-2026-27';
const paymentFulfillmentAlertService = require('../services/paymentFulfillmentAlertService');
const SEASON_PASS_OPTIONS = inventory.SEASON_PASS_OPTIONS;

let razorpayClient;
function getRazorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error('Razorpay is not configured');
  }
  if (!razorpayClient) {
    razorpayClient = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayClient;
}

function expectedTicketRecordCount(order) {
  const details = order.bookingDetails || {};
  if (order.orderType === 'seasonPass') {
    const fixtures = Array.isArray(details.fixtures) ? details.fixtures : [];
    return fixtures.reduce((total, fixture) => {
      const quantity = Number(fixture?.quantity ?? details.quantity);
      return total + (Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0);
    }, 0);
  }

  const fixtures = Array.isArray(details.fixtures) && details.fixtures.length
    ? details.fixtures
    : [{ tickets: details.tickets }];
  return fixtures.reduce((total, fixture) => (
    total + (Array.isArray(fixture?.tickets) ? fixture.tickets : []).reduce((fixtureTotal, ticket) => {
      const quantity = Number(ticket?.quantity);
      return fixtureTotal + (Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0);
    }, 0)
  ), 0);
}

function isCapturedPaymentForOrder(payment, order) {
  return payment?.status === 'captured' && payment.captured === true &&
    String(payment.order_id) === String(order.orderId) &&
    Number(payment.amount) === Number(order.amountMinor) &&
    payment.currency === order.currency;
}

async function findCapturedPaymentForOrder(razorpay, order) {
  let lookupFailed = false;
  if (order.paymentId) {
    try {
      const payment = await razorpay.payments.fetch(order.paymentId);
      if (isCapturedPaymentForOrder(payment, order)) return { payment, lookupFailed };
    } catch {
      lookupFailed = true;
    }
  }

  try {
    const paymentCollection = await razorpay.orders.fetchPayments(order.orderId);
    const payments = paymentCollection?.items || [];
    const payment = payments.find((item) => isCapturedPaymentForOrder(item, order));
    return { payment: payment || null, lookupFailed, hasProviderPayments: payments.length > 0 };
  } catch {
    return { payment: null, lookupFailed: true, hasProviderPayments: false };
  }
}

function canRecoverPaidOrder(order, now = new Date(), paymentId = order.paymentId) {
  if (order.refundStatus && order.refundStatus !== 'not_requested') return false;
  return order.status === 'paid_no_booking' ||
    (order.status === 'created' && Boolean(paymentId)) ||
    (order.status === 'settling' && order.settlementLeaseUntil && new Date(order.settlementLeaseUntil) <= now);
}

function canRepairDashboardAccess(order, bookings, expectedTicketCount, payment) {
  if (order.status !== 'completed' || (order.refundStatus && order.refundStatus !== 'not_requested')) return false;
  if (!Number.isSafeInteger(expectedTicketCount) || expectedTicketCount < 1) return false;
  if (Number(payment?.amount_refunded || 0) > 0 || bookings.length !== expectedTicketCount) return false;

  const indexes = new Set();
  for (const booking of bookings) {
    const index = Number(booking.nuscTicketIndex);
    if (!Number.isSafeInteger(index) || index < 1 || index > expectedTicketCount || indexes.has(index)) return false;
    if (booking.status !== 'confirmed' || booking.entryVerified || !['completed', 'paid', 'pending'].includes(booking.paymentStatus)) return false;
    indexes.add(index);
  }
  return indexes.size === expectedTicketCount;
}

function getTicketUnits(ticketType, quantity) {
  if (ticketType === inventory.SUITE_FULL_BOX) return quantity * 10;
  if (ticketType === inventory.SUITE_SINGLE_MATCH || ticketType === inventory.SUITE_SEASON) return quantity * 8;
  return quantity;
}

async function getExistingBuyerTicketUnits(eventId, userId) {
  const bookings = await Booking.find({
    event: eventId,
    user: userId,
    status: { $in: ['pending', 'confirmed', 'checked-in'] },
    paymentStatus: { $in: ['pending', 'completed'] },
  }).select('ticketType quantity');

  return bookings.reduce((sum, booking) => (
    sum + getTicketUnits(booking.ticketType, Number(booking.quantity) || 0)
  ), 0);
}

function normalizeTicketSelection(selection, event) {
  if (!Array.isArray(selection) || selection.length === 0) {
    throw new inventory.InventoryConflict('Choose at least one ticket.', 'INVALID_TICKETS');
  }

  return selection.map((item) => {
    const ticketType = String(item.ticketType || '').trim();
    const quantity = Number(item.quantity);
    const zone = item.zone == null ? '' : String(item.zone).trim();
    if (!ticketType || !Number.isInteger(quantity) || quantity < 1) {
      throw new inventory.InventoryConflict('Ticket selection is invalid.', 'INVALID_TICKETS');
    }
    if (ticketType === inventory.GENERAL_TICKET_TYPE && !inventory.GENERAL_SEATING_AREAS.some((area) => area.name === zone)) {
      throw new inventory.InventoryConflict('Choose a General seating zone before checkout.', 'GENERAL_ZONE_REQUIRED');
    }
    if (ticketType !== inventory.GENERAL_TICKET_TYPE && zone) {
      throw new inventory.InventoryConflict('A seating zone can only be selected for General Pass tickets.', 'INVALID_GENERAL_ZONE');
    }
    if (ticketType === inventory.SUITE_SEASON) {
      throw new inventory.InventoryConflict('United Suite season bookings are call-to-book.', 'CALL_TO_BOOK');
    }
    const eventTicket = (event.ticketTypes || []).find((ticket) => ticket.name === ticketType);
    if (!eventTicket && ticketType !== inventory.SUITE_SINGLE_MATCH) {
      throw new inventory.InventoryConflict(`Ticket type ${ticketType} is not configured for this match.`, 'TICKET_NOT_CONFIGURED');
    }

    const configuredPrice = inventory.getMatchTicketPrice(ticketType);
    const price = Number(configuredPrice?.price);
    if (!Number.isFinite(price) || price < 0) {
      throw new inventory.InventoryConflict(`Ticket price for ${ticketType} is unavailable.`, 'TICKET_NOT_CONFIGURED');
    }
    if (item.price != null && (!Number.isFinite(Number(item.price)) ||
        Math.round((Number(item.price) + Number.EPSILON) * 100) !== Math.round((price + Number.EPSILON) * 100))) {
      throw new inventory.InventoryConflict(
        'Ticket prices changed while checkout was open. Refresh checkout and review the updated total before paying.',
        'TICKET_PRICE_CHANGED',
      );
    }

    const basePrice = Number(configuredPrice.basePrice ?? price);
    return { ticketType, quantity, price, basePrice, ...(zone && { zone }) };
  });
}

function calculateMatchOrderAmountMinor(fixtures) {
  const amountMinor = fixtures.reduce((sum, fixture) => sum + (fixture.ticketLines || fixture.tickets || []).reduce((lineSum, line) => (
    lineSum + Math.round(Number(line.price) * 100) * Number(line.quantity)
  ), 0), 0);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new inventory.InventoryConflict('Ticket total is invalid.', 'INVALID_TICKET_TOTAL');
  }
  if (amountMinor >= 10000000) {
    throw new inventory.InventoryConflict('Orders must total less than ₹1,00,000. Split your selection into separate checkouts.', 'ORDER_AMOUNT_LIMIT');
  }
  return amountMinor;
}

function getSafeEventSnapshot(event) {
  return {
    _id: event._id,
    slug: event.slug,
    title: event.title,
    description: event.description,
    banner: event.banner,
    startDate: event.startDate,
    endDate: event.endDate,
    location: event.location,
    ticketTypes: event.ticketTypes,
    termsAndConditions: event.termsAndConditions,
  };
}

function getCheckoutRequestId(req) {
  const requestId = String(req.body?.checkoutRequestId || '').trim();
  if (!/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) {
    throw new inventory.InventoryConflict('Refresh checkout and try again.', 'CHECKOUT_REQUEST_ID_REQUIRED');
  }
  return requestId;
}

function hashCheckoutRequest(checkout) {
  return crypto.createHash('sha256').update(JSON.stringify(checkout)).digest('hex');
}

function getCheckoutReceipt(userId, requestId) {
  const digest = crypto.createHash('sha256').update(`${userId}:${requestId}`).digest('hex');
  return `nusc_${digest.slice(0, 32)}`;
}

async function findExistingCheckoutOrder({ userId, requestId, requestHash, amountMinor, compatibleRequestHashes = [] }) {
  await NuscHomeMatchOrder.init();
  const existing = await NuscHomeMatchOrder.findOne({ user: userId, checkoutRequestId: requestId });
  if (!existing) return null;
  if (existing.checkoutRequestHash !== requestHash && !compatibleRequestHashes.includes(existing.checkoutRequestHash)) {
    throw new inventory.InventoryConflict('This checkout request was already used for a different ticket selection. Refresh checkout and try again.', 'CHECKOUT_REQUEST_CONFLICT');
  }
  if (existing.status === 'completed') return { alreadyCompleted: true, existing };
  if (existing.status !== 'created' || existing.paymentId) {
    throw new inventory.InventoryConflict('Payment is already being confirmed. Check My Tickets before trying again.', 'SETTLEMENT_IN_PROGRESS');
  }

  const providerOrder = await getRazorpay().orders.fetch(existing.orderId);
  if (providerOrder.status === 'paid') {
    throw new inventory.InventoryConflict('This payment has already been captured. Check My Tickets before trying again.', 'PAYMENT_ALREADY_CAPTURED');
  }
  if (Number(providerOrder.amount) !== Number(amountMinor) || providerOrder.currency !== existing.currency) {
    throw new inventory.InventoryConflict('The existing checkout order does not match this ticket total. Contact AHIBI support before retrying.', 'CHECKOUT_ORDER_MISMATCH');
  }
  return { existing, providerOrder };
}

async function createOrRecoverProviderOrder(client, orderParams, requestHash) {
  try {
    return await client.orders.create(orderParams);
  } catch (createError) {
    try {
      const listed = await client.orders.all({ receipt: orderParams.receipt, count: 1 });
      const existing = (listed?.items || []).find((order) => order.receipt === orderParams.receipt);
      if (existing) {
        const notes = existing.notes || {};
        if (Number(existing.amount) !== Number(orderParams.amount) || existing.currency !== orderParams.currency ||
            notes.checkoutRequestHash !== requestHash) {
          throw new inventory.InventoryConflict('A payment order already exists for this checkout reference with different details.', 'CHECKOUT_RECEIPT_CONFLICT');
        }
        return existing;
      }
    } catch (lookupError) {
      if (lookupError instanceof inventory.InventoryConflict) throw lookupError;
    }
    throw createError;
  }
}

async function createOrder(req, res) {
  let createdOrderId = null;
  let inventoryHoldId = null;
  let checkoutRequestId = null;
  let checkoutRequestHash = null;
  let legacyCheckoutRequestHash = null;
  let compatibleCheckoutRequestHashes = [];
  try {
    const bookingDetails = req.body?.bookingDetails;
    const eventId = bookingDetails?.event?._id;
    if (!eventId || !req.user?._id) {
      return res.status(400).json({ message: 'Match and signed-in user are required.' });
    }

    const user = await User.findById(req.user._id).select('name email phone');
    const event = await Event.findById(eventId).select('+ticketTypes');
    if (!user) return res.status(401).json({ message: 'Please sign in with a user account to buy tickets.' });
    if (!event || !event.slug?.startsWith('nusc-home-match-')) {
      return res.status(404).json({ message: 'NUSC match event was not found.' });
    }
    if (event.status !== 'approved' || event.isPublic === false) {
      return res.status(409).json({ message: 'Tickets are not available for this match yet.' });
    }
    if (!inventory.TICKET_SALES_ENABLED) {
      return res.status(409).json({ success: false, message: 'Tickets for NUSC home matches are not on sale yet.', code: 'SALES_NOT_OPEN' });
    }
    if ((await getSalesPauseState()).paused) {
      return res.status(409).json({ success: false, message: 'Ticket sales are paused right now. Please check back shortly.', code: 'SALES_PAUSED' });
    }

    const matchDate = inventory.matchDateFromSlug(event.slug);
    if (await isSalesPaused(matchDate)) {
      return res.status(409).json({ success: false, message: 'Ticket sales for this match are paused right now. Please check back shortly.', code: 'MATCH_SALES_PAUSED' });
    }
    const cutoff = event.bookingEndTime || event.endDate;
    if (cutoff && new Date() > new Date(cutoff)) {
      return res.status(400).json({ message: 'Bookings are closed for this match.' });
    }

    const tickets = normalizeTicketSelection(bookingDetails.tickets, event);
    const pausedCategoriesSingle = await getPausedCategories(matchDate);
    if (pausedCategoriesSingle.length) {
      const blockedType = tickets.map((t) => t.ticketType).find((tt) => pausedCategoriesSingle.includes(tt));
      if (blockedType) return res.status(409).json({ success: false, message: `${blockedType} sales are paused right now. Please check back shortly.`, code: 'CATEGORY_PAUSED' });
    }
    const amountMinor = calculateMatchOrderAmountMinor([{ ticketLines: tickets }]);
    const totalAmount = amountMinor / 100;

    checkoutRequestId = getCheckoutRequestId(req);
    const sortedTickets = [...tickets].sort((left, right) => (
      left.ticketType.localeCompare(right.ticketType) || String(left.zone || '').localeCompare(String(right.zone || ''))
    ));
    const checkoutDetails = {
      orderType: 'match',
      userId: String(user._id),
      eventId: String(event._id),
      tickets: sortedTickets,
    };
    checkoutRequestHash = hashCheckoutRequest({ ...checkoutDetails, matchDate });
    // Orders created before basePrice was added to the server's ticket snapshot
    // used the same buyer selection but a different request hash.
    const ticketsWithoutBasePrice = sortedTickets.map(({ ticketType, quantity, price, zone }) => ({
      ticketType, quantity, price, ...(zone && { zone }),
    }));
    legacyCheckoutRequestHash = hashCheckoutRequest({
      ...checkoutDetails,
      matchDate,
      tickets: ticketsWithoutBasePrice,
    });
    compatibleCheckoutRequestHashes = [legacyCheckoutRequestHash];
    const previousScheduleDate = inventory.getLegacyMatchDate(matchDate);
    if (previousScheduleDate !== matchDate) {
      compatibleCheckoutRequestHashes.push(
        hashCheckoutRequest({ ...checkoutDetails, matchDate: previousScheduleDate }),
        hashCheckoutRequest({ ...checkoutDetails, matchDate: previousScheduleDate, tickets: ticketsWithoutBasePrice }),
      );
    }
    const existingCheckout = await findExistingCheckoutOrder({
      userId: user._id,
      requestId: checkoutRequestId,
      requestHash: checkoutRequestHash,
      amountMinor,
      compatibleRequestHashes: compatibleCheckoutRequestHashes,
    });
    if (existingCheckout?.alreadyCompleted) {
      return res.status(200).json({ success: true, alreadyCompleted: true });
    }

    const existingUserTicketCount = await getExistingBuyerTicketUnits(event._id, user._id);
    const zoneSoldCounts = (await inventory.getGeneralZoneSalesByEventIds([event._id]))[String(event._id)] || {};
    if (existingCheckout) {
      await inventory.reserveMatchOrder({
        orderId: existingCheckout.existing.inventoryHoldId || existingCheckout.existing.orderId,
        userId: user._id,
        matchDate,
        ticketLines: tickets,
        eventTicketTypes: event.ticketTypes,
        zoneSoldCounts,
        existingUserTicketCount,
      });
      return res.status(200).json(existingCheckout.providerOrder);
    }

    inventoryHoldId = `nusc-hold-${String(user._id)}-${checkoutRequestId}`;
    await inventory.reserveMatchOrder({
      orderId: inventoryHoldId,
      userId: user._id,
      matchDate,
      ticketLines: tickets,
      eventTicketTypes: event.ticketTypes,
      zoneSoldCounts,
      existingUserTicketCount,
    });

    const client = getRazorpay();
    const orderParams = {
      amount: amountMinor,
      currency: 'INR',
      receipt: getCheckoutReceipt(user._id, checkoutRequestId),
      notes: {
        nuscHomeMatch: 'true',
        eventId: String(event._id),
        userId: String(user._id),
        matchDate,
        checkoutRequestHash,
      },
    };
    const providerOrder = await createOrRecoverProviderOrder(client, orderParams, checkoutRequestHash);
    createdOrderId = providerOrder.id;

    const canonicalBookingDetails = {
      event: getSafeEventSnapshot(event),
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
      },
      tickets,
    };

    await NuscHomeMatchOrder.create({
      orderId: providerOrder.id,
      inventoryHoldId,
      matchDates: [matchDate],
      event: event._id,
      user: user._id,
      bookingDetails: canonicalBookingDetails,
      amount: totalAmount,
      amountMinor,
      currency: 'INR',
      checkoutRequestId,
      checkoutRequestHash,
      status: 'created',
    });

    return res.status(200).json(providerOrder);
  } catch (error) {
    if (error?.code === 11000 && checkoutRequestId && req.user?._id) {
      try {
        const existing = await NuscHomeMatchOrder.findOne({ user: req.user._id, checkoutRequestId });
        if (existing && [checkoutRequestHash, ...compatibleCheckoutRequestHashes].includes(existing.checkoutRequestHash) && existing.status === 'created' && !existing.paymentId) {
          if (inventoryHoldId && inventoryHoldId !== (existing.inventoryHoldId || existing.orderId)) {
            try { await inventory.releaseMatchOrder(inventoryHoldId); } catch (releaseError) {
              console.error('[NUSC checkout] Failed to release a duplicate request hold:', releaseError.message);
            }
          }
          if (createdOrderId && createdOrderId !== existing.orderId) {
            try { await inventory.releaseMatchOrder(createdOrderId); } catch (releaseError) {
              console.error('[NUSC checkout] Failed to release a duplicate request hold:', releaseError.message);
            }
          }
          const providerOrder = await getRazorpay().orders.fetch(existing.orderId);
          return res.status(200).json(providerOrder);
        }
        if (existing && [checkoutRequestHash, ...compatibleCheckoutRequestHashes].includes(existing.checkoutRequestHash) && existing.status === 'completed') {
          return res.status(200).json({ success: true, alreadyCompleted: true });
        }
      } catch (recoveryError) {
        console.error('[NUSC checkout] Failed to recover an idempotent checkout request:', recoveryError.message);
      }
    }
    if (inventoryHoldId) {
      try { await inventory.releaseMatchOrder(inventoryHoldId); } catch (releaseError) {
        console.error('[NUSC checkout] Failed to release an unused inventory hold:', releaseError.message);
      }
    }
    if (createdOrderId) {
      try { await inventory.releaseMatchOrder(createdOrderId); } catch (releaseError) {
        console.error('[NUSC checkout] Failed to release an unused ticket hold:', releaseError.message);
      }
    }
    if (error instanceof inventory.InventoryConflict) {
      return res.status(409).json({ message: error.message, code: error.code });
    }
    const providerError = error?.error;
    const providerStatusCode = Number(error?.statusCode);
    if (providerStatusCode === 401) {
      console.error('[NUSC checkout] Razorpay rejected test credentials:', {
        statusCode: providerStatusCode,
        code: providerError?.code || null,
        description: providerError?.description || null,
      });
      return res.status(502).json({
        message: 'Razorpay rejected the configured test credentials. Check the local test key and secret.',
        code: 'PAYMENT_PROVIDER_AUTH',
      });
    }
    console.error('[NUSC checkout] Order creation failed:', error?.message || providerError?.description || 'Unknown error');
    return res.status(500).json({ message: 'Unable to start checkout. Please try again.' });
  }
}

async function createMultiMatchOrder(req, res) {
  let createdOrderId = null;
  let inventoryHoldId = null;
  let checkoutRequestId = null;
  let checkoutRequestHash = null;
  let compatibleCheckoutRequestHashes = [];
  try {
    if (!req.user?._id) return res.status(401).json({ success: false, message: 'Please sign in to buy match tickets.' });
    if (!inventory.TICKET_SALES_ENABLED) {
      return res.status(409).json({ success: false, message: 'Tickets for NUSC home matches are not on sale yet.', code: 'SALES_NOT_OPEN' });
    }
    if ((await getSalesPauseState()).paused) {
      return res.status(409).json({ success: false, message: 'Ticket sales are paused right now. Please check back shortly.', code: 'SALES_PAUSED' });
    }
    const selectionInputs = req.body?.matches;
    if (!Array.isArray(selectionInputs) || selectionInputs.length < 2 || selectionInputs.length > inventory.FIXTURE_DATES.length) {
      return res.status(400).json({ success: false, message: 'Select at least two match dates.' });
    }
    const selections = selectionInputs.map((item) => ({
      ...item,
      matchDate: inventory.normalizeMatchDate(item.matchDate),
    }));
    const normalizedDates = selections.map((item) => String(item.matchDate || ''));
    if (new Set(normalizedDates).size !== normalizedDates.length || normalizedDates.some((date) => !inventory.FIXTURE_DATES.includes(date))) {
      return res.status(400).json({ success: false, message: 'The selected match dates are invalid.' });
    }

    const user = await User.findById(req.user._id).select('name email phone');
    if (!user) return res.status(401).json({ success: false, message: 'Please sign in with a user account to buy tickets.' });
    const fixtures = [];
    for (const selection of selections) {
      const event = await Event.findById(selection.eventId).select('+ticketTypes');
      if (!event || !event.slug?.startsWith('nusc-home-match-') || inventory.matchDateFromSlug(event.slug) !== selection.matchDate) {
        throw new inventory.InventoryConflict('One of the selected NUSC match listings could not be found.', 'MATCH_NOT_FOUND');
      }
      if (event.status !== 'approved' || event.isPublic === false) {
        throw new inventory.InventoryConflict(`Tickets for ${selection.matchDate} are not available.`, 'MATCH_UNAVAILABLE');
      }
      const cutoff = event.bookingEndTime || event.endDate;
      if (cutoff && new Date() > new Date(cutoff)) {
        throw new inventory.InventoryConflict(`Bookings for ${selection.matchDate} are closed.`, 'BOOKING_CLOSED');
      }
      const ticketLines = normalizeTicketSelection([{
        ticketType: selection.ticketType,
        quantity: selection.quantity,
        zone: selection.zone,
      }], event);
      fixtures.push({
        matchDate: selection.matchDate,
        eventId: event._id,
        event: getSafeEventSnapshot(event),
        ticketLines,
        existingUserTicketCount: await getExistingBuyerTicketUnits(event._id, user._id),
      });
    }
    fixtures.sort((left, right) => left.matchDate.localeCompare(right.matchDate));
    for (const fixture of fixtures) {
      if (await isSalesPaused(fixture.matchDate)) {
        throw new inventory.InventoryConflict(`Ticket sales for ${fixture.matchDate} are paused right now.`, 'MATCH_SALES_PAUSED');
      }
      const pausedCategoriesForMatch = await getPausedCategories(fixture.matchDate);
      const blockedType = fixture.ticketLines.map((line) => line.ticketType).find((ticketType) => pausedCategoriesForMatch.includes(ticketType));
      if (blockedType) throw new inventory.InventoryConflict(`${blockedType} sales for ${fixture.matchDate} are paused right now.`, 'CATEGORY_PAUSED');
    }
    const includesFullBox = fixtures.some((fixture) => fixture.ticketLines.some((line) => line.ticketType === inventory.SUITE_FULL_BOX));
    if (includesFullBox && fixtures.length !== 1) {
      throw new inventory.InventoryConflict('United Suite — Full Box orders must cover one match date. Place a separate order for each date.', 'FULL_BOX_SINGLE_DATE');
    }
    const amountMinor = calculateMatchOrderAmountMinor(fixtures);
    const totalAmount = amountMinor / 100;
    checkoutRequestId = getCheckoutRequestId(req);
    const checkoutRequestDetails = {
      orderType: 'multiMatch',
      userId: String(user._id),
      fixtures: fixtures.map((fixture) => ({
        matchDate: fixture.matchDate,
        eventId: String(fixture.eventId),
        tickets: fixture.ticketLines.map(({ ticketType, quantity, zone, price }) => ({ ticketType, quantity, zone: zone || '', price })),
      })),
    };
    checkoutRequestHash = hashCheckoutRequest(checkoutRequestDetails);
    const previousScheduleFixtures = fixtures.map((fixture) => ({
      matchDate: inventory.getLegacyMatchDate(fixture.matchDate),
      eventId: String(fixture.eventId),
      tickets: fixture.ticketLines.map(({ ticketType, quantity, zone, price }) => ({ ticketType, quantity, zone: zone || '', price })),
    })).sort((first, second) => first.matchDate.localeCompare(second.matchDate));
    const previousScheduleCheckoutRequestHash = hashCheckoutRequest({
      ...checkoutRequestDetails,
      fixtures: previousScheduleFixtures,
    });
    if (previousScheduleCheckoutRequestHash !== checkoutRequestHash) {
      compatibleCheckoutRequestHashes = [previousScheduleCheckoutRequestHash];
    }
    const existingCheckout = await findExistingCheckoutOrder({
      userId: user._id,
      requestId: checkoutRequestId,
      requestHash: checkoutRequestHash,
      amountMinor,
      compatibleRequestHashes: compatibleCheckoutRequestHashes,
    });
    if (existingCheckout?.alreadyCompleted) return res.status(200).json({ success: true, alreadyCompleted: true });

    const zoneSalesByEvent = await inventory.getGeneralZoneSalesByEventIds(fixtures.map((fixture) => fixture.eventId));
    const holdMatches = fixtures.map((fixture) => ({
      matchDate: fixture.matchDate,
      ticketLines: fixture.ticketLines,
      eventTicketTypes: fixture.event.ticketTypes,
      zoneSoldCounts: zoneSalesByEvent[String(fixture.eventId)] || {},
      existingUserTicketCount: fixture.existingUserTicketCount,
    }));
    if (existingCheckout) {
      await inventory.reserveMultiMatchOrder({ orderId: existingCheckout.existing.inventoryHoldId || existingCheckout.existing.orderId, userId: user._id, matches: holdMatches });
      return res.status(200).json(existingCheckout.providerOrder);
    }

    inventoryHoldId = `nusc-hold-${String(user._id)}-${checkoutRequestId}`;
    await inventory.reserveMultiMatchOrder({ orderId: inventoryHoldId, userId: user._id, matches: holdMatches });

    const providerOrder = await createOrRecoverProviderOrder(getRazorpay(), {
      amount: amountMinor,
      currency: 'INR',
      receipt: getCheckoutReceipt(user._id, checkoutRequestId),
      notes: { nuscHomeMatch: 'true', orderType: 'multiMatch', userId: String(user._id), checkoutRequestHash },
    }, checkoutRequestHash);
    createdOrderId = providerOrder.id;
    await NuscHomeMatchOrder.create({
      orderId: providerOrder.id,
      inventoryHoldId,
      matchDates: fixtures.map((fixture) => fixture.matchDate),
      orderType: 'multiMatch',
      event: fixtures[0].eventId,
      user: user._id,
      bookingDetails: {
        user: { id: user._id, name: user.name, email: user.email, phone: user.phone },
        fixtures: fixtures.map(({ matchDate, eventId, event, ticketLines }) => ({ matchDate, eventId, event, tickets: ticketLines })),
        tickets: fixtures.flatMap(({ matchDate, event, ticketLines }) => ticketLines.map((ticket) => ({ ...ticket, matchDate, eventTitle: event.title }))),
        priceSummary: fixtures.reduce((summary, fixture) => {
          for (const line of fixture.ticketLines) {
            const baseMinor = Math.round(line.basePrice * 100) * line.quantity;
            summary.baseAmountMinor += baseMinor;
            summary.sportsFundMinor += Math.round(line.basePrice * line.quantity * 0.1 * 100);
            summary.convenienceFeeMinor += Math.round(line.basePrice * line.quantity * 0.1 * 100);
          }
          return summary;
        }, { baseAmountMinor: 0, sportsFundMinor: 0, convenienceFeeMinor: 0, totalAmountMinor: amountMinor }),
      },
      amount: totalAmount,
      amountMinor,
      currency: 'INR',
      checkoutRequestId,
      checkoutRequestHash,
      status: 'created',
    });
    return res.status(200).json(providerOrder);
  } catch (error) {
    if (error?.code === 11000 && checkoutRequestId && req.user?._id) {
      try {
        const existing = await NuscHomeMatchOrder.findOne({ user: req.user._id, checkoutRequestId });
        if (existing && [checkoutRequestHash, ...compatibleCheckoutRequestHashes].includes(existing.checkoutRequestHash) && existing.status === 'created' && !existing.paymentId) {
          if (inventoryHoldId && inventoryHoldId !== (existing.inventoryHoldId || existing.orderId)) await inventory.releaseMultiMatchOrder(inventoryHoldId);
          if (createdOrderId && createdOrderId !== existing.orderId) await inventory.releaseMultiMatchOrder(createdOrderId);
          return res.status(200).json(await getRazorpay().orders.fetch(existing.orderId));
        }
        if (existing && [checkoutRequestHash, ...compatibleCheckoutRequestHashes].includes(existing.checkoutRequestHash) && existing.status === 'completed') {
          return res.status(200).json({ success: true, alreadyCompleted: true });
        }
      } catch (recoveryError) {
        console.error('[NUSC multi-match checkout] Idempotent request recovery failed:', recoveryError.message);
      }
    }
    if (inventoryHoldId) {
      try { await inventory.releaseMultiMatchOrder(inventoryHoldId); } catch (releaseError) {
        console.error('[NUSC multi-match checkout] Failed to release inventory holds:', releaseError.message);
      }
    }
    if (createdOrderId) {
      try { await inventory.releaseMultiMatchOrder(createdOrderId); } catch (releaseError) {
        console.error('[NUSC multi-match checkout] Failed to release ticket holds:', releaseError.message);
      }
    }
    if (error instanceof inventory.InventoryConflict) {
      return res.status(409).json({ success: false, message: error.message, code: error.code });
    }
    const providerError = error?.error;
    if (Number(error?.statusCode) === 401) {
      console.error('[NUSC multi-match checkout] Razorpay rejected configured credentials:', providerError?.description || error.message);
      return res.status(502).json({ success: false, message: 'Razorpay rejected the configured credentials.', code: 'PAYMENT_PROVIDER_AUTH' });
    }
    console.error('[NUSC multi-match checkout] Order creation failed:', error?.message || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Unable to start checkout. Please try again.' });
  }
}

async function createSeasonPassOrder(req, res) {
  let createdOrderId = null;
  let checkoutRequestId = null;
  let checkoutRequestHash = null;
  let compatibleCheckoutRequestHashes = [];
  try {
    if (!req.user?._id) return res.status(401).json({ message: 'Please sign in to buy a season pass.' });
    if (!inventory.TICKET_SALES_ENABLED) {
      return res.status(409).json({ success: false, message: 'Season passes are not on sale yet.', code: 'SALES_NOT_OPEN' });
    }
    if (await isSalesPaused()) {
      return res.status(409).json({ success: false, message: 'Season pass sales are paused right now. Please check back shortly.', code: 'SALES_PAUSED' });
    }

    const passId = String(req.body?.passId || '');
    const pass = SEASON_PASS_OPTIONS[passId];
    const quantity = Number(req.body?.quantity);
    const zone = req.body?.zone == null ? '' : String(req.body.zone).trim();
    if (!pass || !Number.isInteger(quantity) || quantity < 1 || quantity > inventory.BUYER_TICKET_LIMIT) {
      return res.status(400).json({ success: false, message: 'Choose a valid season pass and quantity.' });
    }
    const pausedCategoriesSeason = await getPausedCategories();
    if (pass && (pausedCategoriesSeason.includes(pass.name) || pausedCategoriesSeason.includes(pass.ticketType))) {
      return res.status(409).json({ success: false, message: `${pass.name} sales are paused right now. Please check back shortly.`, code: 'CATEGORY_PAUSED' });
    }
    if (passId === 'general-season' && !inventory.GENERAL_SEATING_AREAS.some((area) => area.name === zone)) {
      return res.status(400).json({ success: false, message: 'Choose a General seating zone before checkout.', code: 'GENERAL_ZONE_REQUIRED' });
    }
    if (passId !== 'general-season' && zone) {
      return res.status(400).json({ success: false, message: 'A seating zone can only be selected for General Season Pass tickets.', code: 'INVALID_GENERAL_ZONE' });
    }

    const user = await User.findById(req.user._id).select('name email phone');
    if (!user) return res.status(401).json({ message: 'Please sign in with a user account to buy tickets.' });

    const slugs = inventory.FIXTURE_MATCHES.map((match) => `nusc-home-match-${match.date.replace(/-/g, '')}`);
    const events = await Event.find({ slug: { $in: slugs } }).select('+ticketTypes');
    const eventsBySlug = new Map(events.map((event) => [event.slug, event]));
    const fixtures = inventory.FIXTURE_MATCHES.map((match) => {
      const slug = `nusc-home-match-${match.date.replace(/-/g, '')}`;
      return { ...match, matchDate: match.date, event: eventsBySlug.get(slug) };
    });
    for (const fixture of fixtures) {
      if (await isSalesPaused(fixture.matchDate)) {
        return res.status(409).json({ success: false, message: `Season passes include ${fixture.matchDate}, where ticket sales are paused.`, code: 'MATCH_SALES_PAUSED' });
      }
      const pausedForMatch = await getPausedCategories(fixture.matchDate);
      if (pass && pausedForMatch.includes(pass.ticketType)) {
        return res.status(409).json({ success: false, message: `${pass.name} includes ${fixture.matchDate}, where ${pass.ticketType} sales are paused.`, code: 'CATEGORY_PAUSED' });
      }
    }
    if (fixtures.some(({ event }) => !event || event.status !== 'approved' || event.isPublic === false)) {
      return res.status(409).json({ success: false, message: 'All 10 home match listings must be available before season passes can be sold.' });
    }
    if (new Date(fixtures[0].event.startDate) <= new Date()) {
      return res.status(409).json({ success: false, message: 'Season pass sales have closed because the first home match has started.' });
    }
    for (const fixture of fixtures) {
      if (!fixture.event.ticketTypes.some((ticket) => ticket.name === pass.ticketType)) {
        return res.status(409).json({ success: false, message: `${pass.ticketType} is not configured for every home match.` });
      }
    }

    const existingUserTicketCountByDate = Object.fromEntries(await Promise.all(fixtures.map(async (fixture) => [
      fixture.matchDate,
      await getExistingBuyerTicketUnits(fixture.event._id, user._id),
    ])));
    const amount = pass.amount * quantity;
    const amountMinor = Math.round(amount * 100);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return res.status(400).json({ success: false, message: 'Season pass total is invalid.' });
    }

    checkoutRequestId = getCheckoutRequestId(req);
    checkoutRequestHash = hashCheckoutRequest({
      orderType: 'seasonPass',
      userId: String(user._id),
      passId,
      ticketType: pass.ticketType,
      quantity,
      ...(zone && { zone }),
      matchDates: inventory.FIXTURE_DATES,
      amountMinor,
    });
    const previousScheduleCheckoutRequestHash = hashCheckoutRequest({
      orderType: 'seasonPass',
      userId: String(user._id),
      passId,
      ticketType: pass.ticketType,
      quantity,
      ...(zone && { zone }),
      matchDates: inventory.FIXTURE_DATES.map(inventory.getLegacyMatchDate),
      amountMinor,
    });
    if (previousScheduleCheckoutRequestHash !== checkoutRequestHash) {
      compatibleCheckoutRequestHashes = [previousScheduleCheckoutRequestHash];
    }
    const existingCheckout = await findExistingCheckoutOrder({
      userId: user._id,
      requestId: checkoutRequestId,
      requestHash: checkoutRequestHash,
      amountMinor,
      compatibleRequestHashes: compatibleCheckoutRequestHashes,
    });
    if (existingCheckout?.alreadyCompleted) {
      return res.status(200).json({ success: true, alreadyCompleted: true });
    }
    const venueOnlyMatchDate = inventory.FIXTURE_DATES.find(inventory.isVenueOnlyMatchDate);
    if (!existingCheckout && venueOnlyMatchDate) {
      return res.status(409).json({
        success: false,
        message: inventory.getVenueOnlyMatchSalesMessage(venueOnlyMatchDate),
        code: 'MATCH_ONLINE_SALES_CLOSED',
      });
    }

    const zoneSalesByEvent = await inventory.getGeneralZoneSalesByEventIds(fixtures.map(({ event }) => event._id));
    const seasonMatches = fixtures.map(({ matchDate, event }) => ({
      matchDate,
      ticketTypes: event.ticketTypes,
      zoneSoldCounts: zoneSalesByEvent[String(event._id)] || {},
    }));

    if (existingCheckout) {
      await inventory.reserveSeasonPassOrder({
        orderId: existingCheckout.existing.orderId,
        userId: user._id,
        ticketType: pass.ticketType,
        quantity,
        zone,
        matches: seasonMatches,
        existingUserTicketCountByDate,
      });
      return res.status(200).json(existingCheckout.providerOrder);
    }

    const orderParams = {
      amount: amountMinor,
      currency: 'INR',
      receipt: getCheckoutReceipt(user._id, checkoutRequestId),
      notes: {
        nuscHomeMatch: 'true',
        orderType: 'seasonPass',
        passId,
        userId: String(user._id),
        checkoutRequestHash,
      },
    };
    const providerOrder = await createOrRecoverProviderOrder(getRazorpay(), orderParams, checkoutRequestHash);
    createdOrderId = providerOrder.id;

    await inventory.reserveSeasonPassOrder({
      orderId: providerOrder.id,
      userId: user._id,
      ticketType: pass.ticketType,
      quantity,
      zone,
      matches: seasonMatches,
      existingUserTicketCountByDate,
    });

    const canonicalBookingDetails = {
      passId,
      ticketType: pass.ticketType,
      quantity,
      ...(zone && { zone }),
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
      },
      fixtures: fixtures.map(({ matchDate, event }, index) => ({
        matchDate,
        eventId: event._id,
        event: getSafeEventSnapshot(event),
        ticketType: pass.ticketType,
        quantity,
        price: pass.amount / inventory.FIXTURE_DATES.length,
        matchIndex: index + 1,
      })),
    };

    await NuscHomeMatchOrder.create({
      orderId: providerOrder.id,
      orderType: 'seasonPass',
      event: fixtures[0].event._id,
      user: user._id,
      bookingDetails: canonicalBookingDetails,
      amount,
      amountMinor,
      currency: 'INR',
      checkoutRequestId,
      checkoutRequestHash,
      status: 'created',
    });

    return res.status(200).json(providerOrder);
  } catch (error) {
    if (error?.code === 11000 && checkoutRequestId && req.user?._id) {
      try {
        const existing = await NuscHomeMatchOrder.findOne({ user: req.user._id, checkoutRequestId });
        if (existing && [checkoutRequestHash, ...compatibleCheckoutRequestHashes].includes(existing.checkoutRequestHash) && existing.status === 'created' && !existing.paymentId) {
          if (createdOrderId && createdOrderId !== existing.orderId) {
            try { await inventory.releaseSeasonPassOrder(createdOrderId); } catch (releaseError) {
              console.error('[NUSC season checkout] Failed to release a duplicate request hold:', releaseError.message);
            }
          }
          const providerOrder = await getRazorpay().orders.fetch(existing.orderId);
          return res.status(200).json(providerOrder);
        }
        if (existing && [checkoutRequestHash, ...compatibleCheckoutRequestHashes].includes(existing.checkoutRequestHash) && existing.status === 'completed') {
          return res.status(200).json({ success: true, alreadyCompleted: true });
        }
      } catch (recoveryError) {
        console.error('[NUSC season checkout] Failed to recover an idempotent checkout request:', recoveryError.message);
      }
    }
    if (createdOrderId) {
      try { await inventory.releaseSeasonPassOrder(createdOrderId); } catch (releaseError) {
        console.error('[NUSC season checkout] Failed to release an unused season hold:', releaseError.message);
      }
    }
    if (error instanceof inventory.InventoryConflict) {
      return res.status(409).json({ success: false, message: error.message, code: error.code });
    }
    const providerError = error?.error;
    const providerStatusCode = Number(error?.statusCode);
    if (providerStatusCode === 401) {
      console.error('[NUSC season checkout] Razorpay rejected test credentials:', {
        statusCode: providerStatusCode,
        code: providerError?.code || null,
        description: providerError?.description || null,
      });
      return res.status(502).json({ success: false, message: 'Razorpay rejected the configured test credentials.', code: 'PAYMENT_PROVIDER_AUTH' });
    }
    console.error('[NUSC season checkout] Order creation failed:', error?.message || providerError?.description || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Unable to start season pass checkout.' });
  }
}

async function createBookingsForOrder(order, payment) {
  const event = await Event.findById(order.event);
  if (!event) throw new Error('Match event no longer exists');
  const { user, tickets } = order.bookingDetails;
  const hold = await inventory.confirmMatchOrder(order.inventoryHoldId || order.orderId);
  const allocationByTicketIndex = new Map((hold.suiteAllocations || []).map((allocation) => [allocation.ticketIndex, {
    boxNumber: inventory.getBoxDisplayNumber(allocation),
    guestCapacity: inventory.getBoxGuestCapacity(allocation),
  }]));
  const totalTickets = tickets.reduce((sum, ticket) => sum + ticket.quantity, 0);
  const createdBookings = [];
  const bookingIds = [];
  let ticketIndex = 1;

  for (const item of tickets) {
    for (let itemIndex = 0; itemIndex < item.quantity; itemIndex += 1) {
      let booking = await Booking.findOne({ nuscOrderId: order.orderId, nuscTicketIndex: ticketIndex });
      if (!booking) {
        booking = new Booking({
          event: event._id,
          eventSnapshot: {
            _id: event._id,
            title: event.title,
            banner: event.banner,
            startDate: event.startDate,
            endDate: event.endDate,
            location: { address: event.location?.address, city: event.location?.city },
          },
          user: user.id,
          ticketType: item.ticketType,
          quantity: 1,
          price: item.price,
          total: item.price,
          status: 'confirmed',
          paymentStatus: 'completed',
          paymentId: payment.id,
          razorpayPaymentId: payment.id,
          razorpayOrderId: order.orderId,
          nuscOrderId: order.orderId,
          nuscTicketIndex: ticketIndex,
          ...(allocationByTicketIndex.has(ticketIndex) && {
            nuscSuiteBoxNumber: allocationByTicketIndex.get(ticketIndex).boxNumber,
            nuscSuiteGuestCapacity: allocationByTicketIndex.get(ticketIndex).guestCapacity,
          }),
          ...(item.ticketType === inventory.GENERAL_TICKET_TYPE && { nuscGeneralZone: item.zone }),
          ticketIndex,
          totalTickets,
          parentBookingId: null,
        });
        try {
          await booking.save();
        } catch (error) {
          if (error.code !== 11000) throw error;
          booking = await Booking.findOne({ nuscOrderId: order.orderId, nuscTicketIndex: ticketIndex });
          if (!booking) throw error;
        }
      }
      createdBookings.push(booking);
      bookingIds.push(booking._id);
      ticketIndex += 1;
    }
  }

  const parentBookingId = createdBookings[0]?._id;
  if (parentBookingId) {
    await Booking.updateMany(
      { nuscOrderId: order.orderId, parentBookingId: null, _id: { $ne: parentBookingId } },
      { $set: { parentBookingId } }
    );
  }

  for (const ticket of event.ticketTypes) {
    const sold = await Booking.countDocuments({
      event: event._id,
      ticketType: ticket.name,
      bookingSource: { $ne: 'on-spot' },
      status: { $in: ['confirmed', 'checked-in'] },
      paymentStatus: 'completed',
    });
    ticket.sold = sold;
  }
  await event.save();
  await inventory.markTicketStockApplied(order.inventoryHoldId || order.orderId);

  return { bookings: createdBookings, bookingIds, event };
}

async function createMultiMatchBookingsForOrder(order, payment) {
  const fixtures = order.bookingDetails?.fixtures;
  if (!Array.isArray(fixtures) || fixtures.length < 2 || fixtures.length > inventory.FIXTURE_DATES.length) {
    throw new Error('Multi-match order details are incomplete');
  }
  const normalizedFixtures = [...fixtures].sort((left, right) => left.matchDate.localeCompare(right.matchDate));
  if (new Set(normalizedFixtures.map((fixture) => fixture.matchDate)).size !== normalizedFixtures.length ||
      normalizedFixtures.some((fixture) => !inventory.FIXTURE_DATES.includes(fixture.matchDate))) {
    throw new Error('Multi-match dates do not match the published home schedule');
  }
  const inventoryHoldId = order.inventoryHoldId || order.orderId;
  const holds = await inventory.confirmMultiMatchOrder(inventoryHoldId, normalizedFixtures.map((fixture) => fixture.matchDate));
  const holdByDate = new Map(holds.map((hold) => [hold.matchDate, hold]));
  const events = [];
  for (const fixture of normalizedFixtures) {
    const event = await Event.findById(fixture.eventId).select('+ticketTypes');
    if (!event || !event.slug?.startsWith('nusc-home-match-') || inventory.matchDateFromSlug(event.slug) !== fixture.matchDate) {
      throw new Error(`NUSC match listing for ${fixture.matchDate} is unavailable`);
    }
    events.push({ fixture, event });
  }

  const totalTickets = normalizedFixtures.reduce((sum, fixture) => sum + fixture.tickets.reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
  const createdBookings = [];
  const bookingIds = [];
  let orderTicketIndex = 1;
  for (const { fixture, event } of events) {
    const hold = holdByDate.get(fixture.matchDate);
    const allocationByTicketIndex = new Map((hold?.suiteAllocations || []).map((allocation) => [allocation.ticketIndex, {
      boxNumber: inventory.getBoxDisplayNumber(allocation),
      guestCapacity: inventory.getBoxGuestCapacity(allocation),
    }]));
    let matchTicketIndex = 1;
    for (const item of fixture.tickets) {
      for (let itemIndex = 0; itemIndex < item.quantity; itemIndex += 1) {
        let booking = await Booking.findOne({ nuscOrderId: order.orderId, nuscTicketIndex: orderTicketIndex });
        if (!booking) {
          booking = new Booking({
            event: event._id,
            eventSnapshot: {
              _id: event._id,
              title: event.title,
              banner: event.banner,
              startDate: event.startDate,
              endDate: event.endDate,
              location: { address: event.location?.address, city: event.location?.city },
            },
            user: order.bookingDetails.user.id,
            ticketType: item.ticketType,
            quantity: 1,
            price: item.price,
            total: item.price,
            status: 'confirmed',
            paymentStatus: 'completed',
            paymentId: payment.id,
            razorpayPaymentId: payment.id,
            razorpayOrderId: order.orderId,
            nuscOrderId: order.orderId,
            nuscTicketIndex: orderTicketIndex,
            ...(allocationByTicketIndex.has(matchTicketIndex) && {
              nuscSuiteBoxNumber: allocationByTicketIndex.get(matchTicketIndex).boxNumber,
              nuscSuiteGuestCapacity: allocationByTicketIndex.get(matchTicketIndex).guestCapacity,
            }),
            ...(item.ticketType === inventory.GENERAL_TICKET_TYPE && { nuscGeneralZone: item.zone }),
            ticketIndex: orderTicketIndex,
            totalTickets,
            parentBookingId: null,
          });
          try {
            await booking.save();
          } catch (error) {
            if (error.code !== 11000) throw error;
            booking = await Booking.findOne({ nuscOrderId: order.orderId, nuscTicketIndex: orderTicketIndex });
            if (!booking) throw error;
          }
        }
        createdBookings.push(booking);
        bookingIds.push(booking._id);
        orderTicketIndex += 1;
        matchTicketIndex += 1;
      }
    }
  }

  const parentBookingId = createdBookings[0]?._id;
  if (parentBookingId) {
    await Booking.updateMany(
      { nuscOrderId: order.orderId, parentBookingId: null, _id: { $ne: parentBookingId } },
      { $set: { parentBookingId } }
    );
  }
  for (const { event } of events) {
    for (const ticket of event.ticketTypes) {
      ticket.sold = await Booking.countDocuments({
        event: event._id,
        ticketType: ticket.name,
        bookingSource: { $ne: 'on-spot' },
        status: { $in: ['confirmed', 'checked-in'] },
        paymentStatus: 'completed',
      });
    }
    await event.save();
  }
  await inventory.finalizeMultiMatchOrder(inventoryHoldId, normalizedFixtures.map((fixture) => fixture.matchDate));
  return { bookings: createdBookings, bookingIds, event: events[0].event };
}

function summarizeSeasonBookings(fixtures = [], bookings = []) {
  return fixtures.map((fixture) => {
    const fixtureBookings = bookings.filter((booking) => String(booking.event) === String(fixture.eventId));
    return {
      matchDate: fixture.matchDate,
      eventId: fixture.eventId,
      eventTitle: fixture.event?.title,
      bookingIds: fixtureBookings.map((booking) => booking._id),
    };
  });
}

async function createSeasonPassBookingsForOrder(order, payment) {
  const { user, fixtures, passId, quantity } = order.bookingDetails;
  if (!Array.isArray(fixtures) || fixtures.length !== inventory.FIXTURE_DATES.length || !Number.isInteger(quantity) || quantity < 1) {
    throw new Error('Season pass order details are incomplete');
  }
  await inventory.confirmSeasonPassOrder(order.orderId);

  const createdBookings = [];
  const bookingIds = [];
  for (let fixtureIndex = 0; fixtureIndex < fixtures.length; fixtureIndex += 1) {
    const fixture = fixtures[fixtureIndex];
    if (fixture.matchIndex !== fixtureIndex + 1 || fixture.matchDate !== inventory.FIXTURE_DATES[fixtureIndex]) {
      throw new Error('Season pass fixtures do not match the published home schedule');
    }
    const event = await Event.findById(fixture.eventId).select('+ticketTypes');
    if (!event || !event.slug?.startsWith('nusc-home-match-')) throw new Error('A season pass match listing no longer exists');

    for (let ticketIndex = 1; ticketIndex <= quantity; ticketIndex += 1) {
      const nuscTicketIndex = fixtureIndex * quantity + ticketIndex;
      let booking = await Booking.findOne({ nuscOrderId: order.orderId, nuscTicketIndex });
      if (!booking) {
        booking = new Booking({
          event: event._id,
          eventSnapshot: {
            _id: event._id,
            title: event.title,
            banner: event.banner,
            startDate: event.startDate,
            endDate: event.endDate,
            location: { address: event.location?.address, city: event.location?.city },
          },
          user: user.id,
          ticketType: fixture.ticketType,
          quantity: 1,
          price: fixture.price,
          total: fixture.price,
          status: 'confirmed',
          paymentStatus: 'completed',
          paymentId: payment.id,
          razorpayPaymentId: payment.id,
          razorpayOrderId: order.orderId,
          nuscOrderId: order.orderId,
          nuscTicketIndex,
          nuscSeasonPassType: passId,
          nuscSeasonMatchIndex: fixtureIndex + 1,
          ticketIndex,
          totalTickets: quantity,
          ...(fixture.ticketType === inventory.GENERAL_TICKET_TYPE && order.bookingDetails.zone && { nuscGeneralZone: order.bookingDetails.zone }),
          parentBookingId: null,
        });
        try {
          await booking.save();
        } catch (error) {
          if (error.code !== 11000) throw error;
          booking = await Booking.findOne({ nuscOrderId: order.orderId, nuscTicketIndex });
          if (!booking) throw error;
        }
      }
      createdBookings.push(booking);
      bookingIds.push(booking._id);
    }

    for (const ticket of event.ticketTypes) {
      ticket.sold = await Booking.countDocuments({
        event: event._id,
        ticketType: ticket.name,
        bookingSource: { $ne: 'on-spot' },
        status: { $in: ['confirmed', 'checked-in'] },
        paymentStatus: 'completed',
      });
    }
    await event.save();
  }

  const parentBookingId = createdBookings[0]?._id;
  if (parentBookingId) {
    await Booking.updateMany(
      { nuscOrderId: order.orderId, parentBookingId: null, _id: { $ne: parentBookingId } },
      { $set: { parentBookingId } }
    );
  }
  await inventory.markSeasonPassStockApplied(order.orderId);

  return {
    bookings: createdBookings,
    bookingIds,
    event: await Event.findById(order.event),
    seasonMatches: summarizeSeasonBookings(fixtures, createdBookings),
  };
}

async function settleCapturedPayment(orderId, payment, signature, { adminRecovery = false } = {}) {
  let order = await NuscHomeMatchOrder.findOne({ orderId });
  if (!order) throw new Error('NUSC payment order was not found');
  if (order.status === 'completed') {
    const bookings = await Booking.find({ nuscOrderId: orderId }).sort({ nuscTicketIndex: 1 });
    return {
      alreadyCompleted: true,
      order,
      bookings,
      ...(order.orderType === 'seasonPass' && { seasonMatches: summarizeSeasonBookings(order.bookingDetails.fixtures, bookings) }),
    };
  }
  if (order.status === 'paid_no_booking' && !adminRecovery) {
    throw new inventory.InventoryConflict('Payment was captured but no tickets were issued. Contact support for resolution.', 'PAID_NO_BOOKING');
  }

  const now = new Date();
  const claimed = await NuscHomeMatchOrder.findOneAndUpdate(
    {
      _id: order._id,
      $or: [
        { status: 'created' },
        { status: 'settling', settlementLeaseUntil: { $lte: now } },
        ...(adminRecovery ? [{ status: 'paid_no_booking' }] : []),
      ],
    },
    { $set: { status: 'settling', paymentId: payment.id, settlementLeaseUntil: new Date(now.getTime() + 3 * 60 * 1000), errorMessage: null } },
    { new: true }
  );
  if (!claimed) {
    order = await NuscHomeMatchOrder.findOne({ orderId });
    if (order?.status === 'completed') {
      const bookings = await Booking.find({ nuscOrderId: orderId }).sort({ nuscTicketIndex: 1 });
      return {
        alreadyCompleted: true,
        order,
        bookings,
        ...(order.orderType === 'seasonPass' && { seasonMatches: summarizeSeasonBookings(order.bookingDetails.fixtures, bookings) }),
      };
    }
    throw new inventory.InventoryConflict('Payment is being confirmed. Refresh your tickets in a moment.', 'SETTLEMENT_IN_PROGRESS');
  }

  try {
    if (payment.status !== 'captured' || String(payment.order_id) !== String(order.orderId) ||
        Number(payment.amount) !== Number(order.amountMinor) || payment.currency !== order.currency) {
      throw new Error('Razorpay payment details do not match this match order.');
    }

    const { bookings, bookingIds, event, seasonMatches } = claimed.orderType === 'seasonPass'
      ? await createSeasonPassBookingsForOrder(claimed, payment)
      : claimed.orderType === 'multiMatch'
        ? await createMultiMatchBookingsForOrder(claimed, payment)
        : await createBookingsForOrder(claimed, payment);
    await PaymentTransaction.findOneAndUpdate(
      { orderId: claimed.orderId, paymentId: payment.id },
      {
        $set: {
          orderId: claimed.orderId,
          paymentId: payment.id,
          signature,
          amount: claimed.amount,
          currency: claimed.currency,
          user: claimed.user,
          userSnapshot: claimed.bookingDetails.user,
          event: claimed.event,
          bookingDetails: claimed.bookingDetails,
          status: 'completed',
          bookingIds,
          errorMessage: null,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    order = await NuscHomeMatchOrder.findOneAndUpdate(
      { _id: claimed._id, status: 'settling' },
      { $set: {
        status: 'completed', bookingIds, paymentId: payment.id, capturedAt: order?.capturedAt || new Date(),
        settlementLeaseUntil: null, errorMessage: null, nextReconciliationAt: null,
        nextIntegrityCheckAt: new Date(Date.now() + 5 * 60 * 1000), needsAdminIntervention: false,
        lastReconciliationErrorCode: null, lastReconciliationError: null,
      } },
      { new: true }
    );

    await paymentFulfillmentAlertService.resolveOrderAlerts(claimed.orderId).catch((error) => {
      console.error('[NUSC checkout] Could not archive resolved payment alerts:', error.message);
    });

    try {
      if (claimed.orderType === 'seasonPass') {
        await inventory.finalizeSeasonPassOrder(claimed.orderId);
      } else if (claimed.orderType === 'multiMatch') {
        await inventory.finalizeMultiMatchOrder(claimed.inventoryHoldId || claimed.orderId, claimed.bookingDetails.fixtures.map((fixture) => fixture.matchDate));
      } else {
        await inventory.finalizeMatchOrder(claimed.inventoryHoldId || claimed.orderId);
      }
    } catch (cleanupError) {
      console.error('[NUSC checkout] Completed order inventory cleanup failed:', cleanupError.message);
    }

    if (bookings.length && claimed.bookingDetails.user.email) {
      const emailService = require('../services/emailService');
      const isSeasonPass = claimed.orderType === 'seasonPass';
      const isMultiMatch = claimed.orderType === 'multiMatch';
      const seasonPassName = claimed.bookingDetails.passId === 'premium-season'
        ? 'Premium Season Pass'
        : 'General Season Pass';
      emailService.sendTicketEmail(
        claimed.bookingDetails.user.email,
        claimed.bookingDetails.user.name || 'Customer',
        {
          eventName: isSeasonPass ? `NUSC ${seasonPassName}` : isMultiMatch ? 'NUSC Home Match Tickets' : event.title,
          eventDate: isSeasonPass
            ? 'All 10 home fixtures'
            : isMultiMatch
              ? claimed.bookingDetails.fixtures.map((fixture) => fixture.matchDate).join(', ')
              : (event.startDate ? new Date(event.startDate).toLocaleDateString('en-IN') : 'TBA'),
          eventTime: isSeasonPass || isMultiMatch ? '6:30 PM' : (event.startDate ? new Date(event.startDate).toLocaleTimeString('en-IN') : 'TBA'),
          ticketType: isSeasonPass
            ? `${claimed.bookingDetails.ticketType}${claimed.bookingDetails.zone ? ` · ${claimed.bookingDetails.zone}` : ''} · all 10 matches`
            : isMultiMatch
              ? claimed.bookingDetails.fixtures.map((fixture) => `${fixture.matchDate}: ${fixture.tickets.map((ticket) => `${ticket.ticketType}${ticket.zone ? ` · ${ticket.zone}` : ''} (${ticket.quantity})`).join(', ')}`).join('; ')
              : claimed.bookingDetails.tickets.map((ticket) => (
              `${ticket.ticketType}${ticket.zone ? ` · ${ticket.zone}` : ''} (${ticket.quantity})`
            )).join(', '),
          quantity: isSeasonPass
            ? claimed.bookingDetails.quantity
            : isMultiMatch
              ? claimed.bookingDetails.fixtures.reduce((sum, fixture) => sum + fixture.tickets.reduce((lineSum, ticket) => lineSum + ticket.quantity, 0), 0)
              : claimed.bookingDetails.tickets.reduce((sum, ticket) => sum + ticket.quantity, 0),
          bookingId: bookings[0]._id,
          qrCode: null,
        }
      ).catch((error) => console.error('[NUSC checkout] Ticket email failed:', error.message));
    }

    return { alreadyCompleted: false, order, bookings, seasonMatches };
  } catch (error) {
    if (error.code === 'HOLD_EXPIRED') {
      await NuscHomeMatchOrder.updateOne(
        { _id: claimed._id, status: 'settling' },
        { $set: { status: 'paid_no_booking', errorMessage: error.message, settlementLeaseUntil: null, paymentId: payment.id } }
      );
      await PaymentTransaction.findOneAndUpdate(
        { orderId: claimed.orderId, paymentId: payment.id },
        {
          $set: {
            orderId: claimed.orderId,
            paymentId: payment.id,
            signature,
            amount: claimed.amount,
            currency: claimed.currency,
            user: claimed.user,
            event: claimed.event,
            bookingDetails: claimed.bookingDetails,
            status: 'paid_no_booking',
            errorMessage: error.message,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      await paymentFulfillmentAlertService.alertCapturedPaymentNeedsTickets({
        orderId: claimed.orderId,
        paymentId: payment.id,
        error: error.message,
        errorCode: 'HOLD_EXPIRED',
        attemptCount: claimed.reconciliationAttemptCount,
      }).catch((alertError) => console.error('[NUSC checkout] Could not create payment recovery alert:', alertError.message));
      throw new inventory.InventoryConflict('Payment was captured after the ticket hold expired. Contact support for a refund or rebooking.', 'PAID_NO_BOOKING');
    }

    await NuscHomeMatchOrder.updateOne(
      { _id: claimed._id, status: 'settling' },
      { $set: { status: adminRecovery ? 'paid_no_booking' : 'created', errorMessage: error.message, settlementLeaseUntil: null } }
    );
    await PaymentTransaction.findOneAndUpdate(
      { orderId: claimed.orderId, paymentId: payment.id },
      {
        $set: {
          orderId: claimed.orderId,
          paymentId: payment.id,
          signature,
          amount: claimed.amount,
          currency: claimed.currency,
          user: claimed.user,
          userSnapshot: claimed.bookingDetails.user,
          event: claimed.event,
          bookingDetails: claimed.bookingDetails,
          status: 'paid_no_booking',
          errorMessage: error.message,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).catch((recordError) => {
      console.error('[NUSC checkout] Failed to persist captured-payment recovery record:', recordError.message);
    });
    await paymentFulfillmentAlertService.alertCapturedPaymentNeedsTickets({
      orderId: claimed.orderId,
      paymentId: payment.id,
      error,
      errorCode: error.code || 'SETTLEMENT_FAILED',
      attemptCount: claimed.reconciliationAttemptCount,
    }).catch((alertError) => console.error('[NUSC checkout] Could not create payment recovery alert:', alertError.message));
    throw error;
  }
}

async function verifyPayment(req, res) {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Missing payment verification details.' });
    }

    const order = await NuscHomeMatchOrder.findOne({ orderId: razorpay_order_id, user: req.user?._id });
    if (!order) return res.status(404).json({ success: false, message: 'Match order was not found.' });

    const digest = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');
    if (digest !== razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Payment signature is invalid.' });
    }

    const payment = await getRazorpay().payments.fetch(razorpay_payment_id);
    if (payment.status !== 'captured') {
      return res.status(409).json({ success: false, message: 'Payment has not been captured yet.' });
    }

    const result = await settleCapturedPayment(razorpay_order_id, payment, razorpay_signature);
    const booking = result.bookings[0];
    return res.status(result.alreadyCompleted ? 200 : 201).json({
      success: true,
      message: result.alreadyCompleted ? 'Booking was already confirmed.' : 'NUSC match booking confirmed.',
      booking,
      allBookings: result.bookings,
      bookingIds: result.bookings.map((item) => item._id),
      totalTickets: result.bookings.length,
      ...(result.seasonMatches && { seasonMatches: result.seasonMatches }),
    });
  } catch (error) {
    if (error instanceof inventory.InventoryConflict) {
      return res.status(error.code === 'PAID_NO_BOOKING' ? 409 : 409).json({ success: false, message: error.message, code: error.code });
    }
    console.error('[NUSC checkout] Payment verification failed:', error.message);
    return res.status(500).json({ success: false, message: 'Payment could not be confirmed yet. Please check your tickets again shortly.' });
  }
}

async function reserveSeason(req, res) {
  try {
    const reservation = await inventory.reserveSeasonBox({
      bookingReference: req.body?.bookingReference,
      adminId: req.user?._id,
    });
    return res.status(201).json({ success: true, reservation });
  } catch (error) {
    if (error instanceof inventory.InventoryConflict) {
      return res.status(409).json({ success: false, message: error.message, code: error.code });
    }
    console.error('[NUSC suite] Season box reservation failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to reserve a season box.' });
  }
}

async function listSeasonReservations(req, res) {
  try {
    const reservations = await inventory.listSeasonBoxes();
    return res.status(200).json({ success: true, reservations });
  } catch (error) {
    console.error('[NUSC suite] Season reservation list failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to load season reservations.' });
  }
}

async function getCapacityControls(req, res) {
  try {
    const slugs = inventory.FIXTURE_MATCHES.map((match) => `nusc-home-match-${match.date.replace(/-/g, '')}`);
    const events = await Event.find({ slug: { $in: slugs } }).select('+ticketTypes');
    const eventsBySlug = new Map(events.map((event) => [event.slug, event]));
    const zoneSalesByEvent = await inventory.getGeneralZoneSalesByEventIds(events.map((event) => event._id));
    const matches = inventory.FIXTURE_MATCHES.map((match) => {
      const event = eventsBySlug.get(`nusc-home-match-${match.date.replace(/-/g, '')}`);
      return {
        matchDate: match.date,
        opponent: match.opponent,
        ticketTypes: event?.ticketTypes || [],
        zoneSoldCounts: event ? zoneSalesByEvent[String(event._id)] || {} : {},
      };
    });
    const overview = await inventory.getAdminCapacityOverview({ matches });
    return res.status(200).json({ success: true, overview });
  } catch (error) {
    console.error('[NUSC capacity] Overview load failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to load NUSC ticket capacity.' });
  }
}

async function updateCapacityControl(req, res) {
  try {
    const { ticketType, capacity, availability, sold, held, reserved, zone = null } = req.body || {};
    const matchDate = req.body?.matchDate ? inventory.normalizeMatchDate(req.body.matchDate) : null;
    let soldCount = 0;
    let event = null;
    if (matchDate) {
      const slug = `nusc-home-match-${String(matchDate).replace(/-/g, '')}`;
      event = await Event.findOne({ slug }).select('+ticketTypes');
      const eventTicket = event?.ticketTypes?.find((ticket) => ticket.name === ticketType);
      soldCount = Number(eventTicket?.sold || 0);
    }
    const zoneSoldCounts = matchDate && event
      ? (await inventory.getGeneralZoneSalesByEventIds([event._id]))[String(event._id)] || {}
      : {};
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'sold') || Object.prototype.hasOwnProperty.call(req.body || {}, 'held') || Object.prototype.hasOwnProperty.call(req.body || {}, 'reserved')) {
      const override = await inventory.setManualUsageOverride({ matchDate, ticketType, zone, sold, held, reserved, adminId: req.user?._id, soldCount, zoneSoldCounts });
      return res.status(200).json({ success: true, override });
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'availability')) {
      const override = await inventory.setAvailabilityOverride({
        matchDate,
        ticketType,
        zone,
        availability,
        adminId: req.user?._id,
        soldCount,
        zoneSoldCounts,
      });
      return res.status(200).json({ success: true, override });
    }
    const override = await inventory.setCapacityOverride({ matchDate, ticketType, capacity, adminId: req.user?._id, soldCount });
    return res.status(200).json({ success: true, override });
  } catch (error) {
    const status = error.code === 'CAPACITY_BELOW_COMMITTED' ? 409 :
      error.code === 'AVAILABILITY_BELOW_COMMITTED' || error.code === 'HELD_BELOW_ACTIVE' || error.code === 'RESERVED_BELOW_ACTIVE' ? 409 :
        ['INVALID_CAPACITY_TYPE', 'INVALID_CAPACITY', 'INVALID_AVAILABILITY_TYPE', 'INVALID_AVAILABILITY', 'INVALID_USAGE_TYPE', 'INVALID_USAGE_COUNT', 'USAGE_EXCEEDS_LIMIT', 'INVALID_ZONE', 'INVALID_MATCH_DATE', 'ADMIN_REQUIRED'].includes(error.code) ? 400 : 500;
    if (status === 500) console.error('[NUSC capacity] Capacity update failed:', error.message);
    return res.status(status).json({ success: false, message: error.message || 'Unable to update NUSC ticket capacity.', code: error.code });
  }
}

async function cancelSeason(req, res) {
  try {
    const reservation = await inventory.cancelSeasonBox(req.params.id, req.user?._id);
    if (!reservation) return res.status(404).json({ success: false, message: 'Active season box reservation was not found.' });
    return res.status(200).json({ success: true, reservation });
  } catch (error) {
    console.error('[NUSC suite] Season box cancellation failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to cancel the season reservation.' });
  }
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function listAdminOrders(req, res) {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const status = String(req.query.status || '').trim();
    const query = {};
    if (status && ['created', 'settling', 'completed', 'paid_no_booking', 'failed', 'refund_pending', 'refunded'].includes(status)) {
      query.status = status;
    }
    const term = String(req.query.search || '').trim().slice(0, 120);
    if (term) {
      const pattern = new RegExp(escapeRegex(term), 'i');
      query.$or = [
        { orderId: pattern },
        { paymentId: pattern },
        { 'bookingDetails.user.name': pattern },
        { 'bookingDetails.user.email': pattern },
        { 'bookingDetails.user.phone': pattern },
      ];
    }

    const [orders, total] = await Promise.all([
      NuscHomeMatchOrder.find(query)
        .populate('user', 'name email phone')
        .populate('event', 'title startDate slug')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      NuscHomeMatchOrder.countDocuments(query),
    ]);
    const bookings = await Booking.find({ nuscOrderId: { $in: orders.map((order) => order.orderId) } })
      .select('nuscOrderId event ticketType quantity total status paymentStatus paymentId nuscTicketIndex nuscSeasonMatchIndex nuscSeasonPassType nuscSuiteBoxNumber entryVerified qrCode')
      .populate('event', 'title startDate')
      .sort({ nuscTicketIndex: 1 })
      .lean();
    const bookingsByOrder = new Map();
    for (const booking of bookings) {
      const orderId = booking.nuscOrderId;
      if (!bookingsByOrder.has(orderId)) bookingsByOrder.set(orderId, []);
      bookingsByOrder.get(orderId).push(booking);
    }
    const now = Date.now();
    return res.json({
      success: true,
      orders: orders.map((order) => ({
        ...order,
        refundStatus: order.refundStatus || 'not_requested',
        recoveryAvailable: order.status === 'paid_no_booking' || (
          order.status === 'created' && Boolean(order.paymentId)
        ) || (
          order.status === 'settling' && order.settlementLeaseUntil && new Date(order.settlementLeaseUntil).getTime() <= now
        ),
        bookings: bookingsByOrder.get(order.orderId) || [],
      })),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('[NUSC admin] Order list failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to load NUSC ticket orders.' });
  }
}

async function listPaidNoBookingOrders(req, res) {
  let stage = 'nusc-order-query';
  try {
    const caseStatus = String(req.query.caseStatus || 'open');
    if (!['open', 'resolved'].includes(caseStatus)) {
      return res.status(400).json({ success: false, message: 'Case status filter is invalid.' });
    }
    const now = new Date();
    const expiredCheckoutCutoff = new Date(now.getTime() - 15 * 60 * 1000);
    const candidates = await NuscHomeMatchOrder.find({
      $or: [
        { status: 'paid_no_booking' },
        {
          status: 'created',
          $or: [
            { paymentId: { $type: 'string', $ne: '' } },
            { createdAt: { $lte: expiredCheckoutCutoff } },
          ],
        },
        { status: 'settling', $or: [{ settlementLeaseUntil: { $lte: now } }, { settlementLeaseUntil: null }] },
        { status: 'completed' },
      ],
      refundStatus: { $nin: ['requested', 'pending', 'processed'] },
      paidNoBookingCaseStatus: caseStatus === 'resolved' ? 'resolved' : { $ne: 'resolved' },
    })
      .select('_id orderId paymentId orderType status amount amountMinor currency createdAt settlementLeaseUntil refundStatus bookingDetails user event errorMessage paidNoBookingCaseStatus paidNoBookingCaseResolvedAt')
      .lean();

    if (!candidates.length) return res.json({ success: true, orders: [], verificationIssueCount: 0 });

    stage = 'booking-query';
    const bookings = await Booking.find({ nuscOrderId: { $in: candidates.map((order) => order.orderId) } })
      .select('nuscOrderId nuscTicketIndex user status paymentStatus entryVerified')
      .lean();

    const customerIds = [...new Set(candidates
      .map((order) => String(order.user || ''))
      .filter((id) => mongoose.Types.ObjectId.isValid(id)))];
    const eventIds = [...new Set(candidates
      .map((order) => String(order.event || ''))
      .filter((id) => mongoose.Types.ObjectId.isValid(id)))];
    stage = 'customer-query';
    const customers = customerIds.length
      ? await User.find({ _id: { $in: customerIds } }).select('name email phone').lean()
      : [];
    stage = 'event-query';
    const events = eventIds.length
      ? await Event.find({ _id: { $in: eventIds } }).select('title startDate slug').lean()
      : [];
    const customersById = new Map(customers.map((customer) => [String(customer._id), customer]));
    const eventsById = new Map(events.map((event) => [String(event._id), event]));

    stage = 'ticket-visibility-analysis';
    const bookingsByOrder = new Map();
    for (const booking of bookings) {
      if (!bookingsByOrder.has(booking.nuscOrderId)) bookingsByOrder.set(booking.nuscOrderId, []);
      bookingsByOrder.get(booking.nuscOrderId).push(booking);
    }

    const missingTicketOrders = candidates.flatMap((order) => {
      const expectedCount = expectedTicketRecordCount(order);
      const orderBookings = bookingsByOrder.get(order.orderId) || [];
      const orderUserId = String(order.user || '');
      const issuedTicketCount = orderBookings.filter((booking) => (
        ['confirmed', 'checked-in'].includes(booking.status) && booking.paymentStatus === 'completed'
      )).length;
      // The profile requests bookings by user ID, then displays completed/paid records.
      const dashboardTicketCount = orderBookings.filter((booking) => (
        String(booking.user || '') === orderUserId && ['completed', 'paid'].includes(booking.paymentStatus)
      )).length;
      const expectedTicketCount = expectedCount > 0 ? expectedCount : null;
      const missingTicketCount = expectedTicketCount === null ? null : expectedTicketCount - dashboardTicketCount;
      if (
        order.paidNoBookingCaseStatus !== 'resolved' &&
        missingTicketCount !== null &&
        missingTicketCount <= 0
      ) return [];
      return [{ order, orderBookings, expectedTicketCount, issuedTicketCount, dashboardTicketCount, missingTicketCount }];
    });

    let verificationIssueCount = 0;
    let razorpay;
    stage = 'payment-provider-configuration';
    try {
      razorpay = getRazorpay();
    } catch (error) {
      console.error('[NUSC admin] Paid-order verification is unavailable:', error.message);
      return res.status(503).json({ success: false, message: 'Razorpay payment verification is unavailable. Refresh and try again.', verificationIssueCount: missingTicketOrders.length });
    }

    const verifiedOrders = [];
    stage = 'payment-provider-verification';
    for (let index = 0; index < missingTicketOrders.length; index += 5) {
      const batch = missingTicketOrders.slice(index, index + 5);
      const results = await Promise.all(batch.map(async (item) => {
        try {
          const { payment, lookupFailed, hasProviderPayments } = await findCapturedPaymentForOrder(razorpay, item.order);
          if (!payment) {
            const suspectedPaidOrder = item.order.status !== 'created' || Boolean(item.order.paymentId);
            return { issue: suspectedPaidOrder || lookupFailed || hasProviderPayments };
          }
          return { item, payment };
        } catch (error) {
          console.error('[NUSC admin] Could not verify a paid-order candidate:', error.message);
          return { issue: true };
        }
      }));

      for (const result of results) {
        if (!result?.item || !result?.payment) {
          if (result?.issue) verificationIssueCount += 1;
          continue;
        }
        const { order } = result.item;
        const paymentMatchesStoredId = !order.paymentId || order.paymentId === result.payment.id;
        const dashboardAccessRepairAvailable = paymentMatchesStoredId && result.item.missingTicketCount > 0 && canRepairDashboardAccess(
          order,
          result.item.orderBookings,
          result.item.expectedTicketCount,
          result.payment,
        );
        verifiedOrders.push({
          _id: order._id,
          orderId: order.orderId,
          paymentId: result.payment.id,
          orderType: order.orderType,
          status: order.status,
          amount: order.amount,
          currency: order.currency,
          createdAt: order.createdAt,
          paymentCreatedAt: result.payment.created_at ? new Date(result.payment.created_at * 1000) : null,
          user: customersById.get(String(order.user || '')) || order.bookingDetails?.user || null,
          event: eventsById.get(String(order.event || '')) || order.bookingDetails?.event || null,
          bookingDetails: order.bookingDetails,
          errorMessage: order.errorMessage || null,
          caseStatus: order.paidNoBookingCaseStatus || 'open',
          caseResolvedAt: order.paidNoBookingCaseResolvedAt || null,
          expectedTicketCount: result.item.expectedTicketCount,
          ticketRecordCount: result.item.orderBookings.length,
          issuedTicketCount: result.item.issuedTicketCount,
          dashboardTicketCount: result.item.dashboardTicketCount,
          missingTicketCount: result.item.missingTicketCount,
          recoveryAvailable: paymentMatchesStoredId && canRecoverPaidOrder(order, now, result.payment.id) &&
            result.item.expectedTicketCount !== null && Number(result.payment.amount_refunded || 0) === 0,
          dashboardAccessRepairAvailable,
        });
      }
    }

    verifiedOrders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return res.json({ success: true, orders: verifiedOrders, verificationIssueCount });
  } catch (error) {
    const errorCode = typeof error?.code === 'string' || typeof error?.code === 'number'
      ? String(error.code)
      : 'UNKNOWN';
    console.error('[NUSC admin] Paid but not booked list failed:', {
      stage,
      errorName: error?.name || 'Error',
      errorCode,
    });
    return res.status(500).json({ success: false, message: 'Unable to load paid NUSC orders with missing tickets.' });
  }
}

async function setPaidNoBookingCaseStatus(req, res) {
  const nextStatus = req.body?.status;
  if (!['open', 'resolved'].includes(nextStatus)) {
    return res.status(400).json({ success: false, message: 'Choose open or resolved case status.' });
  }
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'NUSC order ID is invalid.' });
  }
  if (!req.user?._id) {
    return res.status(401).json({ success: false, message: 'Admin authentication is required.' });
  }

  try {
    const order = await NuscHomeMatchOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'NUSC order was not found.' });

    const currentStatus = order.paidNoBookingCaseStatus || 'open';
    if (currentStatus === nextStatus) {
      return res.json({
        success: true,
        caseStatus: currentStatus,
        message: `This NUSC case is already ${currentStatus}.`,
      });
    }

    const changedAt = new Date();
    order.paidNoBookingCaseStatus = nextStatus;
    order.paidNoBookingCaseResolvedAt = nextStatus === 'resolved' ? changedAt : null;
    order.paidNoBookingCaseResolvedBy = nextStatus === 'resolved' ? req.user._id : null;
    order.operationsAudit.push({
      action: nextStatus === 'resolved' ? 'paid_no_booking_case_resolved' : 'paid_no_booking_case_reopened',
      admin: req.user._id,
      at: changedAt,
      details: { previousCaseStatus: currentStatus, caseStatus: nextStatus },
    });
    await order.save();

    return res.json({
      success: true,
      caseStatus: nextStatus,
      message: nextStatus === 'resolved' ? 'NUSC case marked resolved.' : 'NUSC case reopened.',
    });
  } catch (error) {
    console.error('[NUSC admin] Paid-no-booking case status update failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to update the NUSC case status.' });
  }
}

async function repairDashboardAccess(req, res) {
  try {
    const order = await NuscHomeMatchOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'NUSC order was not found.' });
    const payment = (await findCapturedPaymentForOrder(getRazorpay(), order)).payment;
    if (!payment || (order.paymentId && order.paymentId !== payment.id) || Number(payment.amount_refunded || 0) > 0) {
      return res.status(409).json({ success: false, message: 'The captured payment could not be verified as fully paid. No dashboard access was changed.' });
    }

    let repairedTicketCount = 0;
    const session = await Booking.startSession();
    try {
      await session.withTransaction(async () => {
        const currentOrder = await NuscHomeMatchOrder.findById(order._id).session(session);
        if (!currentOrder) {
          const error = new Error('NUSC order was not found.');
          error.statusCode = 409;
          throw error;
        }
        const expectedTicketCount = expectedTicketRecordCount(currentOrder);
        const currentBookings = await Booking.find({ nuscOrderId: currentOrder.orderId })
          .select('nuscTicketIndex user status paymentStatus entryVerified')
          .session(session)
          .lean();
        if (!canRepairDashboardAccess(currentOrder.toObject(), currentBookings, expectedTicketCount, payment)) {
          const error = new Error('This order does not have a complete, unused ticket set eligible for automatic dashboard repair. No changes were made.');
          error.statusCode = 409;
          throw error;
        }

        const bookingIds = currentBookings.map((booking) => booking._id);
        const previouslyLinkedAccounts = new Set(currentBookings
          .map((booking) => String(booking.user || ''))
          .filter((userId) => userId && userId !== String(currentOrder.user)));
        const update = await Booking.updateMany(
          {
            _id: { $in: bookingIds },
            nuscOrderId: currentOrder.orderId,
            status: 'confirmed',
            entryVerified: { $ne: true },
            paymentStatus: { $in: ['completed', 'paid', 'pending'] },
          },
          { $set: { user: currentOrder.user, paymentStatus: 'completed' } },
          { session },
        );
        if (update.matchedCount !== expectedTicketCount) {
          const error = new Error('Ticket records changed during repair. Refresh and review the order; no changes were made.');
          error.statusCode = 409;
          throw error;
        }

        await NuscHomeMatchOrder.updateOne(
          { _id: currentOrder._id },
          { $push: { operationsAudit: { action: 'dashboard_access_repair', admin: req.user._id, details: { bookingCount: expectedTicketCount, relinkedAccountCount: previouslyLinkedAccounts.size } } } },
          { session },
        );
        repairedTicketCount = expectedTicketCount;
      });
    } catch (error) {
      if (error.statusCode === 409) return res.status(409).json({ success: false, message: error.message });
      throw error;
    } finally {
      await session.endSession();
    }

    return res.json({ success: true, message: 'Verified NUSC tickets are now linked to the purchasing account for dashboard display.', bookingCount: repairedTicketCount });
  } catch (error) {
    console.error('[NUSC admin] Dashboard access repair failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to repair NUSC dashboard access.' });
  }
}

async function reserveInventoryForCapturedOrder(order) {
  if (order.orderType === 'seasonPass') {
    const fixtures = order.bookingDetails.fixtures || [];
    const matches = [];
    for (const fixture of fixtures) {
      const event = await Event.findById(fixture.eventId).select('+ticketTypes');
      if (!event || !event.slug?.startsWith('nusc-home-match-') || inventory.matchDateFromSlug(event.slug) !== fixture.matchDate) {
        throw new inventory.InventoryConflict('A season match listing is unavailable; restore its listing before ticket recovery.', 'RECOVERY_EVENT_MISSING');
      }
      matches.push({ matchDate: fixture.matchDate, ticketTypes: event.ticketTypes, eventId: event._id });
    }
    const zoneSalesByEvent = await inventory.getGeneralZoneSalesByEventIds(matches.map((match) => match.eventId));
    return inventory.reserveSeasonPassOrder({
      orderId: order.orderId,
      userId: order.user,
      ticketType: order.bookingDetails.ticketType,
      quantity: order.bookingDetails.quantity,
      zone: order.bookingDetails.zone,
      matches: matches.map((match) => ({
        ...match,
        zoneSoldCounts: zoneSalesByEvent[String(match.eventId)] || {},
      })),
      allowSalesClosed: true,
      allowMatchSalesClosed: true,
      skipBuyerLimit: true,
    });
  }

  if (order.orderType === 'multiMatch') {
    const matches = [];
    for (const fixture of order.bookingDetails.fixtures || []) {
      const event = await Event.findById(fixture.eventId).select('+ticketTypes');
      if (!event || !event.slug?.startsWith('nusc-home-match-') || inventory.matchDateFromSlug(event.slug) !== fixture.matchDate) {
        throw new inventory.InventoryConflict(`The match listing for ${fixture.matchDate} is unavailable; restore its listing before ticket recovery.`, 'RECOVERY_EVENT_MISSING');
      }
      matches.push({
        matchDate: fixture.matchDate,
        ticketLines: fixture.tickets,
        eventTicketTypes: event.ticketTypes,
        eventId: event._id,
        existingUserTicketCount: 0,
      });
    }
    const zoneSalesByEvent = await inventory.getGeneralZoneSalesByEventIds(matches.map((match) => match.eventId));
    return inventory.reserveMultiMatchOrder({
      orderId: order.inventoryHoldId || order.orderId,
      userId: order.user,
      matches: matches.map((match) => ({
        ...match,
        zoneSoldCounts: zoneSalesByEvent[String(match.eventId)] || {},
      })),
      allowSalesClosed: true,
      allowMatchSalesClosed: true,
      skipBuyerLimit: true,
    });
  }

  const event = await Event.findById(order.event).select('+ticketTypes');
  const matchDate = inventory.matchDateFromSlug(event?.slug);
  if (!event || !event.slug?.startsWith('nusc-home-match-') || !matchDate) {
    throw new inventory.InventoryConflict('The match listing is unavailable; restore it before ticket recovery.', 'RECOVERY_EVENT_MISSING');
  }
  return inventory.reserveMatchOrder({
    orderId: order.inventoryHoldId || order.orderId,
    userId: order.user,
    matchDate,
    ticketLines: order.bookingDetails.tickets,
    eventTicketTypes: event.ticketTypes,
    zoneSoldCounts: (await inventory.getGeneralZoneSalesByEventIds([event._id]))[String(event._id)] || {},
    existingUserTicketCount: 0,
    allowSalesClosed: true,
    allowMatchSalesClosed: true,
    skipBuyerLimit: true,
  });
}

async function recoverCapturedOrder(orderId, payment) {
  const order = await NuscHomeMatchOrder.findOne({ orderId });
  if (!order) throw new inventory.InventoryConflict('NUSC payment order was not found.', 'ORDER_NOT_FOUND');
  if (['refund_pending', 'refunded'].includes(order.status)) {
    throw new inventory.InventoryConflict('This NUSC order is already in refund processing and cannot issue tickets.', 'REFUND_IN_PROGRESS');
  }
  if (order.paymentId && order.paymentId !== payment?.id) {
    throw new inventory.InventoryConflict('A different captured payment is already attached to this NUSC order.', 'PAYMENT_CONFLICT');
  }
  if (payment?.status !== 'captured' || payment?.captured !== true || String(payment.order_id) !== String(order.orderId) ||
      Number(payment.amount) !== Number(order.amountMinor) || payment.currency !== order.currency) {
    throw new inventory.InventoryConflict('The captured payment does not match this NUSC order.', 'PAYMENT_MISMATCH');
  }

  if (order.status !== 'completed') {
    await NuscHomeMatchOrder.updateOne(
      { _id: order._id, status: { $nin: ['refund_pending', 'refunded'] }, $or: [{ paymentId: null }, { paymentId: payment.id }] },
      { $set: { paymentId: payment.id, capturedAt: order.capturedAt || new Date(), needsAdminIntervention: false } },
    );
    await reserveInventoryForCapturedOrder(order);
  }
  return settleCapturedPayment(order.orderId, payment, null, { adminRecovery: true });
}

async function retryPaidOrder(req, res) {
  try {
    const order = await NuscHomeMatchOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'NUSC order was not found.' });
    if (order.refundStatus && order.refundStatus !== 'not_requested') {
      return res.status(409).json({ success: false, message: 'This NUSC order has a refund review or refund in progress and cannot be recovered automatically.' });
    }
    const suppliedPaymentId = String(req.body?.paymentId || '');
    const staleSettlement = order.status === 'settling' && order.settlementLeaseUntil && new Date(order.settlementLeaseUntil) <= new Date();
    const capturedPaymentNeedsRecovery = order.status === 'created' && Boolean(order.paymentId || suppliedPaymentId);
    if (order.status !== 'paid_no_booking' && !staleSettlement && !capturedPaymentNeedsRecovery) {
      return res.status(409).json({ success: false, message: 'Only paid orders without tickets or expired settlement attempts can be retried.' });
    }

    const paymentOrder = order.toObject();
    paymentOrder.paymentId = order.paymentId || suppliedPaymentId || null;
    const { payment } = await findCapturedPaymentForOrder(getRazorpay(), paymentOrder);
    if (!payment) {
      return res.status(409).json({ success: false, message: 'The captured payment does not match this NUSC order.' });
    }
    if (Number(payment.amount_refunded || 0) > 0) {
      return res.status(409).json({ success: false, message: 'Razorpay reports a refund against this payment. Ticket recovery requires manual review.' });
    }

    const result = await recoverCapturedOrder(order.orderId, payment);
    await NuscHomeMatchOrder.updateOne(
      { _id: order._id },
      { $push: { operationsAudit: { action: 'ticket_reissue', admin: req.user._id, details: {
        bookingCount: result.bookings.length,
        ...(typeof req.body?.requestId === 'string' ? { requestId: req.body.requestId } : {}),
      } } } }
    );
    return res.json({ success: true, message: 'Captured payment verified and tickets issued.', bookingCount: result.bookings.length });
  } catch (error) {
    if (error instanceof inventory.InventoryConflict) {
      return res.status(409).json({ success: false, message: error.message, code: error.code });
    }
    console.error('[NUSC admin] Ticket recovery failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to recover tickets for this order.' });
  }
}

async function applyRefundToTickets(order, adminId, refund) {
  const bookings = await Booking.find({ nuscOrderId: order.orderId }).select('event ticketType');
  await Booking.updateMany(
    { nuscOrderId: order.orderId },
    { $set: { status: 'refunded', paymentStatus: 'refunded', updatedAt: new Date() } }
  );
  const eventIds = [...new Set(bookings.map((booking) => String(booking.event)))];
  for (const eventId of eventIds) {
    const event = await Event.findById(eventId).select('+ticketTypes');
    if (!event) continue;
    for (const ticket of event.ticketTypes) {
      ticket.sold = await Booking.countDocuments({
        event: event._id,
        ticketType: ticket.name,
        bookingSource: { $ne: 'on-spot' },
        status: { $in: ['confirmed', 'checked-in'] },
        paymentStatus: 'completed',
      });
    }
    await event.save();
  }
  if (order.orderType === 'match' || order.orderType === 'multiMatch') await inventory.releaseRefundedMatchOrder(order.inventoryHoldId || order.orderId);
  if (order.orderType === 'seasonPass') await inventory.releaseRefundedSeasonPassOrder(order.orderId);

  const fullyProcessed = refund.status === 'processed';
  const now = new Date();
  await NuscHomeMatchOrder.updateOne(
    { _id: order._id },
    {
      $set: {
        status: fullyProcessed ? 'refunded' : 'refund_pending',
        refundStatus: fullyProcessed ? 'processed' : 'pending',
        refundId: refund.id || order.refundId,
        refundedAmountMinor: Number(refund.amount || order.amountMinor),
        refundedAt: now,
        errorMessage: fullyProcessed ? null : 'Refund accepted by Razorpay and is awaiting processing.',
      },
      $push: { operationsAudit: { action: 'full_refund', admin: adminId, at: now, details: { refundId: refund.id || null, amountMinor: Number(refund.amount || order.amountMinor), providerStatus: refund.status || 'pending' } } },
    }
  );
  await PaymentTransaction.updateMany(
    { orderId: order.orderId, paymentId: order.paymentId },
    { $set: { status: fullyProcessed ? 'refunded' : 'refund_pending', errorMessage: null } }
  );
}

async function refundOrder(req, res) {
  let claimed;
  let originalOrderStatus;
  try {
    const existingOrder = await NuscHomeMatchOrder.findById(req.params.id).select('status');
    if (!existingOrder) return res.status(404).json({ success: false, message: 'NUSC order was not found.' });
    originalOrderStatus = existingOrder.status;
    claimed = await NuscHomeMatchOrder.findOneAndUpdate(
      {
        _id: req.params.id,
        status: { $in: ['completed', 'paid_no_booking'] },
        $or: [{ refundStatus: 'not_requested' }, { refundStatus: { $exists: false } }],
      },
      {
        $set: { status: 'refund_pending', refundStatus: 'requested', refundRequestedBy: req.user._id },
        $push: { operationsAudit: { action: 'refund_requested', admin: req.user._id, details: { amountMinor: existingOrder.amountMinor } } },
      },
      { new: true }
    );
    if (!claimed) {
      const current = await NuscHomeMatchOrder.findById(req.params.id);
      if (!current) return res.status(404).json({ success: false, message: 'NUSC order was not found.' });
      return res.status(409).json({ success: false, message: current.refundStatus === 'requested' || current.refundStatus === 'pending' ? 'A refund is already in progress. Check its status before taking another action.' : 'This order cannot be refunded in its current state.' });
    }

    if (!claimed.paymentId) {
      await NuscHomeMatchOrder.updateOne({ _id: claimed._id }, { $set: { refundStatus: 'failed_review', errorMessage: 'No payment ID is attached to this order.' } });
      return res.status(409).json({ success: false, message: 'No payment ID is attached to this order.' });
    }
    const ticketAlreadyUsed = await Booking.exists({ nuscOrderId: claimed.orderId, $or: [{ status: 'checked-in' }, { entryVerified: true }] });
    if (ticketAlreadyUsed) {
      await NuscHomeMatchOrder.updateOne({ _id: claimed._id }, { $set: { status: 'completed', refundStatus: 'failed_review', errorMessage: 'A ticket was already checked in; refund requires manual review.' } });
      return res.status(409).json({ success: false, message: 'A ticket was already checked in. This refund requires manual review.' });
    }

    const razorpay = getRazorpay();
    const payment = await razorpay.payments.fetch(claimed.paymentId);
    if (String(payment.order_id) !== String(claimed.orderId) || Number(payment.amount) !== Number(claimed.amountMinor) || payment.currency !== claimed.currency) {
      await NuscHomeMatchOrder.updateOne({ _id: claimed._id }, { $set: { status: originalOrderStatus, refundStatus: 'failed_review', errorMessage: 'Payment details do not match the NUSC order.' } });
      return res.status(409).json({ success: false, message: 'Payment details do not match the NUSC order.' });
    }
    if (Number(payment.amount_refunded || 0) >= Number(claimed.amountMinor)) {
      await applyRefundToTickets(claimed, req.user._id, { id: null, amount: claimed.amountMinor, status: 'processed' });
      return res.json({ success: true, message: 'The payment was already fully refunded; ticket records are now synchronized.' });
    }
    if (payment.status !== 'captured' || Number(payment.amount_refunded || 0) > 0) {
      await NuscHomeMatchOrder.updateOne({ _id: claimed._id }, { $set: { status: originalOrderStatus, refundStatus: 'failed_review', errorMessage: 'Payment is not eligible for an automatic full refund.' } });
      return res.status(409).json({ success: false, message: 'Payment is not eligible for an automatic full refund; review it in Razorpay.' });
    }

    const refund = await razorpay.payments.refund(claimed.paymentId, {
      amount: claimed.amountMinor,
      receipt: `nusc_${claimed._id}`,
      notes: { nuscOrderId: claimed.orderId, adminId: String(req.user._id) },
    });
    if (String(refund.payment_id) !== String(claimed.paymentId) || Number(refund.amount) !== Number(claimed.amountMinor)) {
      throw new Error('Razorpay refund response did not match the requested full refund.');
    }
    await applyRefundToTickets(claimed, req.user._id, refund);
    return res.json({ success: true, message: refund.status === 'processed' ? 'Refund processed and tickets invalidated.' : 'Refund requested; tickets have been invalidated while Razorpay processes it.', refundStatus: refund.status || 'pending', refundId: refund.id });
  } catch (error) {
    if (claimed) {
      await NuscHomeMatchOrder.updateOne(
        { _id: claimed._id, refundStatus: 'requested' },
        { $set: { errorMessage: 'Refund provider response was uncertain. Reconcile its status before retrying.' } }
      ).catch(() => {});
    }
    console.error('[NUSC admin] Refund request failed:', error.message);
    return res.status(502).json({ success: false, message: 'Refund outcome could not be confirmed. Check refund status before retrying.' });
  }
}

async function reconcileRefund(req, res) {
  try {
    const order = await NuscHomeMatchOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'NUSC order was not found.' });
    if (order.refundStatus === 'processed') return res.json({ success: true, refundStatus: 'processed', message: 'Refund is already recorded as processed.' });
    if (order.refundStatus !== 'requested' && order.refundStatus !== 'pending') {
      return res.status(409).json({ success: false, message: 'There is no refund awaiting reconciliation.' });
    }
    const payment = await getRazorpay().payments.fetch(order.paymentId);
    if (Number(payment.amount_refunded || 0) >= Number(order.amountMinor)) {
      await applyRefundToTickets(order, req.user._id, { id: order.refundId, amount: order.amountMinor, status: 'processed' });
      return res.json({ success: true, refundStatus: 'processed', message: 'Razorpay confirms a full refund; ticket records are synchronized.' });
    }
    if (Number(payment.amount_refunded || 0) > 0) {
      await NuscHomeMatchOrder.updateOne(
        { _id: order._id },
        { $set: { refundStatus: 'failed_review', errorMessage: 'Razorpay reports a partial refund; manual review is required.' }, $push: { operationsAudit: { action: 'refund_reconciliation', admin: req.user._id, details: { amountRefundedMinor: Number(payment.amount_refunded) } } } }
      );
      return res.status(409).json({ success: false, message: 'Razorpay reports a partial refund. Manual review is required.' });
    }
    await NuscHomeMatchOrder.updateOne(
      { _id: order._id },
      { $set: { refundStatus: 'pending', errorMessage: 'Razorpay does not yet report the full refund.' }, $push: { operationsAudit: { action: 'refund_reconciliation', admin: req.user._id, details: { amountRefundedMinor: 0 } } } }
    );
    return res.status(202).json({ success: true, refundStatus: 'pending', message: 'Razorpay has not confirmed the full refund yet. No duplicate refund was submitted.' });
  } catch (error) {
    console.error('[NUSC admin] Refund reconciliation failed:', error.message);
    return res.status(502).json({ success: false, message: 'Unable to check refund status with Razorpay.' });
  }
}

async function seedTestFixtures(req, res) {
  if (!inventory.NUSC_TEST_MODE_ENABLED || !inventory.TICKET_SALES_ENABLED) {
    return res.status(404).json({ success: false, message: 'Test fixture setup is unavailable.' });
  }

  try {
    const user = await User.findById(req.user?._id).select('name');
    if (!user) return res.status(401).json({ success: false, message: 'Sign in with your AHIBI test account.' });

    const ticketTypes = [
      {
        name: 'General Pass',
        description: 'General Gallery seating and digital QR ticket entry.',
        ...inventory.getMatchTicketPrice('General Pass'),
        quantity: inventory.TICKET_CAPACITIES['General Pass'],
        capacity: 1,
        benefits: ['General Gallery Seating Area', 'Entry to designated General zones', 'Match-day atmosphere experience'],
      },
      {
        name: 'Premium Pass',
        description: 'Reserved premium chair seating with a complimentary snack box.',
        ...inventory.getMatchTicketPrice('Premium Pass'),
        quantity: inventory.TICKET_CAPACITIES['Premium Pass'],
        capacity: 1,
        benefits: ['Reserved chair seating', 'Better viewing location and separate space', 'Complimentary snack box', 'Premium supporter experience'],
      },
      {
        name: inventory.SUITE_SINGLE,
        description: 'One person, one match, one seat in a United Suite box.',
        ...inventory.getMatchTicketPrice(inventory.SUITE_SINGLE),
        quantity: inventory.SINGLE_PASS_SEAT_CAPACITY,
        capacity: 1,
        benefits: ['Private VIP Box access', 'Comfortable premium seating', 'Best stadium viewing experience', 'Dedicated VIP entry', 'Complimentary food & beverages', 'Dedicated parking access for the matchday'],
      },
      {
        name: inventory.SUITE_FULL_BOX,
        description: 'One private United Suite box for up to ten people for one match.',
        ...inventory.getMatchTicketPrice(inventory.SUITE_FULL_BOX),
        quantity: inventory.FULL_BOX_COUNT,
        capacity: 10,
        benefits: ['Private VIP Box access', 'Comfortable seating', 'Best stadium viewing experience', 'Dedicated VIP entry', 'Complimentary food & beverages', 'Match-day hospitality service (butler service)', 'Dedicated parking access', 'Complimentary club merchandise', 'Exclusive discounts at club store'],
      },
    ];

    let createdCount = 0;
    let existingCount = 0;
    for (const match of inventory.FIXTURE_MATCHES) {
      const slug = `nusc-home-match-${match.date.replace(/-/g, '')}`;
      const existing = await Event.findOne({ slug });
      if (existing) {
        if (String(existing.organizer) !== String(user._id)) {
          return res.status(409).json({ success: false, message: `The test listing for ${match.date} belongs to a different user. No listing was changed.` });
        }
        existing.convenience = { percentage: 0, fixedAmount: 0, includeGst: false, gstPercentage: 18 };
        await existing.save();
        existingCount += 1;
        continue;
      }

      const startDate = new Date(`${match.date}T18:30:00+05:30`);
      const endDate = new Date(startDate.getTime() + 3 * 60 * 60 * 1000);
      await Event.create({
        title: `NUSC Home Match vs ${match.opponent}`,
        slug,
        description: `NUSC Indian Football League home match vs ${match.opponent}. Kick-off at 6:30 PM at Chümoukedima Football Stadium. Sandbox test listing.`,
        banner: '/images/nusc-home-match-series.svg',
        coverImage: '/images/nusc-home-match-series.svg',
        organizer: user._id,
        organizerInfo: { id: user._id, name: user.name || 'AHIBI Test Account' },
        createdBy: user._id,
        startDate,
        endDate,
        category: 'Sports',
        location: {
          address: 'Chümoukedima Football Stadium',
          city: 'Chümoukedima',
          state: 'Nagaland',
          country: 'India',
          coordinates: { type: 'Point', coordinates: [0, 0] },
        },
        ticketTypes: ticketTypes.map((ticket) => ({ ...ticket, sold: 0 })),
        convenience: { percentage: 0, fixedAmount: 0, includeGst: false, gstPercentage: 18 },
        termsAndConditions: 'Sandbox test listing. Tickets are valid only in the AHIBI test environment.',
        status: 'approved',
        approvalStatus: 'approved',
        isPublic: true,
        isFeatured: false,
        isFreeEvent: false,
      });
      createdCount += 1;
    }

    return res.status(201).json({
      success: true,
      message: 'Sandbox NUSC match listings are ready.',
      createdCount,
      existingCount,
      matchDates: inventory.FIXTURE_DATES,
    });
  } catch (error) {
    console.error('[NUSC test setup] Fixture creation failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to prepare the NUSC sandbox listings.' });
  }
}

// Runtime admin pause for NUSC ticket sales (separate from the env-based sales toggle).
// Fails open: a read error never blocks sales.
async function getSalesPauseState() {
  try {
    const inv = await NuscHomeMatchInventory.findOne({ key: NUSC_INVENTORY_KEY })
      .select('ticketSalesPaused pausedCategories pausedMatchDates pausedMatchCategories').lean();
    return {
      paused: !!(inv && inv.ticketSalesPaused),
      pausedCategories: Array.isArray(inv && inv.pausedCategories) ? inv.pausedCategories : [],
      pausedMatchDates: Array.isArray(inv && inv.pausedMatchDates) ? inv.pausedMatchDates : [],
      pausedMatchCategories: inv && inv.pausedMatchCategories && typeof inv.pausedMatchCategories === 'object' ? inv.pausedMatchCategories : {},
    };
  } catch (e) {
    console.error('[NUSC] sales pause state read failed:', e && e.message);
    return { paused: false, pausedCategories: [], pausedMatchDates: [], pausedMatchCategories: {} };
  }
}

async function isSalesPaused(matchDate = null) {
  const state = await getSalesPauseState();
  return state.paused || (!!matchDate && state.pausedMatchDates.includes(matchDate));
}

async function getPausedCategories(matchDate = null) {
  const state = await getSalesPauseState();
  const scoped = matchDate && Array.isArray(state.pausedMatchCategories[matchDate])
    ? state.pausedMatchCategories[matchDate]
    : [];
  return Array.from(new Set([...state.pausedCategories, ...scoped]));
}

async function getSalesPaused(req, res) {
  try {
    const state = await getSalesPauseState();
    return res.json({ success: true, data: state });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Could not read ticket sales status.' });
  }
}

async function setSalesPaused(req, res) {
  try {
    const body = req.body || {};
    const matchDateInput = body.matchDate == null ? '' : String(body.matchDate);
    if (matchDateInput) {
      const matchDate = inventory.normalizeMatchDate(matchDateInput);
      if (!inventory.FIXTURE_DATES.includes(matchDate)) {
        return res.status(400).json({ success: false, message: 'Choose a valid NUSC match date.' });
      }
      const current = await NuscHomeMatchInventory.findOne({ key: NUSC_INVENTORY_KEY }).select('_id').lean();
      if (!current) return res.status(404).json({ success: false, message: 'NUSC inventory is not initialised yet.' });
      if (typeof body.paused === 'boolean') {
        await NuscHomeMatchInventory.updateOne(
          { key: NUSC_INVENTORY_KEY },
          body.paused ? { $addToSet: { pausedMatchDates: matchDate } } : { $pull: { pausedMatchDates: matchDate } },
        );
      }
      if (Array.isArray(body.pausedCategories)) {
        const categories = Array.from(new Set(body.pausedCategories.map((item) => String(item).trim()).filter(Boolean)));
        const categoryPath = `pausedMatchCategories.${matchDate}`;
        await NuscHomeMatchInventory.updateOne(
          { key: NUSC_INVENTORY_KEY },
          categories.length ? { $set: { [categoryPath]: categories } } : { $unset: { [categoryPath]: 1 } },
        );
      }
      if (typeof body.paused !== 'boolean' && !Array.isArray(body.pausedCategories)) {
        return res.status(400).json({ success: false, message: 'Nothing to update.' });
      }
      const state = await getSalesPauseState();
      return res.json({ success: true, message: 'Updated.', data: state });
    }

    const set = {};
    if (typeof body.paused === 'boolean') set.ticketSalesPaused = body.paused;
    if (Array.isArray(body.pausedCategories)) set.pausedCategories = Array.from(new Set(body.pausedCategories.map((x) => String(x).trim()).filter(Boolean)));
    if (Object.keys(set).length === 0) return res.status(400).json({ success: false, message: 'Nothing to update.' });
    const inv = await NuscHomeMatchInventory.findOneAndUpdate({ key: NUSC_INVENTORY_KEY }, { $set: set }, { new: true });
    if (!inv) return res.status(404).json({ success: false, message: 'NUSC inventory is not initialised yet.' });
    const state = await getSalesPauseState();
    return res.json({ success: true, message: 'Updated.', data: state });
  } catch (e) {
    console.error('[NUSC] setSalesPaused failed:', e && e.message);
    return res.status(500).json({ success: false, message: 'Could not update ticket sales status.' });
  }
}

module.exports = {
  calculateMatchOrderAmountMinor,
  normalizeTicketSelection,
  cancelSeason,
  createOrder,
  createMultiMatchOrder,
  createSeasonPassOrder,
  getCapacityControls,
  updateCapacityControl,
  getSalesPaused,
  setSalesPaused,
  listSeasonReservations,
  listPaidNoBookingOrders,
  setPaidNoBookingCaseStatus,
  listAdminOrders,
  repairDashboardAccess,
  reconcileRefund,
  refundOrder,
  reserveSeason,
  retryPaidOrder,
  recoverCapturedOrder,
  seedTestFixtures,
  settleCapturedPayment,
  verifyPayment,
};
