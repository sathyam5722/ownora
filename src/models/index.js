const { mongoose } = require('../db');
const { Schema, Types } = mongoose;
const ObjectId = Schema.Types.ObjectId;

const opts = { timestamps: true, toJSON: { virtuals: true, versionKey: false, transform: (_d, r) => { r.id = String(r._id); delete r._id; delete r.passwordHash; return r; } } };
const def = (name, fields, extra) => {
  const s = new Schema(fields, opts);
  if (extra) extra(s);
  return mongoose.models[name] || mongoose.model(name, s);
};
const timeline = [{ status: String, note: String, by: String, at: { type: Date, default: Date.now }, _id: false }];
const addressSchema = { name: String, phone: String, line1: String, line2: String, city: String, state: String, pincode: String };

const User = def('User', {
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user', 'business', 'technician', 'admin'], default: 'user' },
  status: { type: String, enum: ['active', 'suspended', 'deleted'], default: 'active' },
  plan: { type: String, enum: ['free', 'plus', 'family'], default: 'free' },
  city: String,
  addresses: [addressSchema],
  ecoCredits: { type: Number, default: 0 },
  prefs: { reminders: { type: Boolean, default: true }, marketing: { type: Boolean, default: false } },
  resetTokenHash: { type: String, select: false },
  resetExpires: { type: Date, select: false },
  lastLoginAt: Date,
});
const Session = def('Session', {
  user: { type: ObjectId, ref: 'User', index: true },
  tokenHash: { type: String, index: true },
  userAgent: String,
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
});

const Organization = def('Organization', {
  name: { type: String, required: true, trim: true },
  type: { type: String, enum: ['retailer', 'refurbisher', 'service', 'sme', 'manufacturer'], default: 'retailer' },
  gstin: String,
  city: String,
  owner: { type: ObjectId, ref: 'User', required: true },
  members: [{ user: { type: ObjectId, ref: 'User' }, role: { type: String, enum: ['owner', 'manager', 'staff'], default: 'staff' }, _id: false }],
  plan: { type: String, enum: ['starter', 'pro', 'enterprise'], default: 'starter' },
});

const Category = def('Category', {
  name: { type: String, required: true },
  slug: { type: String, required: true, unique: true },
  group: String,
  icon: String,
  image: String,
  sortOrder: { type: Number, default: 0 },
  warrantyMonths: { type: Number, default: 12 },
  lifeYears: { type: Number, default: 4 },
  checklist: [String],
  active: { type: Boolean, default: true },
});
const Brand = def('Brand', {
  name: { type: String, required: true },
  slug: { type: String, required: true, unique: true },
  country: String,
  website: String,
  supportUrl: String,
  supportPhone: String,
  color: { type: String, default: '#32D9AC' },
  logo: String,
  description: String,
  active: { type: Boolean, default: true },
});
const CatalogProduct = def('CatalogProduct', {
  brand: { type: ObjectId, ref: 'Brand', required: true, index: true },
  brandName: String,
  brandSlug: { type: String, index: true },
  category: { type: String, required: true, index: true },
  name: { type: String, required: true },
  slug: { type: String, required: true, unique: true },
  model: String,
  mrp: { type: Number, required: true, min: 0 },
  launchYear: Number,
  specs: { type: Map, of: String },
  warrantyMonths: { type: Number, default: 12 },
  tags: [String],
  image: String,
  imageCredit: String,
  description: String,
  buyback: { type: Boolean, default: true },
  active: { type: Boolean, default: true },
}, (s) => s.index({ name: 'text', brandName: 'text', model: 'text', tags: 'text' }));

const ProtectionPlan = def('ProtectionPlan', {
  name: { type: String, required: true },
  slug: { type: String, unique: true },
  forGroups: [String],
  months: { type: Number, required: true },
  pricePct: { type: Number, default: 8 },
  minPrice: { type: Number, default: 299 },
  coverage: [String],
  exclusions: [String],
  active: { type: Boolean, default: true },
});

