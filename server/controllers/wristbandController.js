const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Event = require('../models/Event');
const WristbandBatch = require('../models/WristbandBatch');
const WristbandAssignment = require('../models/WristbandAssignment');
const ScannerStaff = require('../models/ScannerStaff');
const { rangesOverlap } = require('../utils/wristbandRanges');
const { festivalDates, dateKey } = require('../services/hornbillFestivalAccess');

exports.listBatches = async (req, res) => {
  const { eventId } = req.params;
  if (!mongoose.isValidObjectId(eventId)) return res.status(400).json({ success: false, message: 'Valid event ID is required.' });
  try {
    const [event, batches] = await Promise.all([
      Event.findById(eventId).select('_id title slug startDate ticketTypes wristbandTrackingEnabled').lean(),
      WristbandBatch.find({ event: eventId }).populate({ path: 'assignedScannerStaff', select: 'username' }).sort({ createdAt: 1 }).lean(),
    ]);
    if (!event) return res.status(404).json({ success: false, message: 'Event not found.' });
    return res.json({ success: true, data: { event, batches, festivalDays: festivalDates(event) } });
  } catch (error) {
    console.error('Unable to list wristband stock:', error);
    return res.status(500).json({ success: false, message: 'Unable to load wristband stock.' });
  }
};

exports.createBatch = async (req, res) => {
  const { eventId } = req.params;
  const { ticketTypeId, color, prefix = '', startNumber, endNumber, assignedScannerStaff } = req.body || {};
  let { festivalDay } = req.body || {};
  if (!mongoose.isValidObjectId(eventId) || !mongoose.isValidObjectId(ticketTypeId)) {
    return res.status(400).json({ success: false, message: 'Valid event and ticket type IDs are required.' });
  }
  const start = Number(startNumber); const end = Number(endNumber);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end - start > 1000000) {
    return res.status(400).json({ success: false, message: 'Enter a valid serial range (maximum 1,000,001 bands per batch).' });
  }
  if (typeof color !== 'string' || !color.trim() || color.trim().length > 40 || typeof prefix !== 'string' || prefix.length > 24) {
    return res.status(400).json({ success: false, message: 'A band color and a prefix of up to 24 characters are required.' });
  }
  if (assignedScannerStaff && !mongoose.isValidObjectId(assignedScannerStaff)) {
    return res.status(400).json({ success: false, message: 'Select a valid scanner staff account for this range.' });
  }
  try {
    const session = await mongoose.startSession();
    let batch;
    try {
      await session.withTransaction(async () => {
        const event = await Event.findById(eventId).session(session);
        if (!event) throw Object.assign(new Error('Event not found.'), { status: 404 });
        const eventFestivalDays = festivalDates(event);
        if (eventFestivalDays.length) {
          festivalDay = festivalDay || eventFestivalDays[0];
          if (!eventFestivalDays.includes(dateKey(festivalDay))) throw Object.assign(new Error('Select a valid Hornbill festival day for this stock range.'), { status: 400 });
          festivalDay = dateKey(festivalDay);
        } else {
          festivalDay = undefined;
        }
        const ticketType = (event.ticketTypes || []).find((item) => String(item._id) === String(ticketTypeId));
        if (!ticketType) throw Object.assign(new Error('Ticket type does not belong to this event.'), { status: 400 });
        if (assignedScannerStaff) {
          const staff = await ScannerStaff.findOne({ _id: assignedScannerStaff, isActive: true }).session(session);
          const assignment = staff?.eventAssignments?.find((item) => String(item.event) === String(event._id));
          if (!staff || !assignment?.canIssueWristbands) {
            throw Object.assign(new Error('The selected staff member must be active and assigned wristband issuance for this event.'), { status: 409 });
          }
        }
        const normalizedColor = color.trim().toUpperCase();
        const normalizedPrefix = prefix.trim();
        const existingBatches = await WristbandBatch.find({ event: event._id }).select('color prefix startNumber endNumber festivalDay').session(session).lean();
        const overlapping = rangesOverlap(existingBatches, { color: normalizedColor, prefix: normalizedPrefix, start, end });
        if (overlapping) throw Object.assign(new Error('This color and prefix already has an overlapping serial range for the event.'), { status: 409 });
        [batch] = await WristbandBatch.create([{
          event: event._id, ticketTypeId: ticketType._id, ticketTypeName: ticketType.name,
          ...(festivalDay ? { festivalDay } : {}),
          color: normalizedColor, prefix: normalizedPrefix, startNumber: start, endNumber: end,
          nextNumber: start, createdBy: req.user._id,
          ...(assignedScannerStaff ? { assignedScannerStaff } : {}),
        }], { session });
        event.wristbandTrackingEnabled = true;
        await event.save({ session });
      });
    } finally { await session.endSession(); }
    return res.status(201).json({ success: true, data: batch });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    console.error('Unable to create wristband stock batch:', error);
    return res.status(500).json({ success: false, message: 'Unable to create wristband stock.' });
  }
};

