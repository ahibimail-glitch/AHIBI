const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Manager = require('../models/HornbillFestivalMerchManager');
const { getCatalog, saveCatalog } = require('../services/hornbillFestivalMerchCatalog');
const MerchOrder = require('../models/ArtistMerch');
const { uploadPhoto } = require('../utils/cloudinary');

const clean = (value, max = 500) => String(value ?? '').trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const stringList = (value, maxCount = 50, maxLength = 100) => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => clean(item, maxLength)).filter(Boolean))].slice(0, maxCount);
};
const safeImage = (value) => {
  const image = clean(value, 1000);
  return (image.startsWith('/') && !image.startsWith('//')) || /^https:\/\//i.test(image);
};

exports.loginManager = async (req, res) => {
  const username = clean(req.body?.username, 64).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || !password) return fail(res, 400, 'Enter your username and password.');
  try {
    const manager = await Manager.findOne({ username }).select('+passwordHash');
    if (!manager || !manager.active || !(await bcrypt.compare(password, manager.passwordHash))) {
      return fail(res, 401, 'Invalid username or password.');
    }
    manager.lastLoginAt = new Date();
    await manager.save();
    const token = jwt.sign(
      { id: String(manager._id), role: 'hornbill_merch_manager', tokenVersion: Number(manager.tokenVersion || 0) },
      process.env.JWT_SECRET,
      { expiresIn: '12h' }
    );
    return res.json({ success: true, data: { token, manager: { id: String(manager._id), username: manager.username } } });
  } catch (error) {
    console.error('[Hornbill merch manager login]', error.message);
    return fail(res, 500, 'Unable to sign in right now.');
  }
};

exports.listManagers = async (_req, res) => {
  try {
    const managers = await Manager.find().select('username active lastLoginAt createdAt').sort({ createdAt: -1 }).lean();
    return res.json({ success: true, data: managers });
  } catch (error) {
    console.error('[Hornbill merch manager list]', error.message);
    return fail(res, 500, 'Could not load merch accounts.');
  }
};

exports.createManager = async (req, res) => {
  const username = clean(req.body?.username, 64).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) return fail(res, 400, 'Username must be 3–32 characters: letters, numbers, dot, underscore, or hyphen.');
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) return fail(res, 400, 'Password must be at least 12 characters and no more than 72 bytes.');
  try {
    if (await Manager.exists({ username })) return fail(res, 409, 'That username is already in use.');
    const manager = await Manager.create({ username, passwordHash: await bcrypt.hash(password, 12) });
    return res.status(201).json({
      success: true,
      data: { id: String(manager._id), username: manager.username, active: manager.active, createdAt: manager.createdAt },
    });
  } catch (error) {
    if (error.code === 11000) return fail(res, 409, 'That username is already in use.');
    console.error('[Hornbill merch manager create]', error.message);
    return fail(res, 500, 'Could not create the merch account.');
  }
};

exports.updateManager = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 400, 'Invalid merch account.');
  const updates = {};
  if (typeof req.body?.active === 'boolean') updates.active = req.body.active;
  if (req.body?.password !== undefined) {
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) return fail(res, 400, 'Password must be at least 12 characters and no more than 72 bytes.');
    updates.passwordHash = await bcrypt.hash(password, 12);
  }
  if (!Object.keys(updates).length) return fail(res, 400, 'No account changes were provided.');
  try {
    const manager = await Manager.findById(req.params.id).select('+passwordHash');
    if (!manager) return fail(res, 404, 'Merch account not found.');
    Object.assign(manager, updates);
    manager.tokenVersion = Number(manager.tokenVersion || 0) + 1;
    await manager.save();
    return res.json({ success: true, data: { id: String(manager._id), username: manager.username, active: manager.active } });
  } catch (error) {
    console.error('[Hornbill merch manager update]', error.message);
    return fail(res, 500, 'Could not update the merch account.');
  }
};

exports.getCatalog = async (_req, res) => {
  try {
    const catalog = await getCatalog({ includeHidden: true });
    return res.json({ success: true, data: catalog });
  } catch (error) {
    console.error('[Hornbill merch admin catalog read]', error.message);
    return fail(res, 500, 'Could not load the catalogue.');
  }
};

