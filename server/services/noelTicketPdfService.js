const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { dateKey } = require('./hornbillFestivalAccess');

const { NOEL_ID, NOEL_SLUG, isNoelEvent } = require('./noelTicketRules');
function noelQrPayload(booking, eventId) {
  return {
    bookingId: String(booking._id),
    eventId: String(eventId),
    ...(booking.ticketQrToken && { ticketToken: booking.ticketQrToken }),
  };
}
function formatVisitDate(value) {
  const key = dateKey(value);
  if (!key) throw new Error('Ticket visit date is missing.');
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(key + 'T12:00:00Z'));
}
async function createNoelTicketsPdf(bookings, event) {
  if (!bookings.length) throw new Error('No active tickets found.');
  const dates = [...new Set(bookings.map(b => dateKey(b.selectedDate)).filter(Boolean))].sort();
  const images = await Promise.all(bookings.map(b => {
    if (!dateKey(b.selectedDate)) throw new Error('Ticket visit date is missing.');
    return QRCode.toBuffer(JSON.stringify(noelQrPayload(b, event._id)), {
      type: 'png', errorCorrectionLevel: 'M', margin: 4, width: 512,
      color: { dark: '#000000', light: '#ffffff' },
    });
  }));
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, autoFirstPage: false });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      bookings.forEach((booking, index) => {
        doc.addPage();
        const w = doc.page.width;
        doc.rect(0, 0, w, 118).fill('#123c34');
        doc.fillColor('#f5d78e').font('Helvetica-Bold').fontSize(11).text('AHIBI  /  FESTIVAL ENTRY', 48, 26);
        doc.fillColor('#ffffff').fontSize(25).text(event.title, 48, 49, { width: w - 96 });
        doc.fillColor('#183b35').font('Helvetica-Bold').fontSize(17).text(formatVisitDate(booking.selectedDate), 48, 140, { align: 'center', width: w - 96 });
        doc.font('Helvetica').fontSize(11).fillColor('#47574e').text('From 4:00 PM IST  |  Nagaland Olympic Office, Sovima', 48, 169, { align: 'center', width: w - 96 });
        doc.roundedRect((w - 260) / 2, 205, 260, 260, 8).fill('#ffffff');
        doc.image(images[index], (w - 240) / 2, 215, { width: 240, height: 240 });
        doc.fillColor('#183b35').font('Helvetica-Bold').fontSize(14).text('Present this QR at the entrance', 48, 478, { align: 'center', width: w - 96 });
        doc.font('Helvetica').fontSize(11).fillColor('#47574e').text(`Ticket ${index + 1} of ${bookings.length} in this download  |  ${booking.ticketType || 'Festival Entry'}`, 48, 504, { align: 'center', width: w - 96 });
        doc.text(`Booking ID: ${booking._id}`, 48, 527, { align: 'center', width: w - 96 });
        doc.moveTo(48, 562).lineTo(w - 48, 562).strokeColor('#d8ddd6').stroke();
        doc.font('Helvetica-Bold').fontSize(11).text('Dates in this download', 48, 580);
        doc.font('Helvetica').fontSize(10).text(dates.map(d => formatVisitDate(d)).join('  •  '), 48, 600, { width: w - 96 });
        doc.fontSize(9).fillColor('#65736b').text('This QR is valid for the date shown above. Keep it private and use it for one entry.', 48, 672, { width: w - 96 });
      });
      doc.end();
    } catch (error) { reject(error); }
  });
}
module.exports = { NOEL_ID, NOEL_SLUG, isNoelEvent, noelQrPayload, formatVisitDate, createNoelTicketsPdf };
