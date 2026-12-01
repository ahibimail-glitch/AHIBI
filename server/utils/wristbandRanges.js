'use strict';

// Two batches overlap only when they share the same band color AND prefix and
// their inclusive serial ranges intersect. Different color or prefix never
// overlap, so an employee can be topped up with a fresh range without clashing
// with existing stock.
function rangesOverlap(existingBatches, { color, prefix, start, end } = {}) {
  const normalizedColor = String(color || '').trim().toUpperCase();
  const normalizedPrefix = String(prefix || '').trim();
  const start_ = Number(start);
  const end_ = Number(end);
  return (existingBatches || []).some((item) =>
    String(item.color).trim().toUpperCase() === normalizedColor &&
    String(item.prefix || '').trim() === normalizedPrefix &&
    start_ <= Number(item.endNumber) && end_ >= Number(item.startNumber)
  );
}

module.exports = { rangesOverlap };