exports.saveCatalog = async (req, res) => {
  const categories = stringList(req.body?.categories, 40, 50);
  const inputProducts = req.body?.products;
  if (!categories.length) return fail(res, 400, 'Add at least one product category.');
  if (!Array.isArray(inputProducts) || inputProducts.length > 300) return fail(res, 400, 'Product list is invalid.');
  const categorySet = new Set(categories.map((category) => category.toLowerCase()));
  const rawShowcase = req.body?.categoryShowcase && typeof req.body.categoryShowcase === 'object' ? req.body.categoryShowcase : {};
  const categoryShowcase = {};
  for (const [name, urls] of Object.entries(rawShowcase).slice(0, 40)) {
    const category = clean(name, 50);
    if (!categorySet.has(category.toLowerCase())) continue;
    const images = stringList(urls, 30, 1000);
    if (images.some((url) => !safeImage(url))) return fail(res, 400, 'Use secure image URLs for category showcases.');
    categoryShowcase[category] = images;
  }
  const seenSkus = new Set();
  const products = [];
  for (let index = 0; index < inputProducts.length; index += 1) {
    const input = inputProducts[index] || {};
    const sku = clean(input.sku, 48).toUpperCase();
    const name = clean(input.name, 120);
    const category = clean(input.category, 50);
    const price = Number(input.price);
    if (!/^[A-Z0-9][A-Z0-9._-]{1,47}$/.test(sku)) return fail(res, 400, 'Each product needs a valid, unique SKU.');
    if (seenSkus.has(sku)) return fail(res, 400, 'Duplicate SKU: ' + sku);
    seenSkus.add(sku);
    if (!name) return fail(res, 400, 'Every product needs a name.');
    if (!categorySet.has(category.toLowerCase())) return fail(res, 400, 'Choose a category for ' + name + '.');
    if (!Number.isSafeInteger(price) || price < 1 || price > 5000000) return fail(res, 400, 'Enter a valid whole-number INR price for ' + name + '.');
    const images = stringList(input.images, 30, 1000);
    const primaryImage = clean(input.image, 1000) || images[0] || '';
    const normalizedImages = stringList([primaryImage, ...images], 30, 1000);
    if (!safeImage(primaryImage) || normalizedImages.some((url) => !safeImage(url))) return fail(res, 400, 'Use a secure image URL or an Ahibi relative image path for ' + name + '.');
    const packSize = input.packSize === '' || input.packSize == null ? null : Number(input.packSize);
    const designs = stringList(input.designs, 60, 100);
    if (packSize !== null && (!Number.isInteger(packSize) || packSize < 1 || packSize > 100)) return fail(res, 400, 'Pack size must be between 1 and 100.');
    if (packSize !== null && designs.length === 0) return fail(res, 400, 'Add the available designs for a configurable pack.');
    const inventoryTracked = input.inventoryTracked === true;
    const stockQuantity = inventoryTracked ? Number(input.stockQuantity) : null;
    if (inventoryTracked && (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 1000000)) {
      return fail(res, 400, 'Enter a whole-number stock quantity between 0 and 1,000,000.');
    }
    const rawBundle = input.bundlePricing && typeof input.bundlePricing === 'object' ? input.bundlePricing : {};
    const bundlePricing = {
      enabled: rawBundle.enabled === true,
      packSize: rawBundle.enabled ? Number(rawBundle.packSize) : null,
      packPrice: rawBundle.enabled ? Number(rawBundle.packPrice) : null,
    };
    if (bundlePricing.enabled) {
      if (!Number.isInteger(bundlePricing.packSize) || bundlePricing.packSize < 2 || bundlePricing.packSize > 100) return fail(res, 400, 'Bundle size must be between 2 and 100.');
      if (!Number.isSafeInteger(bundlePricing.packPrice) || bundlePricing.packPrice < 1 || bundlePricing.packPrice >= price * bundlePricing.packSize) {
        return fail(res, 400, 'Bundle price must be positive and lower than the single-item total.');
      }
    }
    const sizeChartUrl = clean(input.sizeChartUrl, 1000);
    if (sizeChartUrl && !safeImage(sizeChartUrl)) return fail(res, 400, 'Use a secure size-chart URL.');
    const rawChart = input.sizeChart && typeof input.sizeChart === 'object' && !Array.isArray(input.sizeChart) ? input.sizeChart : {};
    const sizeChart = {};
    for (const [label, values] of Object.entries(rawChart).slice(0, 20)) {
      if (!Array.isArray(values)) return fail(res, 400, 'Size guide rows must be arrays of measurements.');
      sizeChart[clean(label, 60)] = values.slice(0, 12).map((value) => clean(value, 24));
    }
    const rawMockups = Array.isArray(input.variantMockups) ? input.variantMockups.slice(0, 80) : [];
    const variantMockups = [];
    for (const mockup of rawMockups) {
      const color = clean(mockup?.color, 60);
      const design = clean(mockup?.design, 100);
      const mockupImages = stringList(mockup?.images, 30, 1000);
      if (!color && !design) continue;
      if (mockupImages.some((url) => !safeImage(url))) return fail(res, 400, 'Use secure URLs for every design and colour mockup.');
      variantMockups.push({ color, design, images: mockupImages });
    }
    products.push({
      id: clean(input.id || sku, 48),
      sku,
      name,
      category,
      price,
      image: primaryImage,
      images: normalizedImages,
      description: clean(input.description, 2000),
      details: stringList(input.details, 30, 180),
      material: clean(input.material, 120),
      gsm: clean(input.gsm, 80),
      fitType: clean(input.fitType, 100),
      colors: stringList(input.colors, 40, 60),
      sizes: stringList(input.sizes, 40, 40),
      designs,
      variantMockups,
      sizeChart,
      sizeChartUrl,
      packSize,
      packLabel: clean(input.packLabel, 120),
      bundlePricing,
      inventoryTracked,
      stockQuantity,
      active: input.active !== false,
      available: input.available !== false,
      featured: input.featured === true,
      displayOrder: Number.isFinite(Number(input.displayOrder)) ? Math.max(0, Math.min(10000, Math.trunc(Number(input.displayOrder)))) : index,
    });
  }
  try {
    const saved = await saveCatalog({ categories, categoryShowcase, products, managerId: req.merchManager._id });
    return res.json({ success: true, data: saved });
  } catch (error) {
    console.error('[Hornbill merch catalog save]', error.message);
    return fail(res, 500, 'Could not save the catalogue. Please try again.');
  }
};

