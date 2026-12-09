const crypto = require('crypto');
const Razorpay = require('razorpay');
const MerchOrder = require('../models/ArtistMerch');
const { getCatalog, reserveInventory, releaseInventory } = require('../services/hornbillFestivalMerchCatalog');

let razorpayClient;
function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new Error('Razorpay is not configured');
  if (!razorpayClient) razorpayClient = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
  return razorpayClient;
}
const clean = value => String(value || '').trim();
const normalizePhone = value => {
  const digits = String(value || '').replace(/[^\d+]/g, '');
  return digits.startsWith('+') ? digits : digits.replace(/\+/g, '');
};
const fail = (res, status, message) => res.status(status).json({ success:false, message });

exports.getCatalog = async (req, res) => {
  const catalog = await getCatalog();
  res.json({ success:true, data:catalog });
};

exports.getPublicOrderTracking = async (req, res) => {
  try {
    const order = await MerchOrder.findOne({ _id: req.params.orderId, source: 'hornbill-festival-merch' }).lean();
    if (!order) return fail(res, 404, 'Order not found.');
    const data = {
      orderId: String(order._id),
      createdAt: order.createdAt,
      status: order.status,
      shippingStatus: order.shippingStatus || 'confirmed',
      courierName: order.courierName || '',
      awbNumber: order.awbNumber || '',
      trackingUrl: order.trackingUrl || '',
      shippingRemarks: order.shippingRemarks || '',
      shippedAt: order.shippedAt || null,
      deliveredAt: order.deliveredAt || null,
      statusHistory: Array.isArray(order.statusHistory) ? order.statusHistory : [],
      items: (order.items || []).map(item => ({ name: item.name, sku: item.sku, variant: item.variant || '', quantity: item.quantity || 1, image: item.image || '' })),
      shippingAddress: {
        city: order.shippingAddress?.city || '',
        state: order.shippingAddress?.state || '',
        postalCode: order.shippingAddress?.postalCode || '',
        country: order.shippingAddress?.country || 'India',
      },
    };
    return res.json({ success: true, data });
  } catch (error) {
    console.error('[Hornbill merch public tracking]', error.message);
    return fail(res, 500, 'Could not load tracking details.');
  }
};

const STOCK_RESERVATION_TTL_MS = 2 * 60 * 60 * 1000;

async function releaseExpiredInventoryReservations() {
  const expired = await MerchOrder.find({
    source: 'hornbill-festival-merch',
    status: { $in: ['created', 'pending'] },
    'metadata.stockReservation.status': 'reserved',
    'metadata.stockReservation.expiresAt': { $lte: new Date() },
  }).select('_id metadata').limit(100).lean();
  for (const order of expired) {
    const reservation = order.metadata?.stockReservation;
    if (!Array.isArray(reservation?.lines) || !reservation.lines.length) continue;
    const claimed = await MerchOrder.updateOne(
      { _id: order._id, 'metadata.stockReservation.status': 'reserved' },
      { $set: { 'metadata.stockReservation.status': 'released', 'metadata.stockReservation.releasedAt': new Date() } }
    );
    if (claimed.modifiedCount) await releaseInventory(reservation.lines);
  }
}