const Product = def('Product', {
  owner: { type: ObjectId, ref: 'User', index: true, required: true },
  org: { type: ObjectId, ref: 'Organization', index: true },
  custodian: { type: ObjectId, ref: 'User' },
  custodianNote: String,
  catalog: { type: ObjectId, ref: 'CatalogProduct' },
  brand: { type: String, required: true, trim: true },
  name: { type: String, required: true, trim: true },
  model: String,
  category: { type: String, default: 'other' },
  serialNumber: { type: String, trim: true },
  imei: { type: String, trim: true },
  nickname: String,
  purchaseDate: Date,
  purchasePrice: { type: Number, min: 0 },
  retailer: String,
  invoiceNo: String,
  condition: { type: String, enum: ['new', 'like-new', 'good', 'fair', 'poor'], default: 'good' },
  status: { type: String, enum: ['active', 'lost', 'sold', 'recycled', 'retired'], default: 'active' },
  publicId: { type: String, unique: true, index: true },
  warranty: {
    months: Number, startDate: Date, endDate: Date, provider: String, terms: String,
    level: { type: String, enum: ['owner-reported', 'retailer-attested', 'technician-attested', 'issuer-confirmed'], default: 'owner-reported' },
  },
  extended: [{ plan: { type: ObjectId, ref: 'ProtectionPlan' }, name: String, startDate: Date, endDate: Date, price: Number, reference: String, _id: false }],
  visibility: { showModel: { type: Boolean, default: true }, showWarranty: { type: Boolean, default: true }, showServiceCount: { type: Boolean, default: false }, lostMessage: { type: Boolean, default: true } },
  ownership: [{ user: { type: ObjectId, ref: 'User' }, name: String, from: Date, to: Date, how: String, _id: false }],
  notes: String,
  reminderKeys: [String],
}, (s) => { s.index({ owner: 1, status: 1 }); s.index({ 'warranty.endDate': 1 }); s.index({ serialNumber: 1 }); });

const Tag = def('Tag', {
  publicId: { type: String, unique: true, required: true },
  code: { type: String, unique: true, required: true },
  product: { type: ObjectId, ref: 'Product', index: true },
  org: { type: ObjectId, ref: 'Organization' },
  batch: String,
  version: { type: Number, default: 1 },
  status: { type: String, enum: ['unassigned', 'active', 'revoked'], default: 'unassigned' },
  type: { type: String, enum: ['qr-sticker', 'nfc-card', 'keychain'], default: 'qr-sticker' },
  activatedAt: Date,
  scans: { type: Number, default: 0 },
});

const Document = def('Document', {
  product: { type: ObjectId, ref: 'Product', index: true, required: true },
  owner: { type: ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['invoice', 'warranty-card', 'manual', 'photo', 'service-report', 'other'], default: 'other' },
  originalName: String, mime: String, size: Number, storageKey: String,
  source: { type: String, default: 'owner-reported' },
});
const ServiceRecord = def('ServiceRecord', {
  product: { type: ObjectId, ref: 'Product', index: true, required: true },
  actor: { type: ObjectId, ref: 'User' },
  actorName: String,
  actorRole: String,
  kind: { type: String, enum: ['repair', 'maintenance', 'inspection', 'upgrade', 'battery', 'cleaning'], default: 'repair' },
  date: { type: Date, default: Date.now },
  title: { type: String, required: true },
  items: [{ description: String, type: { type: String, enum: ['parts', 'labour', 'other'], default: 'parts' }, cost: { type: Number, default: 0 }, _id: false }],
  total: { type: Number, default: 0 },
  provider: String,
  level: { type: String, default: 'owner-reported' },
  amendmentOf: { type: ObjectId, ref: 'ServiceRecord' },
  notes: String,
});
const Expense = def('Expense', {
  product: { type: ObjectId, ref: 'Product', index: true, required: true },
  owner: { type: ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['accessory', 'electricity', 'consumable', 'insurance', 'subscription', 'other'], default: 'other' },
  amount: { type: Number, required: true, min: 0 },
  date: { type: Date, default: Date.now },
  note: String,
});
const Transfer = def('Transfer', {
  product: { type: ObjectId, ref: 'Product', required: true, index: true },
  from: { type: ObjectId, ref: 'User', required: true },
  toEmail: { type: String, required: true, lowercase: true },
  to: { type: ObjectId, ref: 'User' },
  tokenHash: { type: String, index: true },
  status: { type: String, enum: ['pending', 'accepted', 'declined', 'cancelled', 'expired'], default: 'pending' },
  expiresAt: Date,
  scope: { invoice: { type: Boolean, default: false }, serviceHistory: { type: Boolean, default: true }, warranty: { type: Boolean, default: true } },
  kind: { type: String, enum: ['sale', 'gift', 'retail-handover', 'custody'], default: 'sale' },
  message: String,
  org: { type: ObjectId, ref: 'Organization' },
});