exports.reassignBatch = async (req, res) => {
  const { eventId, batchId } = req.params;
  const assignedScannerStaff = String(req.body?.assignedScannerStaff || '').trim();
  if (!mongoose.isValidObjectId(eventId) || !mongoose.isValidObjectId(batchId)) {
    return res.status(400).json({ success: false, message: 'Valid event and stock range IDs are required.' });
  }
  if (assignedScannerStaff && !mongoose.isValidObjectId(assignedScannerStaff)) {
    return res.status(400).json({ success: false, message: 'Select a valid staff member.' });
  }

  let session;
  let updatedBatchId;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const batch = await WristbandBatch.findOne({ _id: batchId, event: eventId, active: true }).session(session);
      if (!batch) throw Object.assign(new Error('Active stock range not found for this event.'), { status: 404 });
      if (batch.nextNumber !== batch.startNumber) {
        throw Object.assign(new Error('This range already has issued bands and cannot be reassigned.'), { status: 409 });
      }
      const existingAssignments = await WristbandAssignment.countDocuments({ event: eventId, batch: batch._id }).session(session);
      if (existingAssignments > 0) {
        throw Object.assign(new Error('This range already has band assignments and cannot be reassigned.'), { status: 409 });
      }

      if (assignedScannerStaff) {
        const staff = await ScannerStaff.findOne({ _id: assignedScannerStaff, isActive: true }).session(session);
        const assignment = staff?.eventAssignments?.find((item) => String(item.event) === String(eventId));
        if (!staff || !assignment?.canIssueWristbands) {
          throw Object.assign(new Error('The selected staff member must be active and allowed to issue wristbands for this event.'), { status: 409 });
        }
      }

      const updated = await WristbandBatch.findOneAndUpdate(
        { _id: batch._id, event: eventId, active: true, nextNumber: batch.startNumber },
        { $set: { assignedScannerStaff: assignedScannerStaff || null } },
        { new: true, session }
      );
      if (!updated) throw Object.assign(new Error('The range changed while being reassigned. Refresh and try again.'), { status: 409 });
      updatedBatchId = updated._id;
    });
    const data = await WristbandBatch.findById(updatedBatchId)
      .populate({ path: 'assignedScannerStaff', select: 'username' })
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    console.error('Unable to reassign unused wristband stock:', error);
    return res.status(500).json({ success: false, message: 'Unable to reassign this stock range.' });
  } finally {
    if (session) await session.endSession();
  }
};

exports.getReport = async (req, res) => {
  const { eventId } = req.params;
  if (!mongoose.isValidObjectId(eventId)) return res.status(400).json({ success: false, message: 'Valid event ID is required.' });
  try {
    const event = await Event.findById(eventId).select('_id title slug startDate ticketTypes wristbandTrackingEnabled').lean();
    if (!event) return res.status(404).json({ success: false, message: 'Event not found.' });
    const festivalDayKeys = festivalDates(event);
    const sales = await Booking.aggregate([
      { $match: { event: new mongoose.Types.ObjectId(eventId), status: { $in: ['confirmed', 'checked-in'] }, paymentStatus: { $in: ['completed'] } } },
      { $group: { _id: { channel: { $ifNull: ['$bookingSource', 'online'] }, day: { $ifNull: ['$selectedDate', null] } }, bookings: { $sum: 1 }, tickets: { $sum: '$quantity' } } },
    ]);
    const bands = await WristbandAssignment.aggregate([
      { $match: { event: new mongoose.Types.ObjectId(eventId), status: 'issued' } },
      { $group: { _id: { day: '$festivalDay', channel: '$bookingSource', color: '$color', ticketType: '$ticketType' }, issued: { $sum: 1 } } },
    ]);
    const consumedCount = await WristbandAssignment.countDocuments({ event: eventId });
    const batches = await WristbandBatch.find({ event: eventId }).lean();
    const totalStock = batches.reduce((sum, item) => sum + Math.max(0, item.endNumber - item.startNumber + 1), 0);
    const issued = bands.reduce((sum, item) => sum + item.issued, 0);
    const ticketsSold = sales.reduce((sum, item) => sum + item.tickets, 0);
    const salesByDay = festivalDayKeys.map((day) => ({ day, bookings: 0, tickets: 0, bandsIssued: 0 }));
    sales.forEach((row) => {
      const day = dateKey(row._id.day);
      const target = salesByDay.find((item) => item.day === day);
      if (target) { target.bookings += row.bookings; target.tickets += row.tickets; }
    });
    const channel = { online: { bookings: 0, tickets: 0, bandsIssued: 0 }, 'on-spot': { bookings: 0, tickets: 0, bandsIssued: 0 } };
    sales.forEach((row) => { const key = row._id.channel === 'on-spot' ? 'on-spot' : 'online'; channel[key].bookings += row.bookings; channel[key].tickets += row.tickets; });
    bands.forEach((row) => { const key = row._id.channel === 'on-spot' ? 'on-spot' : 'online'; channel[key].bandsIssued += row.issued; const day = row._id.day || festivalDayKeys[0]; const target = salesByDay.find((item) => item.day === day); if (target) target.bandsIssued += row.issued; });
    return res.json({ success: true, data: { event, festivalDays: festivalDayKeys, salesByDay, salesByChannel: channel, ticketsSold, ticketsAwaitingBand: Math.max(0, ticketsSold - issued), totalStock, bandsIssued: issued, bandsConsumed: consumedCount, bandsRemaining: Math.max(0, totalStock - consumedCount), batches, bandsByColorAndType: bands } });
  } catch (error) {
    console.error('Unable to build wristband report:', error);
    return res.status(500).json({ success: false, message: 'Unable to load wristband report.' });
  }
};
