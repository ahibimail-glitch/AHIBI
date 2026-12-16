const mongoose = require('mongoose');
const Event = require('../models/Event');
const Organizer = require('../models/Organizer');
const Admin = require('../models/Admin');

module.exports = async function seedNoelChristmasWonderland() {
  const marker = mongoose.connection.collection('applicationseeds');
  const key = 'noel-christmas-wonderland-2026';
  if (await marker.findOne({ _id: key })) return;
  const existing = await Event.findOne({ slug: key }).select('_id');
  if (!existing) {
    const organizer = await Organizer.findOne({ $or: [{ name: /sovima sports club/i }, { companyName: /sovima sports club/i }] }).select('_id');
    const admin = await Admin.findOne().sort({ _id: 1 }).select('_id');
    if (!admin) throw new Error('An admin account is required to publish the event.');
    const dates = Array.from({ length: 8 }, (_, i) => new Date(Date.UTC(2026, 11, 17 + i)));
    await Event.findOneAndUpdate({ slug: key }, { $setOnInsert: {
      title: 'Noel Christmas Wonderland',
      slug: key,
      description: 'Experience the magic of Christmas at Noel Christmas Wonderland. Explore multiple stalls and live artist performances, from 4 PM onwards each day. Organized by Sovima Sports Club.',
      banner: '/noel/desktop.webp',
      coverImage: '/noel/desktop.webp',
      mobileBanner: '/noel/mobile.webp',
      organizer: organizer?._id || admin._id,
      organizerInfo: { ...(organizer && { id: organizer._id }), name: 'Sovima Sports Club' },
      createdBy: admin._id,
      startDate: new Date('2026-12-17T16:00:00+05:30'),
      endDate: new Date('2026-12-24T23:59:59+05:30'),
      activeDates: dates,
      allowMultipleDates: true,
      category: 'Other',
      location: { address: 'Nagaland Olympic Office, Sovima', city: 'Sovima', state: 'Nagaland', country: 'India' },
      ticketTypes: [{ name: 'Festival Entry', description: 'One person, one selected day.', price: 100, basePrice: 100, quantity: 0, unlimited: true, sold: 0, capacity: 1 }],
      convenience: { percentage: 0, fixedAmount: 0, includeGst: false },
      status: 'approved', approvalStatus: 'approved', isPublic: true, isFeatured: true,
      approvedBy: admin._id, approvedAt: new Date(), totalTickets: 0, ticketsSold: 0,
    } }, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true });
  }
  await marker.updateOne({ _id: key }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true });
};
