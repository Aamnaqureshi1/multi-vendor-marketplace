import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { allow, approvedSeller } from '../auth.js';
import { config } from '../config.js';
import { fail, num, oid, oneOf, paged, paging, str } from '../lib.js';
import { Category, discountOf, Order, PACKAGE_STATUSES, Product, Review, Rider, Transaction } from '../models.js';
import { report } from '../services/analytics.js';
import { movePackage } from '../services/orders.js';
import { publicUser, storeFields } from './auth.js';

export const router = Router();
router.use(allow('seller'));

router.patch('/store', async (req, res) => {
  const f = storeFields(req.body);
  // The store name is its public address, so it stays fixed after registration.
  Object.assign(req.seller, { description: f.description, city: f.city });
  if (req.body.color) req.seller.color = /^#[0-9a-f]{6}$/i.test(req.body.color) ? req.body.color : fail(400, 'Choose a colour.');
  await req.seller.save();
  res.json(publicUser(req.user, req.seller));
});

router.use(approvedSeller);

router.get('/overview', async (req, res) => {
  const seller = req.seller._id;
  const [analytics, lowStock] = await Promise.all([
    report(seller),
    Product.find({ seller, isActive: true, stock: { $lte: 5 } }).sort({ stock: 1 }).limit(8).select('name stock image').lean(),
  ]);
  res.json({ stats: req.seller.stats, analytics, lowStock });
});

router.get('/products', async (req, res) => {
  res.json(await paged(Product, { seller: req.seller._id, isActive: true }, { ...paging(req.query), sort: { createdAt: -1, _id: 1 }, select: '-recentReviews', populate: { path: 'category', select: 'name' } }));
});
async function productFields(b) {
  const price = num(b.price, 'Price', { min: 1, max: 1e7, int: true });
  const oldPrice = num(b.oldPrice, 'Old price', { min: 1, max: 1e7, int: true, optional: true }) ?? null;
  if (oldPrice !== null && oldPrice <= price) fail(400, 'The old price must be higher than the price now. Leave it empty for no discount.');
  const category = oid(b.category, 'Category');
  if (!await Category.exists({ _id: category })) fail(400, 'Choose a category.');
  const image = str(b.image, 'Image', { max: 500, optional: true });
  if (image && !/^(\/(products|uploads)\/[\w.-]+|https:\/\/\S+)$/.test(image)) fail(400, 'Image must be an uploaded picture or a link that starts with https://');
  return {
    category, image, name: str(b.name, 'Name', { min: 3, max: 100 }), description: str(b.description, 'Description', { min: 10, max: 2000 }),
    price, oldPrice, discountPercent: discountOf(price, oldPrice), stock: num(b.stock, 'Stock', { max: 100000, int: true }),
  };
}
router.post('/products', async (req, res) => {
  res.status(201).json(await Product.create({ ...await productFields(req.body), seller: req.seller._id }));
});
router.put('/products/:id', async (req, res) => {
  const { stock, ...fields } = await productFields(req.body);
  const filter = { _id: oid(req.params.id), seller: req.seller._id, isActive: true };
  // `stockWas` is what the seller saw. If a sale happened meanwhile, do not overwrite the new stock.
  if (stock !== num(req.body.stockWas, 'Previous stock', { int: true, max: 1e6 })) {
    filter.stock = Number(req.body.stockWas);
    fields.stock = stock;
  }
  const p = await Product.findOneAndUpdate(filter, fields, { returnDocument: 'after', runValidators: true });
  if (!p) fail(await Product.exists({ _id: filter._id, seller: filter.seller, isActive: true }) ? 409 : 404, 'The stock changed or the product was removed while you were editing. Reload and try again.');
  res.json(p);
});
router.delete('/products/:id', async (req, res) => {
  // Soft delete: old orders and reports still refer to the product.
  const r = await Product.updateOne({ _id: oid(req.params.id), seller: req.seller._id }, { isActive: false });
  if (!r.matchedCount) fail(404, 'Product not found.');
  res.json({ ok: true });
});

const SIGNATURES = { png: '89504e47', jpg: 'ffd8ff', webp: '52494646' };
router.post('/images', async (req, res) => {
  const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(str(req.body.data, 'Picture', { max: 3e6 })) || fail(400, 'Choose a PNG, JPG or WebP picture.');
  const bytes = Buffer.from(m[1], 'base64');
  const ext = Object.keys(SIGNATURES).find((k) => bytes.toString('hex', 0, 4).startsWith(SIGNATURES[k]) && (k !== 'webp' || bytes.toString('latin1', 8, 12) === 'WEBP')) || fail(400, 'This file is not a picture.');
  const name = `${crypto.randomUUID()}.${ext}`;
  await fs.writeFile(path.join(config.uploadsDir, name), bytes);
  res.status(201).json({ image: `/uploads/${name}` });
});

router.get('/orders', async (req, res) => {
  const seller = req.seller._id;
  const match = { seller, ...(req.query.status && { status: oneOf(req.query.status, PACKAGE_STATUSES, 'Status') }) };
  const p = await paged(Order, { packages: { $elemMatch: match }, status: { $ne: 'awaiting_payment' } }, { ...paging(req.query, 15), sort: { createdAt: -1 } });
  // A seller sees only the package that belongs to them.
  p.items = p.items.map((o) => ({
    _id: o._id, orderNumber: o.orderNumber, createdAt: o.createdAt, customerName: o.customerName, shippingAddress: o.shippingAddress,
    paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, package: o.packages.find((k) => k.seller.equals(seller)),
  }));
  res.json(p);
});
router.post('/orders/:id/status', async (req, res) => {
  await movePackage({
    orderId: oid(req.params.id), packageId: oid(req.body.packageId, 'Package'), sellerId: req.seller._id, by: req.seller.storeName,
    to: oneOf(req.body.status, PACKAGE_STATUSES, 'Status'), note: str(req.body.note, 'Note', { max: 200, optional: true }),
    riderId: req.body.riderId ? oid(req.body.riderId, 'Rider') : null,
  });
  res.json({ ok: true });
});
router.get('/riders', async (req, res) => {
  const riders = await Rider.find({ isActive: true, 'stats.activeDeliveries': { $lt: config.riderCapacity } }).sort({ city: 1, 'stats.activeDeliveries': 1 }).select('name city vehicleType vehicleNumber stats.activeDeliveries').lean();
  res.json(riders.map((r) => ({ ...r, capacity: config.riderCapacity })));
});
router.get('/transactions', async (req, res) => {
  res.json(await paged(Transaction, { seller: req.seller._id, type: { $in: ['commission', 'payout'] } }, { ...paging(req.query), sort: { createdAt: -1, _id: -1 }, select: 'reference type status amount orderNumber createdAt gateway' }));
});
router.get('/reviews', async (req, res) => {
  const rating = Number(req.query.rating);
  res.json(await paged(Review, { ...{ seller: req.seller._id }, ...(rating >= 1 && rating <= 5 && { rating }) }, { ...paging(req.query), sort: { createdAt: -1 }, populate: [{ path: 'product', select: 'name image' }, { path: 'seller', select: 'storeName' }] }));
});
