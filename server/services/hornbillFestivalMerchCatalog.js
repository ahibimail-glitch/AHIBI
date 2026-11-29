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
  }));
  const categories = Array.from(new Set(products.map((product) => String(product.category || '').trim()).filter(Boolean)));
  return {
    currency: 'INR',
    pricesIncludeGst: Boolean(defaults.pricesIncludeGst),
    freeShippingIndia: Boolean(defaults.freeShippingIndia),
    categories,
    products,
    updatedAt: null,
  };
}

async function getCatalog({ includeHidden = false } = {}) {
  const saved = await Catalog.findOne({ key: KEY }).lean();
  const source = saved ? {
    ...defaultCatalog(),
    categories: Array.isArray(saved.categories) ? saved.categories : defaultCatalog().categories,
    products: Array.isArray(saved.products) ? saved.products : defaultCatalog().products,
    updatedAt: saved.updatedAt || null,
  } : defaultCatalog();

  const products = source.products
    .filter((product) => product && (includeHidden || (product.active !== false && product.available !== false)))
    .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));

  return { ...source, products };
}

async function saveCatalog({ categories, products, managerId }) {
  const saved = await Catalog.findOneAndUpdate(
    { key: KEY },
    { $set: { categories, products, updatedBy: managerId || null } },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  ).lean();
  return {
    categories: saved.categories || [],
    products: (saved.products || []).sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)),
    updatedAt: saved.updatedAt || null,
  };
}

module.exports = { getCatalog, saveCatalog };
