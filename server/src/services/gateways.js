// Payment gateway adapters. Every gateway offers the same three functions:
//   createSession -> where to send the customer, refund -> return money, closeSession -> stop a payment page.
import crypto from 'node:crypto';
import Stripe from 'stripe';
import { config } from '../config.js';
import { fail } from '../lib.js';

const stripeOptions = {};
if (process.env.STRIPE_API_HOST) { // only used by the automated tests
  const u = new URL(process.env.STRIPE_API_HOST);
  Object.assign(stripeOptions, { host: u.hostname, port: Number(u.port), protocol: 'http' });
}
export const stripe = config.stripeKey ? new Stripe(config.stripeKey, stripeOptions) : null;
const paisa = (rupees) => Math.round(rupees * 100);

const sandbox = {
  label: 'Card (practice gateway)',
  async createSession() {
    const id = `sbx_${crypto.randomBytes(16).toString('hex')}`;
    return { id, url: `/pay/${id}` };
  },
  async refund(payment, amount, key) { return { id: `sbx_re_${key}` }; },
  async closeSession() {},
};

const stripeGateway = {
  label: 'Card (Stripe test mode)',
  async createSession({ txn, order, email }) {
    const back = `${config.clientUrl}/orders/${order._id}`;
    const s = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: email,
      client_reference_id: txn.reference,
      line_items: [{ quantity: 1, price_data: { currency: 'pkr', unit_amount: paisa(txn.amount), product_data: { name: `MultiMart order ${order.orderNumber}` } } }],
      success_url: `${back}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${back}?payment=stopped`,
    }, { idempotencyKey: txn.reference });
    return { id: s.id, url: s.url };
  },
  async refund(payment, amount, key) {
    const r = await stripe.refunds.create({ payment_intent: payment.gatewayPaymentId, amount: paisa(amount) }, { idempotencyKey: key });
    if (r.status === 'failed' || r.status === 'canceled') throw new Error(`Stripe refund ${r.status}`);
    return { id: r.id };
  },
  async closeSession(id) { await stripe.checkout.sessions.expire(id); },
};

export const gateways = { sandbox, ...(stripe && { stripe: stripeGateway }) };
export const gateway = (name) => gateways[name] || fail(400, 'That payment method is not available.');

// ---------- the practice gateway's own "bank" side ----------
export const signSandbox = (raw) => crypto.createHmac('sha256', config.sandboxSecret).update(raw).digest('hex');
export function verifySandbox(raw, signature) {
  const a = Buffer.from(signSandbox(raw)), b = Buffer.from(String(signature || ''));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) fail(400, 'The payment message has a wrong signature.');
  return JSON.parse(raw);
}
const TEST_CARDS = {
  4242424242424242: { ok: true },
  4000000000000002: { ok: false, reason: 'The card was declined by the bank.' },
  4000000000009995: { ok: false, reason: 'The card does not have enough balance.' },
};
export function chargeTestCard(number) {
  return TEST_CARDS[number] || fail(400, 'This practice gateway accepts only the test cards listed below. Never enter a real card.');
}
