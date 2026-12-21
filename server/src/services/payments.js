import { Order, Transaction, User } from '../models.js';
import { code, fail, inTransaction } from '../lib.js';
import { gateway, gateways, stripe } from './gateways.js';

export const newTransaction = (order, fields) => ({
  reference: code('TXN'), order: order._id, orderNumber: order.orderNumber, customer: order.customer,
  ...(fields.status === 'succeeded' && { completedAt: new Date() }), ...fields,
});

// Opens (or reopens) the payment page of an unpaid order.
export async function startPayment(order) {
  if (order.status !== 'awaiting_payment') fail(409, 'This order does not need a payment.');
  if (order.payBefore < new Date()) fail(409, 'The time to pay for this order is over. Please order again.');
  const open = { order: order._id, type: 'payment', status: 'pending' };
  let txn = await Transaction.findOne(open);
  if (!txn) {
    try {
      txn = await Transaction.create(newTransaction(order, { type: 'payment', status: 'pending', amount: order.total, gateway: order.paymentMethod }));
    } catch (e) {
      if (e.code !== 11000) throw e; // a second click created it first
      txn = await Transaction.findOne(open);
      if (!txn) fail(409, 'This order is already paid.');
    }
  }
  if (txn.checkoutUrl) return txn.checkoutUrl;
  const user = await User.findById(order.customer).lean();
  const session = await gateway(order.paymentMethod).createSession({ txn, order, email: user.email });
  const saved = await Transaction.findOneAndUpdate(
    { _id: txn._id, gatewaySession: { $exists: false } },
    { gatewaySession: session.id, checkoutUrl: session.url }, { returnDocument: 'after' });
  return (saved || await Transaction.findById(txn._id)).checkoutUrl;
}

export async function addRefund(order, payment, amount, packageId, session) {
  const [r] = await Transaction.create([newTransaction(order, {
    type: 'refund', status: 'pending', amount, gateway: payment.gateway, parent: payment._id, packageId,
  })], { session });
  return r._id;
}

// Called when a gateway reports success. Safe to call many times for the same payment.
export async function paymentSucceeded({ sessionId, paymentId, last4, amount }) {
  const refundId = await inTransaction(async (session) => {
    const txn = await Transaction.findOne({ gatewaySession: sessionId, type: 'payment' }).session(session);
    if (!txn) fail(404, 'Payment not found.');
    if (txn.status === 'succeeded') return null;
    if (amount !== txn.amount) fail(400, 'The paid amount does not match the order.');
    Object.assign(txn, { status: 'succeeded', gatewayPaymentId: paymentId, cardLast4: last4, completedAt: new Date(), failureReason: undefined });
    await txn.save({ session });
    const order = await Order.findById(txn.order).session(session);
    order.paymentStatus = 'paid';
    let refund = null;
    if (order.status === 'awaiting_payment') {
      order.status = 'placed';
      order.payBefore = undefined;
      for (const p of order.packages) p.timeline.push({ status: 'pending', at: new Date(), by: 'Payment gateway', note: 'Payment received' });
    } else {
      refund = await addRefund(order, txn, txn.amount, undefined, session); // the order was cancelled before the money arrived
    }
    await order.save({ session });
    return refund;
  });
  if (refundId) await settleRefund(refundId);
}

export async function paymentFailed({ sessionId, reason, last4 }) {
  await Transaction.updateOne({ gatewaySession: sessionId, type: 'payment', status: 'pending' },
    { status: 'failed', failureReason: reason, cardLast4: last4, completedAt: new Date() });
}

// Sends a saved refund to the gateway. The refund is stored first, so a crash or a network error never loses it.
export async function settleRefund(id) {
  const refund = await Transaction.findById(id).populate('parent');
  if (!refund || refund.type !== 'refund' || refund.status === 'succeeded') return refund;
  let result;
  try {
    result = await gateway(refund.gateway).refund(refund.parent, refund.amount, refund.reference);
  } catch (e) {
    await Transaction.updateOne({ _id: id, status: { $ne: 'succeeded' } }, { status: 'failed', failureReason: e.message });
    return Transaction.findById(id);
  }
  await inTransaction(async (session) => {
    const done = await Transaction.findOneAndUpdate({ _id: id, status: { $ne: 'succeeded' } },
      { $set: { status: 'succeeded', gatewayPaymentId: result.id, completedAt: new Date() }, $unset: { failureReason: 1 } }, { session });
    if (!done) return;
    const [sum] = await Transaction.aggregate([
      { $match: { order: refund.order, type: 'refund', status: 'succeeded' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]).session(session);
    await Order.updateOne({ _id: refund.order }, { $set: { paymentStatus: sum.total >= refund.parent.amount ? 'refunded' : 'partially_refunded' }, $inc: { __v: 1 } }, { session });
  });
  return Transaction.findById(id);
}

// Asks Stripe directly whether a session is paid. Used when the customer returns from Stripe,
// so the project also works on localhost, where Stripe webhooks cannot reach it.
export async function confirmStripe(sessionId) {
  if (!stripe) fail(400, 'Stripe is not configured.');
  await handleStripeSession(await stripe.checkout.sessions.retrieve(sessionId, { expand: ['payment_intent.latest_charge'] }));
}
export async function handleStripeSession(s) {
  if (s.payment_status !== 'paid') return;
  const intent = typeof s.payment_intent === 'string' ? { id: s.payment_intent } : s.payment_intent;
  await paymentSucceeded({ sessionId: s.id, paymentId: intent.id, amount: s.amount_total / 100, last4: intent.latest_charge?.payment_method_details?.card?.last4 });
}

export async function closePaymentPage(txn) {
  if (!txn?.gatewaySession || !gateways[txn.gateway]) return;
  try { await gateways[txn.gateway].closeSession(txn.gatewaySession); }
  catch (e) { console.warn(`Could not close payment page ${txn.reference}: ${e.message}`); } // a late payment is refunded automatically
}
