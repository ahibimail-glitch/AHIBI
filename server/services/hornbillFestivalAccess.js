const FESTIVAL_DATES = {
  day: Array.from({ length: 10 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`),
  music: Array.from({ length: 9 }, (_, index) => `2026-12-${String(index + 2).padStart(2, '0')}`),
};

function festivalKind(event) {
  const label = `${event?.title || ''} ${event?.slug || ''}`.toLowerCase();
  if (!label.includes('hornbill') || !label.includes('2026') && !String(event?.startDate || '').startsWith('2026-')) return null;
  if (label.includes('music')) return 'music';
  if (label.includes('festival')) return 'day';
  return null;
}

function festivalDates(event) {
  const kind = festivalKind(event);
  return kind ? FESTIVAL_DATES[kind] : [];
}

function dateKey(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Date(date.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

module.exports = { festivalKind, festivalDates, dateKey };