const ServiceCenter = def('ServiceCenter', {
  name: { type: String, required: true }, city: { type: String, index: true }, state: String, address: String, pincode: String,
  phone: String, email: String, brands: [String], categories: [String], hours: String, pickup: { type: Boolean, default: true }, onsite: { type: Boolean, default: false },
  lat: Number, lng: Number, active: { type: Boolean, default: true },
});
const ServiceRequest = def('ServiceRequest', {
  ticketNo: { type: String, unique: true },
  user: { type: ObjectId, ref: 'User', index: true, required: true },
  product: { type: ObjectId, ref: 'Product' },
  device: { brand: String, name: String, category: String, serialNumber: String },
  issueType: { type: String, default: 'other' },
  description: { type: String, required: true },
  mode: { type: String, enum: ['pickup', 'walk-in', 'onsite'], default: 'pickup' },
  center: { type: ObjectId, ref: 'ServiceCenter' },
  address: addressSchema,
  slot: Date,
  inWarranty: Boolean,
  status: { type: String, enum: ['requested', 'scheduled', 'picked-up', 'diagnosing', 'awaiting-approval', 'in-repair', 'ready', 'delivered', 'cancelled'], default: 'requested', index: true },
  estimate: Number,
  finalCost: Number,
  timeline,
});
const Claim = def('Claim', {
  ticketNo: { type: String, unique: true },
  user: { type: ObjectId, ref: 'User', index: true, required: true },
  product: { type: ObjectId, ref: 'Product', required: true },
  coverage: { type: String, enum: ['manufacturer', 'extended'], default: 'manufacturer' },
  issue: { type: String, required: true },
  details: String,
  status: { type: String, enum: ['submitted', 'under-review', 'approved', 'rejected', 'resolved', 'cancelled'], default: 'submitted', index: true },
  resolution: String,
  timeline,
});
const SellRequest = def('SellRequest', {
  ticketNo: { type: String, unique: true },
  user: { type: ObjectId, ref: 'User', index: true, required: true },
  catalog: { type: ObjectId, ref: 'CatalogProduct' },
  device: { brand: String, name: String, category: String, variant: String, year: Number },
  answers: { type: Map, of: String },
  quote: { type: Number, required: true },
  quoteLow: Number, quoteHigh: Number,
  finalAmount: Number,
  address: addressSchema,
  slot: Date,
  payout: { method: { type: String, enum: ['upi', 'bank'], default: 'upi' }, upi: String },
  status: { type: String, enum: ['requested', 'pickup-scheduled', 'picked-up', 'verified', 'paid', 'rejected', 'cancelled'], default: 'requested', index: true },
  timeline,
});
const RefurbListing = def('RefurbListing', {
  sku: { type: String, unique: true },
  catalog: { type: ObjectId, ref: 'CatalogProduct' },
  title: { type: String, required: true },
  slug: { type: String, unique: true },
  brand: String, category: String, grade: { type: String, enum: ['superb', 'good', 'fair'], default: 'good' },
  price: { type: Number, required: true, min: 0 }, mrp: Number,
  storage: String, ram: String, color: String, batteryHealth: Number,
  warrantyMonths: { type: Number, default: 6 }, stock: { type: Number, default: 0, min: 0 },
  description: String, highlights: [String], active: { type: Boolean, default: true },
}, (s) => s.index({ title: 'text', brand: 'text' }));
const Order = def('Order', {
  orderNo: { type: String, unique: true },
  user: { type: ObjectId, ref: 'User', index: true, required: true },
  items: [{ listing: { type: ObjectId, ref: 'RefurbListing' }, title: String, sku: String, price: Number, qty: Number, warrantyMonths: Number, _id: false }],
  subtotal: Number, shipping: Number, total: Number,
  address: addressSchema,
  paymentMethod: { type: String, enum: ['cod', 'upi-on-delivery', 'online'], default: 'cod' },
  paymentStatus: { type: String, enum: ['pending', 'paid', 'refunded'], default: 'pending' },
  status: { type: String, enum: ['placed', 'confirmed', 'shipped', 'delivered', 'cancelled'], default: 'placed', index: true },
  timeline,
});
const RecyclePickup = def('RecyclePickup', {
  ticketNo: { type: String, unique: true },
  user: { type: ObjectId, ref: 'User', index: true, required: true },
  items: [{ category: String, brand: String, description: String, qty: { type: Number, default: 1 }, condition: String, _id: false }],
  address: addressSchema, slot: Date,
  estimatedKg: Number, actualKg: Number, creditsAwarded: { type: Number, default: 0 }, certificateNo: String,
  status: { type: String, enum: ['requested', 'scheduled', 'collected', 'processed', 'cancelled'], default: 'requested', index: true },
  timeline,
});
const LostMessage = def('LostMessage', {
  product: { type: ObjectId, ref: 'Product', index: true, required: true },
  tag: { type: ObjectId, ref: 'Tag' },
  message: { type: String, required: true, maxlength: 500 },
  finderContact: String,
  ipHash: String,
  status: { type: String, enum: ['new', 'read', 'resolved', 'spam'], default: 'new' },
});
const Notification = def('Notification', {
  user: { type: ObjectId, ref: 'User', index: true, required: true },
  type: String, title: String, body: String, link: String, read: { type: Boolean, default: false },
  dedupeKey: { type: String, index: true, sparse: true },
});
const AuditLog = def('AuditLog', {
  actor: { type: ObjectId, ref: 'User' }, actorEmail: String, action: { type: String, index: true },
  entityType: String, entityId: String, meta: Schema.Types.Mixed, ip: String, requestId: String,
});
const Setting = def('Setting', { key: { type: String, unique: true, required: true }, value: Schema.Types.Mixed });
const Message = def('Message', {
  kind: { type: String, enum: ['contact', 'demo', 'partner'], default: 'contact' },
  name: { type: String, required: true }, email: { type: String, required: true }, company: String, phone: String,
  message: { type: String, required: true, maxlength: 2000 }, status: { type: String, enum: ['new', 'read', 'closed'], default: 'new' },
});
const Article = def('Article', {
  title: { type: String, required: true }, slug: { type: String, unique: true }, category: { type: String, default: 'Guide' },
  summary: String, body: String, published: { type: Boolean, default: true },
});

module.exports = { User, Session, Organization, Category, Brand, CatalogProduct, ProtectionPlan, Product, Tag, Document, ServiceRecord, Expense, Transfer, ServiceCenter, ServiceRequest, Claim, SellRequest, RefurbListing, Order, RecyclePickup, LostMessage, Notification, AuditLog, Setting, Message, Article, Types };
