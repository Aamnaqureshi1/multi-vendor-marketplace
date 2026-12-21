// Runs against a real MongoDB replica set, in a database of its own that is deleted at the end.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'multimart-test-'));
process.env.LOCAL_MONGO_PORT = '27029';
process.env.JWT_SECRET = 'test'; process.env.SANDBOX_GATEWAY_SECRET = 'test';
process.env.STRIPE_SECRET_KEY = 'sk_test_fake'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

// A tiny stand-in for the Stripe API. It checks the request format, not Stripe itself.
const stripeCalls = [];
const fakeStripe = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; }).on('end', () => {
    stripeCalls.push({ path: req.url, body: new URLSearchParams(body) });
    const reply = req.url.endsWith('/refunds') ? { id: 're_1', status: 'succeeded' } : { id: `cs_test_${stripeCalls.length}`, url: 'https://checkout.stripe.com/test' };
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(reply));
  });
});
await new Promise((r) => fakeStripe.listen(0, '127.0.0.1', r));
process.env.STRIPE_API_HOST = `http://127.0.0.1:${fakeStripe.address().port}`;

const { default: mongoose } = await import('mongoose');
const { default: Stripe } = await import('stripe');
const { app } = await import('../src/app.js');
const { connect, disconnect } = await import('../src/db.js');
const { seed } = await import('../src/seed.js');
const M = await import('../src/models.js');
const { reconcile } = await import('../src/services/analytics.js');
const { housekeeping } = await import('../src/services/orders.js');
const { paymentSucceeded } = await import('../src/services/payments.js');