exports.createOrder = async (req, res) => {
  let reservedLines = [];
  try {
    await releaseExpiredInventoryReservations();
    const { items = [], shippingAddress = {} } = req.body || {};
    if (!Array.isArray(items) || !items.length || items.length > 30) return fail(res, 400, 'Add at least one item to your bag.');
    const address = {
      fullName: clean(shippingAddress.fullName), phone: normalizePhone(shippingAddress.phone),
      addressLine1: clean(shippingAddress.addressLine1), addressLine2: clean(shippingAddress.addressLine2),
      city: clean(shippingAddress.city), state: clean(shippingAddress.state),
      postalCode: clean(shippingAddress.postalCode), country: clean(shippingAddress.country) || 'India',
      email: clean(req.user?.email)
    };
    const missingFields = [];
    if (!address.fullName) missingFields.push('full name');
    if (!address.addressLine1) missingFields.push('address line');
    if (!address.city) missingFields.push('city');
    if (!address.state) missingFields.push('state');
    if (!address.postalCode) missingFields.push('PIN code');

    const phoneValid = /^\+?[0-9]{10,15}$/.test(address.phone);
    const isIndia = address.country.toLowerCase() === 'india';

    if (missingFields.length || !phoneValid || !isIndia) {
      const reasons = [];
      if (missingFields.length) reasons.push(`Missing ${missingFields.join(', ')}`);
      if (!phoneValid) reasons.push('Enter a valid 10–15 digit phone number');
      if (!isIndia) reasons.push(`Delivery is only available in India (received "${address.country}")`);
      console.warn('[Hornbill merch] Address validation failed:', {
        missingFields,
        phoneValid,
        phoneLength: address.phone.length,
        country: address.country,
      });
      return fail(res, 400, `${reasons.join('. ')}.`);
    }

    const catalog = await getCatalog();
    const products = catalog.products;
    let subtotal = 0;
    const snapshots = [];
    const metadataItems = [];
    const stockBySku = new Map();
    for (const line of items) {
      const product = products.find(entry => entry.sku === clean(line.sku));
      const quantity = Number(line.quantity);
      if (!product || product.active === false || product.available === false || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) return fail(res, 400, 'One or more items are invalid.');
      const design = clean(line.design);
      const color = clean(line.color);
      const size = clean(line.size);
      const unitMode = line.unitMode === 'pack' && product.bundlePricing?.enabled ? 'pack' : 'single';
      if (product.designs?.length && !product.designs.includes(design) && !line.designMix) return fail(res, 400, 'Choose a valid product design.');
      if (product.colors?.length && !product.colors.includes(color)) return fail(res, 400, 'Choose a valid product colour.');
      if (product.sizes?.length && !product.sizes.includes(size)) return fail(res, 400, 'Choose a valid size.');
      let selection = '';
      const requiredMixSize = unitMode === 'pack' ? Number(product.bundlePricing.packSize) : (product.packSize || 0);
      if (requiredMixSize) {
        const mix = line.designMix && typeof line.designMix === 'object' ? line.designMix : {};
        const valid = Object.entries(mix).every(([key, count]) => product.designs?.includes(key) && Number.isInteger(Number(count)) && Number(count) >= 0);
        const total = Object.values(mix).reduce((sum, count) => sum + Number(count || 0), 0);
        if (product.designs?.length && (!valid || total !== requiredMixSize)) return fail(res, 400, 'Choose exactly ' + requiredMixSize + ' designs for this pack.');
        selection = Object.entries(mix).filter(([, count]) => Number(count) > 0).map(([key, count]) => key + ' × ' + count).join(', ');
      }
      const unitPrice = unitMode === 'pack' ? Number(product.bundlePricing.packPrice) : Number(product.price);
      if (!Number.isSafeInteger(unitPrice) || unitPrice < 1) return fail(res, 400, 'This product has an invalid price.');
      const variant = [unitMode === 'pack' ? 'Pack of ' + product.bundlePricing.packSize : '', design, color, size, selection].filter(Boolean).join(' · ');
      subtotal += unitPrice * quantity;
      const stockUnits = quantity * (unitMode === 'pack' ? Number(product.bundlePricing.packSize) : (Number(product.packSize) || 1));
      if (product.inventoryTracked) stockBySku.set(product.sku, (stockBySku.get(product.sku) || 0) + stockUnits);
      snapshots.push({ itemId:product.sku, name:product.name, sku:product.sku, variant, quantity, price:unitPrice, taxRate:0, image:product.image });
      metadataItems.push({ sku:product.sku, design, color, size, designMix:line.designMix || null, unitMode, quantity, unitPrice });
    }
    for (const [sku, required] of stockBySku.entries()) {
      const product = products.find((entry) => entry.sku === sku);
      if (Number(product?.stockQuantity) < required) return fail(res, 409, 'There is not enough stock available for ' + (product?.name || sku) + '.');
      reservedLines.push({ sku, quantity: required, inventoryTracked: true });
    }
    if (!Number.isFinite(subtotal) || subtotal < 1) return fail(res, 400, 'The order total is invalid.');
    const inventoryResult = await reserveInventory(reservedLines);
    if (!inventoryResult.success) {
      reservedLines = [];
      return fail(res, 409, 'Stock changed while you were checking out. Please refresh your bag and try again.');
    }
    reservedLines = inventoryResult.reserved;
    const order = new MerchOrder({
      sessionId:crypto.randomUUID(), user:req.user._id, items:snapshots, currency:'INR',
      subtotal, tax:0, shipping:0, total:subtotal, shippingAddress:address,
      status:'created', source:'hornbill-festival-merch',
      metadata:{
        catalogVersion:3, selections:metadataItems, pricesIncludeGst:true, freeShippingIndia:true,
        stockReservation: reservedLines.length ? { status:'reserved', lines:reservedLines, expiresAt:new Date(Date.now()+STOCK_RESERVATION_TTL_MS) } : null,
      },
      payment:{ amount:subtotal * 100, currency:'INR', status:'created', gateway:'razorpay' }
    });
    const gatewayOrder = await razorpay().orders.create({
      amount:Math.round(subtotal * 100), currency:'INR', receipt:String(order._id),
      notes:{ merchOrderId:String(order._id), source:'hornbill-festival-merch' }
    });
    order.payment.gatewayOrderId = gatewayOrder.id;
    await order.save();
    return res.status(201).json({ success:true, data:{ orderId:String(order._id), razorpayOrderId:gatewayOrder.id, amount:gatewayOrder.amount, currency:gatewayOrder.currency, keyId:process.env.RAZORPAY_KEY_ID } });
  } catch (error) {
    if (reservedLines.length) {
      try { await releaseInventory(reservedLines); } catch (releaseError) { console.error('[Hornbill merch stock rollback failed]', releaseError.message); }
    }
    console.error('[Hornbill Festival Merch] create order failed:', error.message);
    return res.status(500).json({ success:false, message:'Could not start checkout. Please try again.' });
  }
};
