import { Cart, Order, Product, Rider, Seller, Transaction } from '../models.js';
import { code, fail, inTransaction } from '../lib.js';
import { config } from '../config.js';
import { addRefund, closePaymentPage, newTransaction, settleRefund } from './payments.js';

export function orderStatus(order) {
  const live = order.packages.filter((p) => p.status !== 'cancelled');
  if (!live.length) return 'cancelled';
  if (order.paymentMethod !== 'cod' && order.paymentStatus === 'pending') return 'awaiting_payment';
  if (live.every((p) => p.status === 'delivered')) return 'delivered';
  if (live.some((p) => ['out_for_delivery', 'delivered'].includes(p.status))) return 'on_the_way';
  if (live.some((p) => ['confirmed', 'packed'].includes(p.status))) return 'processing';
  return 'placed';
}

// ACID TRANSACTION: stock, order, payment record and cart change together or not at all.
export async function placeOrder(user, { addressId, method, expectedTotal }) {
  const address = user.addresses.id(addressId) || fail(400, 'Choose a delivery address.');
  return inTransaction(async (session) => {
    const cart = await Cart.findOne({ user: user._id }).session(session);
    if (!cart?.items.length) fail(400, 'Your cart is empty.');
    const products = await Product.find({ _id: { $in: cart.items.map((i) => i.product) } }).session(session);
    const byId = new Map(products.map((p) => [String(p._id), p]));
    const groups = new Map();
    for (const { product: id, quantity } of cart.items) {
      const p = byId.get(String(id));
      if (!p || !p.isActive || !p.isListed) fail(409, `${p?.name || 'A product'} is no longer sold. Remove it from your cart.`);
      // The stock check and the decrement are one atomic step, so two buyers cannot take the last piece.
      const taken = await Product.updateOne({ _id: p._id, stock: { $gte: quantity } }, { $inc: { stock: -quantity } }, { session });
      if (!taken.modifiedCount) fail(409, `Only ${p.stock} of ${p.name} left. Change the quantity in your cart.`);
      const key = String(p.seller);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ product: p._id, name: p.name, image: p.image, price: p.price, quantity });
    }
    const sellers = await Seller.find({ _id: { $in: [...groups.keys()] } }).session(session);
    const packages = sellers.map((s) => {
      const items = groups.get(String(s._id));
      const subtotal = items.reduce((t, i) => t + i.price * i.quantity, 0);
      return {
        seller: s._id, storeName: s.storeName, items, subtotal, deliveryFee: config.deliveryFee, total: subtotal + config.deliveryFee,
        commissionRate: s.commissionRate, status: 'pending', timeline: [{ status: 'pending', at: new Date(), by: user.name, note: 'Order placed' }],
      };
    });
    const itemsTotal = packages.reduce((t, p) => t + p.subtotal, 0);
    const deliveryTotal = packages.length * config.deliveryFee;
    const total = itemsTotal + deliveryTotal;
    if (expectedTotal !== total) fail(409, 'A price in your cart has changed. Check the new total and try again.');
    const online = method !== 'cod';
    const [order] = await Order.create([{
      orderNumber: code('MM'), customer: user._id, customerName: user.name,
      shippingAddress: { label: address.label, line: address.line, city: address.city, phone: address.phone },
      packages, itemsTotal, deliveryTotal, total, paymentMethod: method, paymentStatus: 'pending',
      status: online ? 'awaiting_payment' : 'placed',
      ...(online && { payBefore: new Date(Date.now() + config.paymentHoldMinutes * 60000) }),
    }], { session });
    if (online) await Transaction.create([newTransaction(order, { type: 'payment', status: 'pending', amount: total, gateway: method })], { session });
    cart.items = [];
    await cart.save({ session });
    return order;
  });
}

const NEXT = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [], cancelled: [],
};

async function releaseStock(pkg, session) {
  for (const i of pkg.items) await Product.updateOne({ _id: i.product }, { $inc: { stock: i.quantity } }, { session });
}

async function giveToRider(order, pkg, riderId, session) {
  if (!riderId) fail(400, 'Choose a rider for this package.');
  const rider = await Rider.findOneAndUpdate(
    { _id: riderId, isActive: true, 'stats.activeDeliveries': { $lt: config.riderCapacity } },
    { $inc: { 'stats.activeDeliveries': 1 } }, { session, returnDocument: 'after' });
  if (!rider) fail(409, 'This rider is off duty or already has a full load. Choose another rider.');
  pkg.rider = { rider: rider._id, name: rider.name, phone: rider.phone, vehicleType: rider.vehicleType, vehicleNumber: rider.vehicleNumber, assignedAt: new Date() };
}

