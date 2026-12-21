import mongoose from 'mongoose';
import { Router } from 'express';
import { allow } from '../auth.js';
import { escapeRegex, fail, inTransaction, oid, oneOf, paged, paging, phone, slugify, str } from '../lib.js';
import { ALL_MODELS, Category, Order, ORDER_STATUSES, PACKAGE_STATUSES, Product, Review, Rider, ROLES, Seller, Transaction, TXN_STATUSES, TXN_TYPES, User, VEHICLES } from '../models.js';
import { pipelines, reconcile, report } from '../services/analytics.js';
import { movePackage } from '../services/orders.js';
import { settleRefund } from '../services/payments.js';

export const router = Router();
router.use(allow('admin'));
const search = (q, fields) => (typeof q === 'string' && q.trim() ? { $or: fields.map((f) => ({ [f]: { $regex: escapeRegex(q.trim().slice(0, 60)), $options: 'i' } })) } : {});

router.get('/overview', async (req, res) => {
  const [analytics, users, pendingSellers, activeRiders, totals, held] = await Promise.all([
    report(), User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    Seller.countDocuments({ status: 'pending' }), Rider.countDocuments({ isActive: true }),
    Transaction.aggregate([{ $match: { status: 'succeeded' } }, { $group: { _id: '$type', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    Transaction.countDocuments({ type: 'refund', status: 'failed' }),
  ]);
  const pick = (rows, k) => rows.find((r) => r._id === k);
  res.json({
    analytics, pendingSellers, activeRiders, failedRefunds: held,
    users: Object.fromEntries(ROLES.map((r) => [r, pick(users, r)?.count || 0])),
    money: Object.fromEntries(TXN_TYPES.map((t) => [t, pick(totals, t)?.amount || 0])),
  });
});

// ---------- users: customer / seller / admin ----------
router.get('/users', async (req, res) => {
  const role = oneOf(req.query.role || 'customer', ROLES, 'Role');
  const page = await paged(User, { role, ...search(req.query.q, ['name', 'email']) }, { ...paging(req.query), sort: { createdAt: -1 } });
  if (role === 'seller') {
    const stores = new Map((await Seller.find({ user: { $in: page.items.map((u) => u._id) } }).lean()).map((s) => [String(s.user), s]));
    page.items = page.items.map((u) => ({ ...u, store: stores.get(String(u._id)) }));
  }
  res.json(page);
});
router.patch('/users/:id', async (req, res) => {
  if (typeof req.body.isBlocked !== 'boolean') fail(400, 'Choose block or unblock.');
  const id = oid(req.params.id);
  if (id.equals(req.user._id)) fail(400, 'You cannot block your own account.');
  const u = await User.findByIdAndUpdate(id, { isBlocked: req.body.isBlocked });
  if (!u) fail(404, 'User not found.');
  res.json({ ok: true });
});
router.post('/sellers/:id/status', async (req, res) => {
  const status = oneOf(req.body.status, ['approved', 'rejected', 'suspended'], 'Status');
  const statusReason = str(req.body.reason, 'Reason', { max: 200, optional: status === 'approved' });
  await inTransaction(async (session) => {
    const s = await Seller.findByIdAndUpdate(oid(req.params.id), { status, statusReason }, { session });
    if (!s) fail(404, 'Seller not found.');
    await Product.updateMany({ seller: s._id }, { isListed: status === 'approved' }, { session });
  });
  res.json({ ok: true });
});

// ---------- categories and products ----------
const categoryFields = (b) => {
  const name = str(b.name, 'Name', { min: 2, max: 40 });
  return { name, slug: slugify(name) || fail(400, 'Name must contain English letters.'), description: str(b.description, 'Description', { max: 200, optional: true }) };
};
router.post('/categories', async (req, res) => res.status(201).json(await Category.create(categoryFields(req.body))));
router.put('/categories/:id', async (req, res) => res.json(await Category.findByIdAndUpdate(oid(req.params.id), categoryFields(req.body), { returnDocument: 'after' }) || fail(404, 'Category not found.')));
router.delete('/categories/:id', async (req, res) => {
  const _id = oid(req.params.id);
  if (await Product.exists({ category: _id })) fail(409, 'This category has products, so it cannot be deleted.');
  await Category.deleteOne({ _id });
  res.json({ ok: true });
});
router.get('/products', async (req, res) => {
  res.json(await paged(Product, { isActive: true, ...search(req.query.q, ['name']) }, { ...paging(req.query), sort: { createdAt: -1, _id: 1 }, select: '-recentReviews', populate: [{ path: 'seller', select: 'storeName' }, { path: 'category', select: 'name' }] }));
});
router.delete('/products/:id', async (req, res) => {
  const r = await Product.updateOne({ _id: oid(req.params.id) }, { isActive: false });
  if (!r.matchedCount) fail(404, 'Product not found.');
  res.json({ ok: true });
});

// ---------- riders ----------
const riderFields = (b) => ({
  name: str(b.name, 'Name', { min: 2, max: 60 }), phone: phone(b.phone), city: str(b.city, 'City', { max: 40 }),
  vehicleType: oneOf(b.vehicleType, VEHICLES, 'Vehicle'), vehicleNumber: str(b.vehicleNumber, 'Vehicle number', { min: 3, max: 15 }).toUpperCase(),
});
router.get('/riders', async (req, res) => res.json(await paged(Rider, search(req.query.q, ['name', 'phone', 'city', 'vehicleNumber']), { ...paging(req.query), sort: { isActive: -1, name: 1 } })));
router.post('/riders', async (req, res) => res.status(201).json(await Rider.create(riderFields(req.body))));
router.put('/riders/:id', async (req, res) => {
  const update = typeof req.body.isActive === 'boolean' && !req.body.name ? { isActive: req.body.isActive } : riderFields(req.body);
  res.json(await Rider.findByIdAndUpdate(oid(req.params.id), update, { returnDocument: 'after' }) || fail(404, 'Rider not found.'));
});
router.get('/riders/:id/deliveries', async (req, res) => {
  const rider = oid(req.params.id);
  res.json(await Order.aggregate([
    { $match: { 'packages.rider.rider': rider } }, { $unwind: '$packages' }, { $match: { 'packages.rider.rider': rider } },
    { $sort: { 'packages.rider.assignedAt': -1 } }, { $limit: 25 },
    { $project: { orderNumber: 1, city: '$shippingAddress.city', storeName: '$packages.storeName', status: '$packages.status', assignedAt: '$packages.rider.assignedAt', deliveredAt: '$packages.deliveredAt' } },
  ]));
});

// ---------- orders and transactions ----------
router.get('/orders', async (req, res) => {
  res.json(await paged(Order, { ...(req.query.status && { status: oneOf(req.query.status, ORDER_STATUSES, 'Status') }), ...search(req.query.q, ['orderNumber', 'customerName']) }, { ...paging(req.query, 15), sort: { createdAt: -1 } }));
});
router.get('/riders-available', async (req, res) => res.json(await Rider.find({ isActive: true }).sort({ city: 1, name: 1 }).lean()));
router.post('/orders/:id/status', async (req, res) => {
  await movePackage({ orderId: oid(req.params.id), packageId: oid(req.body.packageId, 'Package'), by: `Admin (${req.user.name})`, to: oneOf(req.body.status, PACKAGE_STATUSES, 'Status'), note: str(req.body.note, 'Note', { max: 200, optional: true }), riderId: req.body.riderId ? oid(req.body.riderId, 'Rider') : null });
  res.json({ ok: true });
});
router.get('/transactions', async (req, res) => {
  const filter = {
    ...(req.query.type && { type: oneOf(req.query.type, TXN_TYPES, 'Type') }),
    ...(req.query.status && { status: oneOf(req.query.status, TXN_STATUSES, 'Status') }),
    ...search(req.query.q, ['reference', 'orderNumber']),
  };
  res.json(await paged(Transaction, filter, { ...paging(req.query), sort: { createdAt: -1, _id: -1 }, populate: [{ path: 'customer', select: 'name' }, { path: 'seller', select: 'storeName' }] }));
});
router.post('/transactions/:id/retry', async (req, res) => {
  const t = await Transaction.findOne({ _id: oid(req.params.id), type: 'refund', status: 'failed' });
  if (!t) fail(409, 'Only a failed refund can be tried again.');
  const done = await settleRefund(t._id);
  if (done.status !== 'succeeded') fail(502, `The gateway refused again: ${done.failureReason}`);
  res.json({ ok: true });
});

// ---------- database page: shows the MongoDB features at work ----------
router.get('/database', async (req, res) => {
  const db = mongoose.connection.db;
  const infos = new Map((await db.listCollections().toArray()).map((c) => [c.name, c]));
  res.json(await Promise.all(ALL_MODELS.map(async (m) => {
    const name = m.collection.name;
    const schema = infos.get(name)?.options?.validator?.$jsonSchema;
    return {
      name, documents: await m.countDocuments(),
      indexes: (await m.collection.indexes()).map((i) => ({ name: i.name, key: i.textIndexVersion ? Object.fromEntries(Object.keys(i.weights).map((k) => [k, 'text'])) : i.key, unique: Boolean(i.unique), partial: Boolean(i.partialFilterExpression) })),
      required: schema?.required || [], rules: Object.keys(schema?.properties || {}).length,
    };
  })));
});

// Read-only document browser. Password hashes never leave the server.
router.get('/database/documents/:name', async (req, res) => {
  const m = ALL_MODELS.find((x) => x.collection.name === req.params.name) || fail(404, 'Collection not found.');
  res.json(await paged(m, {}, { ...paging(req.query, 5), sort: { _id: -1 }, select: '-passwordHash' }));
});

function walk(plan, stages = []) {
  if (!plan) return stages;
  stages.push(plan.indexName ? `${plan.stage} (${plan.indexName})` : plan.stage);
  for (const s of [plan.inputStage, ...(plan.inputStages || [])]) if (s) walk(s, stages);
  return stages;
}
async function explain(cursor) {
  const e = await cursor.explain('executionStats');
  const plan = e.queryPlanner.winningPlan;
  return { stages: walk(plan.queryPlan || plan), documentsRead: e.executionStats.totalDocsExamined, keysRead: e.executionStats.totalKeysExamined, returned: e.executionStats.nReturned };
}
// Runs the same query with and without its index, so the saving is visible.
router.get('/database/explain', async (req, res) => {
  // Examples with real results: the category with the most products and the customer with the most orders.
  const largest = async (model, key) => (await model.aggregate([{ $group: { _id: `$${key}`, n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }, { $limit: 1 }]))[0]?._id;
  const category = await largest(Product, 'category');
  const customer = await largest(Order, 'customer');
  const products = Product.collection, orders = Order.collection;
  const byPrice = { category, price: { $gte: 500, $lte: 5000 } }, history = { customer };
  const [i1, s1, i2, s2, t] = await Promise.all([
    explain(products.find(byPrice)), explain(products.find(byPrice).hint({ $natural: 1 })),
    explain(orders.find(history).sort({ createdAt: -1 })), explain(orders.find(history).sort({ createdAt: -1 }).hint({ $natural: 1 })),
    explain(products.find({ $text: { $search: 'cotton' } })),
  ]);
  res.json([
    { title: 'Products of one category in a price range', query: 'products.find({ category, price: { $gte: 500, $lte: 5000 } })', withIndex: i1, withoutIndex: s1 },
    { title: 'Order history of one customer, newest first', query: 'orders.find({ customer }).sort({ createdAt: -1 })', withIndex: i2, withoutIndex: s2 },
    { title: 'Text search for "cotton"', query: "products.find({ $text: { $search: 'cotton' } })", withIndex: t, withoutIndex: null },
  ]);
});
router.get('/database/pipelines', (req, res) => res.json({
  'Monthly revenue': pipelines.revenueByPeriod(null, '%Y-%m'), 'Best-selling products': pipelines.bestSellers(),
  'Sales by category': pipelines.salesByCategory(), 'Orders by status': pipelines.ordersByStatus(), 'Seller comparison': pipelines.sellerComparison(),
}));
router.post('/database/reconcile', async (req, res) => res.json({ fixes: await reconcile() }));
router.get('/reviews', async (req, res) => {
  const rating = Number(req.query.rating);
  res.json(await paged(Review, { ...search(req.query.q, ['customerName', 'comment']), ...(rating >= 1 && rating <= 5 && { rating }) }, { ...paging(req.query), sort: { createdAt: -1 }, populate: [{ path: 'product', select: 'name image' }, { path: 'seller', select: 'storeName' }] }));
});
