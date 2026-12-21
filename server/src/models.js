import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const ref = (name, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });
const money = { type: Number, required: true, min: 0 };

export const ROLES = ['customer', 'seller', 'admin'];
export const PACKAGE_STATUSES = ['pending', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled'];
export const ORDER_STATUSES = ['awaiting_payment', 'placed', 'processing', 'on_the_way', 'delivered', 'cancelled'];
export const PAYMENT_STATUSES = ['pending', 'paid', 'partially_refunded', 'refunded', 'cancelled'];
export const TXN_TYPES = ['payment', 'refund', 'commission', 'payout'];
export const TXN_STATUSES = ['pending', 'succeeded', 'failed', 'cancelled'];
export const VEHICLES = ['bike', 'car', 'van'];

// ---------- users: one collection, three roles ----------
const userSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  phone: { type: String, required: true },
  role: { type: String, enum: ROLES, required: true },
  isBlocked: { type: Boolean, default: false },
  // EMBEDDING: addresses belong to exactly one user and are always read with the user.
  addresses: [{ label: String, line: String, city: String, phone: String }],
  wishlist: [{ type: Schema.Types.ObjectId, ref: 'Product' }],
}, { timestamps: true });
userSchema.index({ role: 1, createdAt: -1 });

// ---------- sellers: the store that belongs to a user with role "seller" ----------
const sellerSchema = new Schema({
  user: { ...ref('User'), unique: true },
  storeName: { type: String, required: true, unique: true },
  slug: { type: String, required: true, unique: true },
  description: { type: String, default: '' },
  city: { type: String, required: true },
  color: { type: String, default: '#0B6E6E' },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'suspended'], default: 'pending' },
  statusReason: { type: String, default: '' },
  commissionRate: { type: Number, default: 0.1, min: 0, max: 0.5 },
  // COMPUTED PATTERN: kept up to date by $inc when a package is delivered or a review is saved.
  stats: {
    completedOrders: { type: Number, default: 0 },
    productsSold: { type: Number, default: 0 },
    totalRevenue: { type: Number, default: 0 },
    netEarnings: { type: Number, default: 0 },
    ratingSum: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    averageRating: { type: Number, default: 0 },
  },
}, { timestamps: true });
sellerSchema.index({ status: 1, createdAt: -1 });

const categorySchema = new Schema({
  name: { type: String, required: true, unique: true },
  slug: { type: String, required: true, unique: true },
  description: { type: String, default: '' },
}, { timestamps: true });

// ---------- products ----------
const productSchema = new Schema({
  seller: ref('Seller'), // REFERENCING
  category: ref('Category'),
  name: { type: String, required: true },
  description: { type: String, required: true },
  price: { type: Number, required: true, min: 1 },
  oldPrice: { type: Number, min: 1 }, // price before the discount
  discountPercent: { type: Number, default: 0, min: 0, max: 99 }, // computed from price and oldPrice, so it can be indexed
  stock: { type: Number, required: true, min: 0 },
  image: { type: String, default: '' },
  isActive: { type: Boolean, default: true }, // false once the seller deletes it
  isListed: { type: Boolean, default: true }, // false while the store is suspended
  soldCount: { type: Number, default: 0 },
  ratingSum: { type: Number, default: 0 },
  ratingCount: { type: Number, default: 0 },
  averageRating: { type: Number, default: 0 },
  // SUBSET PATTERN: only the latest five reviews; the full history is in "reviews".
  recentReviews: [{ _id: Schema.Types.ObjectId, customerName: String, rating: Number, comment: String, createdAt: Date }],
}, { timestamps: true });
productSchema.index({ name: 'text', description: 'text' }, { weights: { name: 5, description: 1 }, name: 'product_text' });
productSchema.index({ category: 1, price: 1 });
productSchema.index({ seller: 1, createdAt: -1 });
productSchema.index({ discountPercent: -1 }, { partialFilterExpression: { discountPercent: { $gt: 0 } } });
productSchema.index({ isActive: 1, isListed: 1, soldCount: -1 });

const cartSchema = new Schema({
  user: { ...ref('User'), unique: true },
  items: [{ _id: false, product: ref('Product'), quantity: { type: Number, min: 1, required: true } }],
}, { timestamps: true });

// ---------- riders: delivery staff records managed by the admin (not a login role) ----------
const riderSchema = new Schema({
  name: { type: String, required: true },
  phone: { type: String, required: true, unique: true },
  city: { type: String, required: true },
  vehicleType: { type: String, enum: VEHICLES, required: true },
  vehicleNumber: { type: String, required: true, unique: true },
  isActive: { type: Boolean, default: true },
  stats: { activeDeliveries: { type: Number, default: 0 }, completedDeliveries: { type: Number, default: 0 } },
}, { timestamps: true });
riderSchema.index({ isActive: 1, city: 1, 'stats.activeDeliveries': 1 });

