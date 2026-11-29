const crypto = require('crypto');
const Razorpay = require('razorpay');
const MerchOrder = require('../models/ArtistMerch');
const { getCatalog } = require('../services/hornbillFestivalMerchCatalog');

let razorpayClient;
function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new Error('Razorpay is not configured');
  if (!razorpayClient) razorpayClient = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
  return razorpayClient;
}
const clean = value => String(value || '').trim();
const fail = (res, status, message) => res.status(status).json({ success:false, message });

exports.getCatalog = async (req, res) => {
  const catalog = await getCatalog();
  res.json({ success:true, data:catalog });
};

exports.createOrder = async (req, res) => {
  try {
    const { items = [], shippingAddress = {} } = req.body || {};
    if (!Array.isArray(items) || !items.length || items.length > 30) return fail(res, 400, 'Add at least one item to your bag.');
    const address = {
      fullName: clean(shippingAddress.fullName), phone: clean(shippingAddress.phone),
      addressLine1: clean(shippingAddress.addressLine1), addressLine2: clean(shippingAddress.addressLine2),
      city: clean(shippingAddress.city), state: clean(shippingAddress.state),
      postalCode: clean(shippingAddress.postalCode), country: clean(shippingAddress.country) || 'India',
      email: clean(req.user?.email)
    };
    if (!address.fullName || !/^\+?[0-9]{10,15}$/.test(address.phone) || !address.addressLine1 || !address.city || !address.state || !address.postalCode || address.country.toLowerCase() !== 'india') return fail(res, 400, 'Enter a complete Indian delivery address and valid phone number.');

    const catalog = await getCatalog();
    const products = catalog.products;
    let subtotal = 0;
    const snapshots = [];
    const metadataItems = [];
    for (const line of items) {
      const product = products.find(entry => entry.sku === clean(line.sku));
      const quantity = Number(line.quantity);
      if (!product || product.active === false || product.available === false || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) return fail(res, 400, 'One or more items are invalid.');
      const design = clean(line.design);
      const color = clean(line.color);
      const size = clean(line.size);
      if (product.designs?.length && !product.designs.includes(design)) return fail(res, 400, 'Choose a valid product design.');
      if (product.colors?.length && !product.colors.includes(color)) return fail(res, 400, 'Choose a valid product colour.');
      if (product.sizes?.length && !product.sizes.includes(size)) return fail(res, 400, 'Choose a valid size.');
      let selection = '';
      if (product.packSize) {
        const mix = line.designMix && typeof line.designMix === 'object' ? line.designMix : {};
        const valid = Object.entries(mix).every(([key, count]) => product.designs.includes(key) && Number.isInteger(Number(count)) && Number(count) >= 0);
        const total = Object.values(mix).reduce((sum, count) => sum + Number(count || 0), 0);
        if (!valid || total !== product.packSize) return fail(res, 400, 'Choose exactly ' + product.packSize + ' designs for each pack.');
        selection = Object.entries(mix).filter(([, count]) => Number(count) > 0).map(([key, count]) => key + ' × ' + count).join(', ');
      }
      const variant = [design, color, size, selection].filter(Boolean).join(' · ');
      subtotal += product.price * quantity;
      snapshots.push({ itemId:product.sku, name:product.name, sku:product.sku, variant, quantity, price:product.price, taxRate:0, image:product.image });
      metadataItems.push({ sku:product.sku, design, color, size, designMix:line.designMix || null, quantity });
    }
    if (!Number.isFinite(subtotal) || subtotal < 1) return fail(res, 400, 'The order total is invalid.');
    const order = new MerchOrder({
      sessionId:crypto.randomUUID(), user:req.user._id, items:snapshots, currency:'INR',
      subtotal, tax:0, shipping:0, total:subtotal, shippingAddress:address,
      status:'created', source:'hornbill-festival-merch',
      metadata:{ catalogVersion:2, selections:metadataItems, pricesIncludeGst:true, freeShippingIndia:true },
      payment:{ amount:subtotal * 100, currency:'INR', status:'created', gateway:'razorpay' }
    });
    const gatewayOrder = await razorpay().orders.create({
      amount:Math.round(subtotal * 100), currency:'INR', receipt:String(order._id),
      notes:{ merchOrderId:String(order._id), source:'hornbill-festival-merch' }
    });
    order.payment.gatewayOrderId = gatewayOrder.id;
    await order.save();
    res.status(201).json({ success:true, data:{ orderId:String(order._id), razorpayOrderId:gatewayOrder.id, amount:gatewayOrder.amount, currency:gatewayOrder.currency, keyId:process.env.RAZORPAY_KEY_ID } });
  } catch (error) {
    console.error('[Hornbill Festival Merch] create order failed:', error.message);
    res.status(500).json({ success:false, message:'Could not start checkout. Please try again.' });
  }
};
