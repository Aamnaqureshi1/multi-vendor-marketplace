// Public catalogue, reviews and the shopping cart.
import { Router } from 'express';
import { allow, loadUser } from '../auth.js';
import { escapeRegex, fail, num, oid, paged, paging, str } from '../lib.js';
import { Cart, Category, Product, Review, Seller, User } from '../models.js';
import { addReview, hasReceived, removeReview } from '../services/reviews.js';

export const router = Router();
const visible = { isActive: true, isListed: true };
const SORTS = { discount: { discountPercent: -1, _id: 1 }, popular: { soldCount: -1, _id: 1 }, newest: { createdAt: -1, _id: 1 }, price_low: { price: 1, _id: 1 }, price_high: { price: -1, _id: 1 }, rating: { averageRating: -1, ratingCount: -1, _id: 1 } };
const one = (v) => (typeof v === 'string' ? v : undefined);

router.get('/categories', async (req, res) => {
  res.json(await Category.aggregate([
    { $lookup: { from: 'products', localField: '_id', foreignField: 'category', pipeline: [{ $match: visible }, { $sort: { soldCount: -1 } }, { $group: { _id: null, n: { $sum: 1 }, image: { $first: '$image' } } }], as: 'c' } },
    { $project: { name: 1, slug: 1, description: 1, productCount: { $ifNull: [{ $first: '$c.n' }, 0] }, image: { $first: '$c.image' } } },
    { $sort: { name: 1 } },
  ]));
});

router.get('/stores', async (req, res) => {
  res.json(await Seller.aggregate([
    { $match: { status: 'approved' } },
    { $lookup: { from: 'products', localField: '_id', foreignField: 'seller', pipeline: [{ $match: visible }, { $sort: { soldCount: -1 } }, { $project: { name: 1, image: 1 } }], as: 'products' } },
    { $project: { storeName: 1, slug: 1, description: 1, city: 1, color: 1, averageRating: '$stats.averageRating', ratingCount: '$stats.ratingCount', completedOrders: '$stats.completedOrders', productCount: { $size: '$products' }, products: { $slice: ['$products', 3] } } },
    { $sort: { completedOrders: -1, storeName: 1 } },
  ]));
});
router.get('/stores/:slug', async (req, res) => {
  const s = await Seller.findOne({ slug: req.params.slug, status: 'approved' }).select('storeName slug description city color stats.averageRating stats.ratingCount stats.completedOrders createdAt').lean();
  res.json(s || fail(404, 'Store not found.'));
});

router.get('/products', async (req, res) => {
  const q = one(req.query.q)?.trim().slice(0, 80);
  const filter = { ...visible };
  if (one(req.query.category)) filter.category = (await Category.findOne({ slug: req.query.category }).lean())?._id || null;
  if (one(req.query.store)) filter.seller = (await Seller.findOne({ slug: req.query.store }).lean())?._id || null;
  const min = num(one(req.query.min), 'Minimum price', { optional: true }), max = num(one(req.query.max), 'Maximum price', { optional: true });
  if (min !== undefined || max !== undefined) filter.price = { ...(min !== undefined && { $gte: min }), ...(max !== undefined && { $lte: max }) };
  if (req.query.deals === '1') filter.discountPercent = { $gt: 0 };
  if (req.query.inStock === '1') filter.stock = { $gt: 0 };
  const opts = { ...paging(req.query, 12), sort: SORTS[req.query.sort] || SORTS.popular, select: '-recentReviews', populate: [{ path: 'seller', select: 'storeName slug color' }, { path: 'category', select: 'name slug' }] };
  if (!q) return res.json(await paged(Product, filter, opts));
  // Text index first. It matches whole words, so fall back to "contains" for a half-typed word.
  const byText = await paged(Product, { ...filter, $text: { $search: q } }, { ...opts, sort: SORTS[req.query.sort] || { score: { $meta: 'textScore' } } });
  if (byText.total) return res.json(byText);
  res.json(await paged(Product, { ...filter, name: { $regex: escapeRegex(q), $options: 'i' } }, opts));
});