// ---------- orders: one document per checkout, one embedded package per seller ----------
const packageSchema = new Schema({
  seller: ref('Seller'),
  storeName: String,
  // EMBEDDING: name and price are copied so an old order never changes when a product does.
  items: [{ _id: false, product: ref('Product'), name: String, image: String, price: Number, quantity: Number }],
  subtotal: money,
  deliveryFee: money,
  total: money,
  commissionRate: money,
  status: { type: String, enum: PACKAGE_STATUSES, default: 'pending' },
  // Rider info as it was when the package was handed over (extended reference).
  rider: {
    type: new Schema({ rider: ref('Rider'), name: String, phone: String, vehicleType: String, vehicleNumber: String, assignedAt: Date }, { _id: false }),
    default: undefined,
  },
  deliveredAt: Date,
  timeline: [{ _id: false, status: String, at: Date, by: String, note: String }],
});
const orderSchema = new Schema({
  orderNumber: { type: String, required: true, unique: true },
  customer: ref('User'),
  customerName: String,
  shippingAddress: { label: String, line: String, city: String, phone: String },
  packages: [packageSchema],
  itemsTotal: money,
  deliveryTotal: money,
  total: money,
  status: { type: String, enum: ORDER_STATUSES, required: true },
  paymentMethod: { type: String, enum: ['cod', 'sandbox', 'stripe'], required: true },
  paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
  payBefore: Date,
}, { timestamps: true, optimisticConcurrency: true });
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ 'packages.seller': 1, 'packages.status': 1, createdAt: -1 });
orderSchema.index({ status: 1, payBefore: 1 });

// ---------- transactions: every movement of money ----------
const transactionSchema = new Schema({
  reference: { type: String, required: true, unique: true },
  type: { type: String, enum: TXN_TYPES, required: true },
  status: { type: String, enum: TXN_STATUSES, required: true },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'PKR' },
  gateway: { type: String, enum: ['sandbox', 'stripe', 'cod', 'internal'], required: true },
  order: ref('Order'),
  orderNumber: { type: String, required: true },
  packageId: Schema.Types.ObjectId,
  customer: ref('User'),
  seller: ref('Seller', false),
  parent: ref('Transaction', false), // a refund points to the payment it returns
  gatewaySession: String,
  checkoutUrl: String,
  gatewayPaymentId: String,
  cardLast4: String,
  failureReason: String,
  completedAt: Date,
}, { timestamps: true });
transactionSchema.index({ order: 1, createdAt: 1 });
transactionSchema.index({ customer: 1, createdAt: -1 });
transactionSchema.index({ seller: 1, createdAt: -1 });
transactionSchema.index({ type: 1, status: 1, createdAt: -1 });
transactionSchema.index({ gatewaySession: 1 }, { unique: true, partialFilterExpression: { gatewaySession: { $type: 'string' } } });
// The database itself refuses a second open or successful card payment for one order.
transactionSchema.index({ order: 1, type: 1 }, {
  unique: true, name: 'one_live_card_payment',
  partialFilterExpression: { type: 'payment', gateway: { $in: ['sandbox', 'stripe'] }, status: { $in: ['pending', 'succeeded'] } },
});

const reviewSchema = new Schema({
  product: ref('Product'),
  seller: ref('Seller'),
  customer: ref('User'),
  customerName: String,
  rating: { type: Number, min: 1, max: 5, required: true },
  comment: { type: String, default: '' },
}, { timestamps: true });
reviewSchema.index({ product: 1, createdAt: -1 });
reviewSchema.index({ customer: 1, product: 1 }, { unique: true });

export const discountOf = (price, oldPrice) => (oldPrice > price ? Math.max(1, Math.floor((1 - price / oldPrice) * 100)) : 0);

export const User = model('User', userSchema);
export const Seller = model('Seller', sellerSchema);
export const Category = model('Category', categorySchema);
export const Product = model('Product', productSchema);
export const Cart = model('Cart', cartSchema);
export const Rider = model('Rider', riderSchema);
export const Order = model('Order', orderSchema);
export const Transaction = model('Transaction', transactionSchema);
export const Review = model('Review', reviewSchema);
export const ALL_MODELS = [User, Seller, Category, Product, Cart, Rider, Order, Transaction, Review];
