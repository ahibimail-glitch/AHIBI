const Catalog = require('../models/HornbillFestivalMerchCatalog');
const defaults = require('../../client/public/hornbill-merch/catalog.json');

const KEY = 'hornbill-festival-2026';

function defaultCatalog() {
  const products = (defaults.products || []).map((product, index) => ({
    ...product,
    active: true,
    available: true,
    featured: index < 4,
    displayOrder: index,
    inventoryTracked: false,
    stockQuantity: null,
    images: product.images || [product.image].filter(Boolean),
  }));
  const categories = Array.from(new Set(products.map((product) => String(product.category || '').trim()).filter(Boolean)));
  return {
    currency: 'INR',
    pricesIncludeGst: Boolean(defaults.pricesIncludeGst),
    freeShippingIndia: Boolean(defaults.freeShippingIndia),
    categories,
    categoryShowcase: {},
    products,
    updatedAt: null,
  };
}

async function getCatalog({ includeHidden = false } = {}) {
  const saved = await Catalog.findOne({ key: KEY }).lean();
  const fallback = defaultCatalog();
  const source = saved ? {
    ...fallback,
    categories: Array.isArray(saved.categories) ? saved.categories : fallback.categories,
    categoryShowcase: saved.categoryShowcase && typeof saved.categoryShowcase === 'object' ? saved.categoryShowcase : {},
    products: Array.isArray(saved.products) ? saved.products : fallback.products,
    updatedAt: saved.updatedAt || null,
  } : fallback;
  const products = source.products
    .filter((product) => product && (includeHidden || (product.active !== false && product.available !== false)))
    .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));
  return { ...source, products };
}

async function saveCatalog({ categories, categoryShowcase = {}, products, managerId }) {
  const saved = await Catalog.findOneAndUpdate(
    { key: KEY },
    { $set: { categories, categoryShowcase, products, updatedBy: managerId || null } },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  ).lean();
  return {
    categories: saved.categories || [],
    categoryShowcase: saved.categoryShowcase || {},
    products: (saved.products || []).sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)),
    updatedAt: saved.updatedAt || null,
  };
}

async function changeInventory(sku, delta) {
  const quantity = Math.abs(Number(delta));
  if (!Number.isInteger(quantity) || quantity < 1) return false;
  const elementMatch = { sku, inventoryTracked: true };
  if (delta < 0) elementMatch.stockQuantity = { $gte: quantity };
  const result = await Catalog.updateOne(
    { key: KEY, products: { $elemMatch: elementMatch } },
    { $inc: { 'products.$[product].stockQuantity': delta }, $set: { updatedAt: new Date() } },
    { arrayFilters: [{ 'product.sku': sku, 'product.inventoryTracked': true }] }
  );
  return result.modifiedCount > 0;
}

async function reserveInventory(lines) {
  const reserved = [];
  for (const line of lines || []) {
    if (!line.inventoryTracked) continue;
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || !(await changeInventory(line.sku, -quantity))) {
      await releaseInventory(reserved);
      return { success: false, reserved: [] };
    }
    reserved.push({ sku: line.sku, quantity });
  }
  return { success: true, reserved };
}

async function releaseInventory(lines) {
  for (const line of lines || []) await changeInventory(line.sku, Number(line.quantity));
}

module.exports = { getCatalog, saveCatalog, changeInventory, reserveInventory, releaseInventory };