exports.getManagerOrders = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
    const status = clean(req.query.status, 32);
    const search = clean(req.query.search, 100);
    const query = { source: 'hornbill-festival-merch' };
    if (status && status !== 'all') query.shippingStatus = status;
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { sessionId: { $regex: escaped, $options: 'i' } },
        { awbNumber: { $regex: escaped, $options: 'i' } },
        { 'shippingAddress.fullName': { $regex: escaped, $options: 'i' } },
        { 'shippingAddress.phone': { $regex: escaped, $options: 'i' } },
      ];
    }
    const [orders, total] = await Promise.all([
      MerchOrder.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
        .select('sessionId createdAt items total currency status shippingStatus courierName awbNumber trackingUrl shippingRemarks shippedAt deliveredAt shippingAddress.fullName shippingAddress.phone shippingAddress.email shippingAddress.city shippingAddress.state shippingAddress.postalCode')
        .lean(),
      MerchOrder.countDocuments(query),
    ]);
    return res.json({ success: true, data: { orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
  } catch (error) {
    console.error('[Hornbill merch manager orders]', error.message);
    return fail(res, 500, 'Could not load merch orders.');
  }
};

exports.updateManagerOrderTracking = async (req, res) => {
  const statusValues = ['confirmed', 'processing', 'packed', 'shipped', 'in_transit', 'out_for_delivery', 'delivered', 'returned', 'cancelled'];
  const { orderId } = req.params;
  if (!mongoose.isValidObjectId(orderId)) return fail(res, 400, 'Invalid order.');
  const body = req.body || {};
  if (body.shippingStatus !== undefined && !statusValues.includes(body.shippingStatus)) return fail(res, 400, 'Choose a valid shipping status.');
  const trackingUrl = clean(body.trackingUrl, 1000);
  if (trackingUrl && !/^https:\/\//i.test(trackingUrl)) return fail(res, 400, 'Tracking links must start with https://.');
  try {
    const order = await MerchOrder.findOne({ _id: orderId, source: 'hornbill-festival-merch' });
    if (!order) return fail(res, 404, 'Hornbill merch order not found.');
    if (body.shippingStatus !== undefined) {
      order.shippingStatus = body.shippingStatus;
      if (body.shippingStatus === 'shipped' && !order.shippedAt) order.shippedAt = new Date();
      if (body.shippingStatus === 'delivered' && !order.deliveredAt) order.deliveredAt = new Date();
      if (body.shippingStatus === 'shipped' && order.status === 'paid') order.status = 'shipped';
      if (body.shippingStatus === 'delivered') order.status = 'delivered';
    }
    if (body.courierName !== undefined) order.courierName = clean(body.courierName, 100);
    if (body.awbNumber !== undefined) order.awbNumber = clean(body.awbNumber, 100);
    if (body.trackingUrl !== undefined) order.trackingUrl = trackingUrl;
    if (body.shippingRemarks !== undefined) order.shippingRemarks = clean(body.shippingRemarks, 2000);
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: order.shippingStatus || 'confirmed',
      remarks: body.shippingRemarks !== undefined ? clean(body.shippingRemarks, 2000) : '',
      updatedAt: new Date(),
    });
    await order.save();
    return res.json({ success: true, message: 'Tracking details saved.', data: { id: String(order._id), shippingStatus: order.shippingStatus } });
  } catch (error) {
    console.error('[Hornbill merch tracking update]', error.message);
    return fail(res, 500, 'Could not save tracking details.');
  }
};

exports.uploadImage = async (req, res) => {
  if (!req.file) return fail(res, 400, 'Choose an image to upload.');
  try {
    const result = await uploadPhoto(req.file, 'ahibi/hornbill-merch/products', {
      context: { description: 'Hornbill Festival merch product image' },
    });
    return res.status(201).json({ success: true, data: { url: result.secure_url, publicId: result.public_id } });
  } catch (error) {
    console.error('[Hornbill merch image upload]', error.message);
    return fail(res, 500, 'Image upload failed. Please try again.');
  }
};
