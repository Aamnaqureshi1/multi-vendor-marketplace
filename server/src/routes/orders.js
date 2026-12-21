// Checkout, the customer's orders, and the payment gateway endpoints.
import { Router } from 'express';
import crypto from 'node:crypto';
import { allow } from '../auth.js';
import { config } from '../config.js';
import { fail, num, oid, oneOf, paged, paging, str } from '../lib.js';
import { Order, Review, Transaction } from '../models.js';
import { cancelUnpaid, movePackage, placeOrder } from '../services/orders.js';
import { confirmStripe, handleStripeSession, paymentFailed, paymentSucceeded, startPayment } from '../services/payments.js';
import { chargeTestCard, gateways, signSandbox, stripe, verifySandbox } from '../services/gateways.js';

export const router = Router();

router.get('/config', (req, res) => res.json({
  demo: config.demoMode, deliveryFee: config.deliveryFee,
  paymentMethods: [{ id: 'cod', label: 'Cash on delivery' }, ...Object.entries(gateways).map(([id, g]) => ({ id, label: g.label }))],
}));

router.post('/checkout', allow('customer'), async (req, res) => {
  const method = oneOf(req.body.method, ['cod', ...Object.keys(gateways)], 'Payment method');
  const order = await placeOrder(req.user, { addressId: oid(req.body.addressId, 'Address'), method, expectedTotal: num(req.body.expectedTotal, 'Total', { max: 1e10 }) });
  let paymentUrl = null;
  // If the gateway is down the order still exists, and the customer can pay from the order page.
  if (method !== 'cod') paymentUrl = await startPayment(order).catch((e) => { console.error('Payment page failed:', e.message); return null; });
  res.status(201).json({ orderId: order._id, paymentUrl });
});

router.get('/orders', allow('customer'), async (req, res) => {
  res.json(await paged(Order, { customer: req.user._id }, { ...paging(req.query, 10), sort: { createdAt: -1 } }));
});
const own = async (req) => await Order.findOne({ _id: oid(req.params.id), customer: req.user._id }) || fail(404, 'Order not found.');
router.get('/orders/:id', allow('customer'), async (req, res) => {
  const order = await own(req);
  const transactions = await Transaction.find({ order: order._id, type: { $in: ['payment', 'refund'] } }).sort({ createdAt: 1 }).select('reference type status amount gateway cardLast4 failureReason createdAt completedAt').lean();
  res.json({ ...order.toObject(), transactions });
});
router.post('/orders/:id/pay', allow('customer'), async (req, res) => {
  try { res.json({ paymentUrl: await startPayment(await own(req)) }); }
  catch (e) {
    if (e.status) throw e;
    console.error('Payment page failed:', e.message);
    fail(502, 'The payment page could not be opened. Try again in a moment.');
  }
});
router.post('/orders/:id/cancel', allow('customer'), async (req, res) => {
  const order = await own(req);
  if (order.status === 'awaiting_payment') await cancelUnpaid(order._id, req.user.name, 'Cancelled by customer');
  else await movePackage({ orderId: order._id, packageId: oid(req.body.packageId, 'Package'), to: 'cancelled', by: req.user.name, note: 'Cancelled by customer', customerId: req.user._id });
  res.json({ ok: true });
});
router.get('/my-transactions', allow('customer'), async (req, res) => {
  res.json(await paged(Transaction, { customer: req.user._id, type: { $in: ['payment', 'refund'] } }, { ...paging(req.query), sort: { createdAt: -1 }, select: 'reference type status amount gateway cardLast4 order orderNumber failureReason createdAt' }));
});