// Everything that a delivery changes: rider counters, seller statistics, sold counts and the money records.
async function settleDelivery(order, pkg, session) {
  pkg.deliveredAt = new Date();
  const commission = Math.round(pkg.subtotal * pkg.commissionRate);
  const net = pkg.subtotal - commission;
  const units = pkg.items.reduce((t, i) => t + i.quantity, 0);
  await Rider.updateOne({ _id: pkg.rider.rider }, { $inc: { 'stats.activeDeliveries': -1, 'stats.completedDeliveries': 1 } }, { session });
  await Seller.updateOne({ _id: pkg.seller }, { $inc: { 'stats.completedOrders': 1, 'stats.productsSold': units, 'stats.totalRevenue': pkg.subtotal, 'stats.netEarnings': net } }, { session });
  for (const i of pkg.items) await Product.updateOne({ _id: i.product }, { $inc: { soldCount: i.quantity } }, { session });
  const base = { status: 'succeeded', seller: pkg.seller, packageId: pkg._id };
  await Transaction.create([
    ...(order.paymentMethod === 'cod' ? [newTransaction(order, { ...base, type: 'payment', gateway: 'cod', amount: pkg.total })] : []),
    newTransaction(order, { ...base, type: 'commission', gateway: 'internal', amount: commission }),
    newTransaction(order, { ...base, type: 'payout', gateway: 'internal', amount: net }),
  ], { session, ordered: true });
}

export async function movePackage({ orderId, packageId, to, by, note = '', riderId, sellerId, customerId }) {
  const refunds = await inTransaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, ...(customerId && { customer: customerId }) }).session(session);
    const pkg = order?.packages.id(packageId);
    if (!pkg || (sellerId && !pkg.seller.equals(sellerId))) fail(404, 'Order not found.');
    if (order.status === 'awaiting_payment') fail(409, 'This order is not paid yet.');
    if (!NEXT[pkg.status].includes(to)) fail(409, `A package that is ${pkg.status.replaceAll('_', ' ')} cannot become ${to.replaceAll('_', ' ')}.`);
    if (customerId && !['pending', 'confirmed'].includes(pkg.status)) fail(409, 'This package is already packed, so it can no longer be cancelled.');

    const made = [];
    if (to === 'out_for_delivery') await giveToRider(order, pkg, riderId, session);
    if (to === 'delivered') await settleDelivery(order, pkg, session);
    if (to === 'cancelled') {
      await releaseStock(pkg, session);
      if (pkg.status === 'out_for_delivery') await Rider.updateOne({ _id: pkg.rider.rider }, { $inc: { 'stats.activeDeliveries': -1 } }, { session });
      if (order.paymentMethod !== 'cod') {
        const payment = await Transaction.findOne({ order: order._id, type: 'payment', status: 'succeeded' }).session(session);
        made.push(await addRefund(order, payment, pkg.total, pkg._id, session));
      }
    }
    pkg.status = to;
    pkg.timeline.push({ status: to, at: new Date(), by, note });
    order.status = orderStatus(order);
    if (order.paymentMethod === 'cod') {
      if (order.status === 'delivered') order.paymentStatus = 'paid';
      if (order.status === 'cancelled') order.paymentStatus = 'cancelled';
    }
    await order.save({ session });
    return made;
  });
  for (const id of refunds) await settleRefund(id);
  return Order.findById(orderId).lean();
}

export async function cancelUnpaid(orderId, by, note) {
  const payment = await inTransaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, status: 'awaiting_payment' }).session(session);
    if (!order) fail(409, 'This order can no longer be cancelled here.');
    for (const p of order.packages) {
      await releaseStock(p, session);
      p.status = 'cancelled';
      p.timeline.push({ status: 'cancelled', at: new Date(), by, note });
    }
    order.status = 'cancelled';
    order.paymentStatus = 'cancelled';
    order.payBefore = undefined;
    await order.save({ session });
    return Transaction.findOneAndUpdate({ order: order._id, type: 'payment', status: 'pending' }, { status: 'cancelled', completedAt: new Date(), failureReason: note }, { session });
  });
  await closePaymentPage(payment);
}

// Runs every minute: returns the stock of orders nobody paid for, and finishes refunds that were interrupted.
export async function housekeeping() {
  const late = await Order.find({ status: 'awaiting_payment', payBefore: { $lt: new Date() } }).select('_id').lean();
  for (const o of late) await cancelUnpaid(o._id, 'System', 'Not paid in time').catch((e) => console.error('Cancel failed:', e.message));
  const stuck = await Transaction.find({ type: 'refund', status: 'pending', createdAt: { $lt: new Date(Date.now() - 120000) } }).select('_id').lean();
  for (const t of stuck) await settleRefund(t._id);
}