router.get('/products/:id', async (req, res) => {
  const p = await Product.findOne({ _id: oid(req.params.id), ...visible }).populate('seller', 'storeName slug color city stats.averageRating stats.ratingCount').populate('category', 'name slug').lean();
  if (!p) fail(404, 'This product is not available.');
  const user = await loadUser(req);
  const canReview = user?.role === 'customer' && !await Review.exists({ product: p._id, customer: user._id }) && await hasReceived(user._id, p._id);
  const related = await Product.find({ ...visible, category: p.category._id, _id: { $ne: p._id } }).sort({ soldCount: -1 }).limit(5).select('-recentReviews').populate('seller', 'storeName slug color').lean();
  res.json({ ...p, canReview, related });
});

router.get('/products/:id/reviews', async (req, res) => {
  res.json(await paged(Review, { product: oid(req.params.id) }, { ...paging(req.query, 10), sort: { createdAt: -1 }, select: 'customerName rating comment createdAt customer' }));
});
router.post('/products/:id/reviews', allow('customer'), async (req, res) => {
  res.status(201).json(await addReview(req.user, oid(req.params.id), num(req.body.rating, 'Rating', { min: 1, max: 5, int: true }), str(req.body.comment, 'Comment', { max: 600, optional: true })));
});
router.delete('/reviews/:id', allow('customer', 'admin'), async (req, res) => {
  await removeReview(oid(req.params.id), req.user.role === 'customer' ? req.user._id : null);
  res.json({ ok: true });
});

// ---------- wishlist: product references embedded in the user ----------
router.get('/wishlist', allow('customer'), async (req, res) => {
  const products = await Product.find({ _id: { $in: req.user.wishlist }, ...visible }).select('-recentReviews').populate('seller', 'storeName slug color').lean();
  const place = new Map(req.user.wishlist.map((id, i) => [String(id), i]));
  res.json(products.sort((a, b) => place.get(String(b._id)) - place.get(String(a._id))));
});
router.put('/wishlist/:productId', allow('customer'), async (req, res) => {
  const product = oid(req.params.productId);
  const saved = req.body.saved === true;
  if (saved && !await Product.exists({ _id: product, ...visible })) fail(404, 'This product is not available.');
  if (saved && req.user.wishlist.length >= 100) fail(400, 'Your wishlist is full. Remove something first.');
  const u = await User.findByIdAndUpdate(req.user._id, saved ? { $addToSet: { wishlist: product } } : { $pull: { wishlist: product } }, { returnDocument: 'after' }).lean();
  res.json(u.wishlist);
});

// ---------- cart ----------
async function cartView(userId) {
  const cart = await Cart.findOne({ user: userId }).populate({ path: 'items.product', select: 'name image price stock isActive isListed seller', populate: { path: 'seller', select: 'storeName slug color' } }).lean();
  const items = (cart?.items || []).filter((i) => i.product).map(({ product: p, quantity }) => ({
    product: p, quantity, lineTotal: p.price * quantity,
    problem: !p.isActive || !p.isListed ? 'No longer sold' : p.stock < quantity ? (p.stock ? `Only ${p.stock} left` : 'Out of stock') : null,
  }));
  return { items, count: items.reduce((t, i) => t + i.quantity, 0) };
}
router.get('/cart', allow('customer'), async (req, res) => res.json(await cartView(req.user._id)));

// Sets the quantity of one product; 0 removes it.
router.put('/cart/:productId', allow('customer'), async (req, res) => {
  const product = oid(req.params.productId);
  const quantity = num(req.body.quantity, 'Quantity', { min: 0, max: 99, int: true });
  const user = req.user._id;
  if (quantity === 0) {
    await Cart.updateOne({ user }, { $pull: { items: { product } } });
    return res.json(await cartView(user));
  }
  const p = await Product.findOne({ _id: product, ...visible }).lean();
  if (!p) fail(404, 'This product is not available.');
  if (p.stock < quantity) fail(409, p.stock ? `Only ${p.stock} in stock.` : 'This product is out of stock.');
  await Cart.updateOne({ user }, { $setOnInsert: { items: [] } }, { upsert: true });
  const changed = await Cart.updateOne({ user, 'items.product': product }, { $set: { 'items.$.quantity': quantity } });
  if (!changed.matchedCount) await Cart.updateOne({ user, 'items.product': { $ne: product } }, { $push: { items: { product, quantity } } });
  res.json(await cartView(user));
});