// ---------- customer dashboard ----------
router.get('/my-overview', allow('customer'), async (req, res) => {
  const customer = req.user._id;
  const [[facts], active, awaitingReview, reviews, [refunds]] = await Promise.all([
    // $facet answers three questions about the same orders in one query.
    Order.aggregate([{ $match: { customer } }, { $facet: {
      orders: [{ $count: 'n' }],
      spent: [{ $unwind: '$packages' }, { $match: { 'packages.status': 'delivered' } }, { $group: { _id: null, total: { $sum: '$packages.total' }, packages: { $sum: 1 } } }],
      byStore: [{ $unwind: '$packages' }, { $match: { 'packages.status': 'delivered' } }, { $group: { _id: '$packages.storeName', total: { $sum: '$packages.subtotal' } } }, { $sort: { total: -1, _id: 1 } }, { $limit: 5 }],
    } }]),
    Order.find({ customer, status: { $nin: ['delivered', 'cancelled'] } }).sort({ createdAt: -1 }).limit(5).lean(),
    Order.aggregate([
      { $match: { customer, 'packages.status': 'delivered' } }, { $unwind: '$packages' }, { $match: { 'packages.status': 'delivered' } }, { $unwind: '$packages.items' },
      { $group: { _id: '$packages.items.product', at: { $max: '$packages.deliveredAt' } } },
      { $lookup: { from: 'reviews', let: { product: '$_id' }, pipeline: [{ $match: { customer, $expr: { $eq: ['$product', '$$product'] } } }], as: 'review' } },
      { $match: { review: [] } },
      { $lookup: { from: 'products', localField: '_id', foreignField: '_id', as: 'product' } }, { $unwind: '$product' },
      { $match: { 'product.isActive': true, 'product.isListed': true } },
      { $sort: { at: -1, _id: 1 } }, { $limit: 4 }, { $project: { name: '$product.name', image: '$product.image', at: 1 } },
    ]),
    Review.countDocuments({ customer }),
    Transaction.aggregate([{ $match: { customer, type: 'refund', status: 'succeeded' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
  ]);
  res.json({
    orders: facts.orders[0]?.n || 0, delivered: facts.spent[0]?.packages || 0, spent: facts.spent[0]?.total || 0, byStore: facts.byStore,
    refunded: refunds?.total || 0, reviews, active, awaitingReview,
  });
});
router.get('/my-reviews', allow('customer'), async (req, res) => {
  res.json(await paged(Review, { customer: req.user._id }, { ...paging(req.query, 10), sort: { createdAt: -1 }, populate: { path: 'product', select: 'name image isActive isListed' } }));
});

// ---------- practice gateway: the payment page ----------
const session = async (id, customer) => await Transaction.findOne({ gatewaySession: str(id, 'Payment'), gateway: 'sandbox', customer }).lean() || fail(404, 'Payment not found.');
router.get('/sandbox/:id', allow('customer'), async (req, res) => {
  const t = await session(req.params.id, req.user._id);
  res.json({ amount: t.amount, orderNumber: t.orderNumber, order: t.order, status: t.status });
});
router.post('/sandbox/:id', allow('customer'), async (req, res) => {
  const t = await session(req.params.id, req.user._id);
  if (t.status !== 'pending') fail(409, 'This payment is already closed. Go back to your order.');
  const card = str(req.body.card, 'Card number', { max: 25 }).replace(/\D/g, '');
  const expiry = /^(0[1-9]|1[0-2])\s*\/\s*(\d{2})$/.exec(str(req.body.expiry, 'Expiry', { max: 9 })) || fail(400, 'Enter the expiry as MM/YY.');
  if (new Date(2000 + Number(expiry[2]), Number(expiry[1]), 1) <= new Date()) fail(400, 'This card has expired.');
  if (!/^\d{3}$/.test(String(req.body.cvc || ''))) fail(400, 'CVC must be 3 digits.');
  const result = chargeTestCard(card);
  // Like a real gateway: send a signed message, and let the webhook handler verify it. Only the last 4 digits are kept.
  const raw = JSON.stringify({ type: result.ok ? 'payment.succeeded' : 'payment.failed', sessionId: t.gatewaySession, amount: t.amount, last4: card.slice(-4), reason: result.reason, paymentId: `sbx_pay_${crypto.randomBytes(8).toString('hex')}` });
  await sandboxWebhook(raw, signSandbox(raw));
  if (!result.ok) fail(402, `${result.reason} Go back to your order to try again.`);
  res.json({ order: t.order });
});

// ---------- webhooks ----------
export async function sandboxWebhook(raw, signature) {
  const e = verifySandbox(raw, signature);
  if (e.type === 'payment.succeeded') await paymentSucceeded(e);
  if (e.type === 'payment.failed') await paymentFailed(e);
}
router.post('/webhooks/sandbox', async (req, res) => {
  await sandboxWebhook(req.rawBody?.toString() || '', req.get('x-sandbox-signature'));
  res.json({ received: true });
});
router.post('/webhooks/stripe', async (req, res) => {
  if (!stripe || !config.stripeWebhookSecret) fail(404, 'Stripe webhooks are not configured.');
  let event;
  try { event = stripe.webhooks.constructEvent(req.rawBody, req.get('stripe-signature'), config.stripeWebhookSecret); }
  catch { fail(400, 'The Stripe signature is wrong.'); }
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) await handleStripeSession(event.data.object);
  res.json({ received: true });
});
router.post('/orders/:id/confirm-stripe', allow('customer'), async (req, res) => {
  const order = await own(req);
  const t = await Transaction.findOne({ order: order._id, gateway: 'stripe', gatewaySession: str(req.body.sessionId, 'Session', { max: 300 }) }).lean() || fail(404, 'Payment not found.');
  await confirmStripe(t.gatewaySession);
  res.json({ ok: true });
});