let base, server; const tokens = {};
async function call(who, method, url, body, headers = {}) {
  const res = await fetch(base + url, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...(tokens[who] && { authorization: `Bearer ${tokens[who]}` }), ...headers }, body: typeof body === 'string' ? body : body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[1]} ${a[2]} -> ${r.status} ${r.body.error}`); return r.body; };
const productNamed = (name) => M.Product.findOne({ name }).lean();

before(async () => {
  const uri = process.env.TEST_MONGODB_URI;
  await connect(uri);
  await mongoose.connection.dropDatabase();
  const { prepare } = await import('../src/db.js'); await prepare();
  await seed();
  server = app.listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [who, email] of Object.entries({ customer: 'customer', other: 'bilal', seller: 'seller', seller2: 'gadget-gali', pendingSeller: 'swat-woollens', admin: 'admin' })) {
    tokens[who] = (await ok(null, 'POST', '/auth/login', { email: `${email}@mart.test`, password: 'Demo@1234' })).token;
  }
});
after(async () => { server?.close(); server?.closeAllConnections(); fakeStripe.close(); await mongoose.connection.dropDatabase(); await disconnect(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

async function buy(who, lines, method) {
  let cart;
  for (const [name, q] of lines) cart = await ok(who, 'PUT', `/cart/${(await productNamed(name))._id}`, { quantity: q });
  const me = await ok(who, 'GET', '/auth/me');
  const stores = new Set(cart.items.map((i) => i.product.seller._id)).size;
  const expectedTotal = cart.items.reduce((t, i) => t + i.lineTotal, 0) + stores * 150;
  return call(who, 'POST', '/checkout', { addressId: me.addresses[0]._id, method, expectedTotal });
}
const card = (number) => ({ card: number, expiry: '12/40', cvc: '123' });
const sandboxId = (url) => url.split('/').pop();

test('roles: each account reaches only its own area', async () => {
  assert.equal((await call(null, 'GET', '/admin/overview')).status, 401);
  assert.equal((await call('customer', 'GET', '/admin/overview')).status, 403);
  assert.equal((await call('seller', 'GET', '/admin/users')).status, 403);
  assert.equal((await call('admin', 'GET', '/seller/overview')).status, 403);
  assert.equal((await call('pendingSeller', 'GET', '/seller/products')).status, 403);
  assert.equal((await call(null, 'POST', '/auth/register', { role: 'admin', name: 'Bad', email: 'bad@x.pk', phone: '03001112223', password: 'longenough' })).status, 400);
  assert.equal((await call(null, 'POST', '/auth/login', { email: { $gt: '' }, password: { $gt: '' } })).status, 400);
});

test('register creates a user, and a store for sellers; no half-made account on failure', async () => {
  const b = { role: 'seller', name: 'New Seller', email: 'new@x.pk', phone: '0300 1112223', password: 'longenough', city: 'Quetta' };
  assert.equal((await call(null, 'POST', '/auth/register', { ...b, storeName: 'Noor Textiles' })).status, 409);
  assert.equal(await M.User.countDocuments({ email: 'new@x.pk' }), 0);
  const r = await ok(null, 'POST', '/auth/register', { ...b, storeName: 'Quetta Carpets' });
  assert.equal(r.user.store.status, 'pending');
  assert.equal(r.user.passwordHash, undefined);
});

test('schema validation: MongoDB itself rejects bad documents', async () => {
  await assert.rejects(M.Product.collection.insertOne({ name: 'No price' }), /validation/);
  await assert.rejects(M.User.collection.updateOne({ role: 'admin' }, { $set: { role: 'king' } }), /validation/);
  await assert.rejects(M.Rider.collection.insertOne({ name: 'X' }), /validation/);
});

test('search and filters', async () => {
  const names = async (q) => (await ok(null, 'GET', `/products?${q}`)).items.map((p) => p.name);
  assert.ok((await names('q=cotton')).includes('Cotton kurta for men'));
  assert.deepEqual(await names('q=lapto'), ['Leather laptop bag']);
  assert.deepEqual(await names('category=electronics&max=5000&sort=price_low'), ['Wireless mouse', 'Bluetooth speaker', 'Wireless earbuds']);
  assert.equal((await names('store=kitab-ghar')).length, 4);
  assert.equal((await names('category=nothing')).length, 0);
});

test('cash order: seller confirms, gives it to a rider, customer sees the rider, money is recorded', async () => {
  const before = await M.Seller.findOne({ storeName: 'Noor Textiles' }).lean();
  const stock = (await productNamed('Cotton kurta for men')).stock;
  const { orderId } = (await buy('customer', [['Cotton kurta for men', 2]], 'cod')).body;
  assert.equal((await productNamed('Cotton kurta for men')).stock, stock - 2);
  let order = await ok('customer', 'GET', `/orders/${orderId}`);
  assert.equal(order.total, 4550);
  const packageId = order.packages[0]._id;
  const move = (status, extra, who = 'seller') => call(who, 'POST', `/seller/orders/${orderId}/status`, { packageId, status, ...extra });
  assert.equal((await move('delivered')).status, 409);
  assert.equal((await move('confirmed', {}, 'seller2')).status, 404);
  assert.equal((await call('other', 'GET', `/orders/${orderId}`)).status, 404);
  assert.equal((await move('confirmed')).status, 200);
  assert.equal((await move('packed')).status, 200);
  assert.equal((await call('customer', 'POST', `/orders/${orderId}/cancel`, { packageId })).status, 409);
  assert.equal((await move('out_for_delivery')).status, 400);
  const rider = (await ok('seller', 'GET', '/seller/riders'))[0];
  assert.equal((await move('out_for_delivery', { riderId: rider._id })).status, 200);
  order = await ok('customer', 'GET', `/orders/${orderId}`);
  assert.equal(order.status, 'on_the_way');
  assert.equal(order.packages[0].rider.name, rider.name);
  assert.ok(order.packages[0].rider.phone && order.packages[0].rider.vehicleNumber);
  assert.equal((await move('delivered')).status, 200);
  order = await ok('customer', 'GET', `/orders/${orderId}`);
  assert.equal(order.status, 'delivered'); assert.equal(order.paymentStatus, 'paid');
  const money = Object.fromEntries((await M.Transaction.find({ order: orderId }).lean()).map((t) => [t.type, t.amount]));
  assert.deepEqual(money, { payment: 4550, commission: 440, payout: 3960 });
  const now = await M.Seller.findOne({ storeName: 'Noor Textiles' }).lean();
  assert.equal(now.stats.totalRevenue - before.stats.totalRevenue, 4400);
  assert.equal(now.stats.productsSold - before.stats.productsSold, 2);
});

test('ACID: when one product is short, nothing is saved', async () => {
  const kurta = await productNamed('Cotton kurta for men'), shawl = await productNamed('Embroidered wool shawl');
  await ok('customer', 'PUT', `/cart/${kurta._id}`, { quantity: 1 });
  await ok('customer', 'PUT', `/cart/${shawl._id}`, { quantity: 2 });
  await M.Product.updateOne({ _id: shawl._id }, { stock: 1 });
  const orders = await M.Order.countDocuments();
  assert.equal((await buy('customer', [['Cotton kurta for men', 1]], 'cod')).status, 409);
  assert.equal((await productNamed('Cotton kurta for men')).stock, kurta.stock);
  assert.equal(await M.Order.countDocuments(), orders);
  assert.equal((await ok('customer', 'GET', '/cart')).items.length, 2);
  await M.Product.updateOne({ _id: shawl._id }, { stock: 4 });
  await ok('customer', 'PUT', `/cart/${kurta._id}`, { quantity: 0 }); await ok('customer', 'PUT', `/cart/${shawl._id}`, { quantity: 0 });
});

test('two buyers, one piece left: exactly one order', async () => {
  const p = await productNamed('Leather laptop bag');
  await M.Product.updateOne({ _id: p._id }, { stock: 1 });
  const results = await Promise.all([buy('customer', [['Leather laptop bag', 1]], 'cod'), buy('other', [['Leather laptop bag', 1]], 'cod')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await productNamed('Leather laptop bag')).stock, 0);
  await M.Cart.updateMany({}, { items: [] });
});

test('practice gateway: declined, tried again, paid once, then part refunded', async () => {
  const placed = (await buy('customer', [['Wireless earbuds', 1], ['Fountain pen', 1]], 'sandbox')).body;
  assert.equal((await ok('customer', 'GET', `/orders/${placed.orderId}`)).status, 'awaiting_payment');
  const first = sandboxId(placed.paymentUrl);
  assert.equal((await call('other', 'GET', `/sandbox/${first}`)).status, 404);
  assert.equal((await call('customer', 'POST', `/sandbox/${first}`, card('5555555555554444'))).status, 400);
  assert.equal((await call('customer', 'POST', `/sandbox/${first}`, card('4000000000000002'))).status, 402);
  const urls = await Promise.all([1, 2, 3].map(() => ok('customer', 'POST', `/orders/${placed.orderId}/pay`)));
  assert.equal(new Set(urls.map((u) => u.paymentUrl)).size, 1);
  const pays = await Promise.all([1, 2].map(() => call('customer', 'POST', `/sandbox/${sandboxId(urls[0].paymentUrl)}`, card('4242 4242 4242 4242'))));
  assert.ok(pays.some((p) => p.status === 200));
  let order = await ok('customer', 'GET', `/orders/${placed.orderId}`);
  assert.equal(order.status, 'placed'); assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.transactions.filter((t) => t.status === 'succeeded').length, 1);
  assert.ok(!JSON.stringify(await M.Transaction.find().lean()).includes('4242424242424242'));
  const pen = order.packages.find((p) => p.storeName === 'Kitab Ghar');
  await ok('customer', 'POST', `/orders/${placed.orderId}/cancel`, { packageId: pen._id });
  order = await ok('customer', 'GET', `/orders/${placed.orderId}`);
  assert.equal(order.paymentStatus, 'partially_refunded');
  assert.equal(order.transactions.find((t) => t.type === 'refund').amount, 1900);
  assert.equal((await call(null, 'POST', '/webhooks/sandbox', { type: 'payment.succeeded', sessionId: first }, { 'x-sandbox-signature': 'no' })).status, 400);
});

test('unpaid order is cancelled in time, stock returns, and a late payment is refunded', async () => {
  const stock = (await productNamed('Leather wallet')).stock;
  const { orderId, paymentUrl } = (await buy('customer', [['Leather wallet', 3]], 'sandbox')).body;
  assert.equal((await productNamed('Leather wallet')).stock, stock - 3);
  await M.Order.updateOne({ _id: orderId }, { payBefore: new Date(0) });
  await housekeeping();
  let order = await ok('customer', 'GET', `/orders/${orderId}`);
  assert.equal(order.status, 'cancelled');
  assert.equal((await productNamed('Leather wallet')).stock, stock);
  await paymentSucceeded({ sessionId: sandboxId(paymentUrl), paymentId: 'late', amount: order.total, last4: '4242' });
  order = await ok('customer', 'GET', `/orders/${orderId}`);
  assert.equal(order.status, 'cancelled'); assert.equal(order.paymentStatus, 'refunded');
});

test('Stripe adapter: amount in paisa, signed webhook, refund', async () => {
  const { orderId, paymentUrl } = (await buy('customer', [['Notebook set of 3', 1]], 'stripe')).body;
  assert.equal(paymentUrl, 'https://checkout.stripe.com/test');
  const sent = stripeCalls.find((c) => c.path.endsWith('/checkout/sessions')).body;
  assert.equal(sent.get('line_items[0][price_data][unit_amount]'), '105000');
  const t = await M.Transaction.findOne({ order: orderId }).lean();
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'checkout.session.completed', data: { object: { id: t.gatewaySession, payment_status: 'paid', payment_intent: 'pi_1', amount_total: 105000 } } });
  assert.equal((await call(null, 'POST', '/webhooks/stripe', payload, { 'stripe-signature': 'bad' })).status, 400);
  const signature = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
  for (let i = 0; i < 2; i++) await ok(null, 'POST', '/webhooks/stripe', payload, { 'stripe-signature': signature });
  let order = await ok('customer', 'GET', `/orders/${orderId}`);
  assert.equal(order.paymentStatus, 'paid');
  await ok('customer', 'POST', `/orders/${orderId}/cancel`, { packageId: order.packages[0]._id });
  order = await ok('customer', 'GET', `/orders/${orderId}`);
  assert.equal(order.paymentStatus, 'refunded');
  assert.equal(stripeCalls.find((c) => c.path.endsWith('/refunds')).body.get('payment_intent'), 'pi_1');
});

test('reviews: only after delivery, once, newest five are embedded', async () => {
  const kurta = await productNamed('Cotton kurta for men');
  await M.Review.deleteMany({ product: kurta._id, customer: (await ok('customer', 'GET', '/auth/me'))._id });
  await reconcile();
  assert.equal((await call('customer', 'POST', `/products/${kurta._id}/reviews`, { rating: 9 })).status, 400);
  await ok('customer', 'POST', `/products/${kurta._id}/reviews`, { rating: 5, comment: 'Test review' });
  assert.equal((await call('customer', 'POST', `/products/${kurta._id}/reviews`, { rating: 5 })).status, 409);
  const p = await productNamed('Cotton kurta for men');
  assert.equal(p.recentReviews[0].comment, 'Test review'); assert.ok(p.recentReviews.length <= 5);
  assert.equal(p.ratingCount, await M.Review.countDocuments({ product: p._id }));
});

test('computed statistics agree with the orders, and reconciliation repairs a wrong value', async () => {
  assert.deepEqual(await reconcile(), []);
  await M.Seller.updateOne({ storeName: 'Kitab Ghar' }, { $inc: { 'stats.totalRevenue': 999 } });
  const fixes = (await ok('admin', 'POST', '/admin/database/reconcile')).fixes;
  assert.equal(fixes.length, 1); assert.equal(fixes[0].stored - fixes[0].correct, 999);
  assert.deepEqual(await reconcile(), []);
});

test('reports add up to the computed totals', async () => {
  const { analytics, money } = await ok('admin', 'GET', '/admin/overview');
  const [stored] = await M.Seller.aggregate([{ $group: { _id: null, r: { $sum: '$stats.totalRevenue' }, n: { $sum: '$stats.netEarnings' } } }]);
  const sum = (rows) => rows.reduce((t, r) => t + r.revenue, 0);
  for (const rows of [analytics.yearly, analytics.byCategory, analytics.sellers]) assert.equal(sum(rows), stored.r);
  assert.equal(analytics.monthly.length, 12);
  assert.equal(money.payout, stored.n); assert.equal(money.commission, stored.r - stored.n);
});

test('indexes are used', async () => {
  await ok(null, 'POST', '/auth/register', { role: 'customer', name: 'No Orders', email: 'noorders@x.pk', phone: '03009998887', password: 'longenough' });
  const plans = await ok('admin', 'GET', '/admin/database/explain');
  assert.match(plans[0].withIndex.stages.join(), /IXSCAN/); assert.match(plans[0].withoutIndex.stages.join(), /COLLSCAN/);
  assert.match(plans[1].withIndex.stages.join(), /customer_1_createdAt/);
  assert.ok(plans.every((p) => p.withIndex.returned > 0));
  assert.match(plans[2].withIndex.stages.join(), /TEXT/);
});

test('admin: approve and suspend a store, block a user, manage riders', async () => {
  const s = await M.Seller.findOne({ storeName: 'Swat Woollens' }).lean();
  await ok('admin', 'POST', `/admin/sellers/${s._id}/status`, { status: 'approved' });
  assert.equal((await ok('pendingSeller', 'GET', '/seller/products')).total, 0);
  const g = await M.Seller.findOne({ storeName: 'Gadget Gali' }).lean();
  await ok('admin', 'POST', `/admin/sellers/${g._id}/status`, { status: 'suspended', reason: 'Test' });
  assert.equal((await ok(null, 'GET', '/products?store=gadget-gali')).total, 0);
  await ok('admin', 'POST', `/admin/sellers/${g._id}/status`, { status: 'approved' });
  const u = await M.User.findOne({ email: 'bilal@mart.test' }).lean();
  await ok('admin', 'PATCH', `/admin/users/${u._id}`, { isBlocked: true });
  assert.equal((await call('other', 'GET', '/orders')).status, 401);
  const r = { name: 'New Rider', phone: '03005556667', city: 'Lahore', vehicleType: 'bike', vehicleNumber: 'lea-1' };
  await ok('admin', 'POST', '/admin/riders', r);
  assert.equal((await call('admin', 'POST', '/admin/riders', r)).status, 409);
});

test('seller product form: create, edit without losing a sale, delete keeps history', async () => {
  const category = (await ok(null, 'GET', '/categories'))[0]._id;
  const f = { name: 'Test product', description: 'A product made by the test', price: 100, stock: 10, category, image: '' };
  const p = await ok('seller', 'POST', '/seller/products', f);
  assert.equal((await call('seller2', 'PUT', `/seller/products/${p._id}`, { ...f, stockWas: 10 })).status, 404);
  await M.Product.updateOne({ _id: p._id }, { stock: 9 });
  assert.equal((await call('seller', 'PUT', `/seller/products/${p._id}`, { ...f, stock: 20, stockWas: 10 })).status, 409);
  assert.equal((await ok('seller', 'PUT', `/seller/products/${p._id}`, { ...f, price: 120, stock: 10, stockWas: 10 })).stock, 9);
  assert.equal((await call('seller', 'POST', '/seller/products', { ...f, image: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call('seller', 'POST', '/seller/images', { data: 'data:image/png;base64,PHNjcmlwdD4=' })).status, 400);
  await ok('seller', 'DELETE', `/seller/products/${p._id}`);
  assert.equal((await call(null, 'GET', `/products/${p._id}`)).status, 404);
});

test('customer dashboard and review pages', async () => {
  const d = await ok('customer', 'GET', '/my-overview');
  const me = (await ok('customer', 'GET', '/auth/me'))._id;
  assert.equal(d.orders, await M.Order.countDocuments({ customer: me }));
  const orders = await M.Order.find({ customer: me }).lean();
  assert.equal(d.spent, orders.flatMap((o) => o.packages).filter((p) => p.status === 'delivered').reduce((t, p) => t + p.total, 0));
  for (const p of d.awaitingReview) assert.equal(await M.Review.countDocuments({ customer: me, product: p._id }), 0);
  assert.equal((await call('seller', 'GET', '/my-overview')).status, 403);
  assert.equal((await ok('customer', 'GET', '/my-reviews')).total, d.reviews);
  const mine = await M.Seller.findOne({ storeName: 'Noor Textiles' }).lean();
  assert.equal((await ok('seller', 'GET', '/seller/reviews')).total, await M.Review.countDocuments({ seller: mine._id }));
  const all = await ok('admin', 'GET', '/admin/reviews?rating=5');
  assert.ok(all.items.every((r) => r.rating === 5));
  await ok('admin', 'DELETE', `/reviews/${all.items[0]._id}`);
  assert.deepEqual(await reconcile(), []);
});

test('offers, wishlist, related products and the document browser', async () => {
  const deals = (await ok(null, 'GET', '/products?deals=1&sort=discount')).items;
  assert.ok(deals.length && deals.every((p, i) => p.oldPrice > p.price && (!i || deals[i - 1].discountPercent >= p.discountPercent)));
  const belt = await productNamed('Leather belt');
  await ok('customer', 'PUT', `/wishlist/${belt._id}`, { saved: true }); await ok('customer', 'PUT', `/wishlist/${belt._id}`, { saved: true });
  const list = await ok('customer', 'GET', '/wishlist');
  assert.equal(list.filter((p) => p.name === 'Leather belt').length, 1); assert.equal(list[0].name, 'Leather belt');
  assert.ok(!(await ok('customer', 'PUT', `/wishlist/${belt._id}`, { saved: false })).includes(String(belt._id)));
  const detail = await ok(null, 'GET', `/products/${belt._id}`);
  assert.ok(detail.related.length && detail.related.every((p) => p._id !== String(belt._id)));
  const users = await ok('admin', 'GET', '/admin/database/documents/users');
  assert.ok(users.total >= 25 && !JSON.stringify(users).includes('passwordHash'));
  assert.equal((await call('seller', 'GET', '/admin/database/documents/users')).status, 403);
  const category = (await ok(null, 'GET', '/categories'))[0]._id;
  const f = { name: 'Offer test', description: 'A product made by the test', price: 750, oldPrice: 1000, stock: 1, category, image: '' };
  assert.equal((await ok('seller', 'POST', '/seller/products', f)).discountPercent, 25);
  assert.equal((await call('seller', 'POST', '/seller/products', { ...f, oldPrice: 700 })).status, 400);
});
