import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { allow, checkPassword, hashPassword, signToken } from '../auth.js';
import { config } from '../config.js';
import { email, fail, inTransaction, oid, oneOf, phone, slugify, str } from '../lib.js';
import { Seller, User } from '../models.js';

export const router = Router();
const limiter = rateLimit({ windowMs: 15 * 60000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in 15 minutes.' } });

export const publicUser = (u, seller) => ({
  _id: u._id, name: u.name, email: u.email, phone: u.phone, role: u.role, addresses: u.addresses, wishlist: u.wishlist,
  ...(seller && { store: { _id: seller._id, storeName: seller.storeName, slug: seller.slug, description: seller.description, city: seller.city, color: seller.color, status: seller.status, statusReason: seller.statusReason, commissionRate: seller.commissionRate, stats: seller.stats } }),
});
const password = (v) => {
  if (typeof v !== 'string' || v.length < 8) fail(400, 'Password must be at least 8 characters.');
  if (Buffer.byteLength(v) > 72) fail(400, 'Password must be at most 72 characters.');
  return v;
};
const COLORS = ['#0B6E6E', '#C2185B', '#1F4E9E', '#C2500F', '#6B3FA0', '#2E7D32'];
export const storeFields = (b) => ({
  storeName: str(b.storeName, 'Store name', { min: 3, max: 40 }),
  description: str(b.description, 'Store description', { max: 400, optional: true }),
  city: str(b.city, 'City', { max: 40 }),
});
export const duplicateMessage = (e) => ({ email: 'An account with this email already exists.', storeName: 'This store name is already taken.', slug: 'This store name is already taken.' }[Object.keys(e.keyPattern || {})[0]] || 'This record already exists.');

router.post('/register', limiter, async (req, res) => {
  const b = req.body;
  const role = oneOf(b.role, ['customer', 'seller'], 'Account type'); // an admin can never be created from here
  const fields = { name: str(b.name, 'Name', { min: 2, max: 60 }), email: email(b.email), phone: phone(b.phone), role };
  const passwordHash = await hashPassword(password(b.password));
  const store = role === 'seller' ? storeFields(b) : null;
  if (store && !slugify(store.storeName)) fail(400, 'Store name must contain English letters or numbers.');
  const { user, seller } = await inTransaction(async (session) => {
    const [user] = await User.create([{ ...fields, passwordHash }], { session });
    if (!store) return { user };
    const [seller] = await Seller.create([{ ...store, user: user._id, slug: slugify(store.storeName), color: COLORS[Math.floor(Math.random() * COLORS.length)], commissionRate: config.commissionRate }], { session });
    return { user, seller };
  });
  res.status(201).json({ token: signToken(user), user: publicUser(user, seller) });
});

const dummyHash = await hashPassword('no such user');
router.post('/login', limiter, async (req, res) => {
  const user = await User.findOne({ email: email(req.body.email) }).select('+passwordHash');
  const ok = await checkPassword(String(req.body.password || ''), user?.passwordHash || dummyHash);
  if (!user || !ok) fail(401, 'Email or password is wrong.');
  if (user.isBlocked) fail(403, 'This account is blocked. Contact the marketplace admin.');
  res.json({ token: signToken(user), user: publicUser(user, user.role === 'seller' ? await Seller.findOne({ user: user._id }) : null) });
});

router.get('/me', allow(), (req, res) => res.json(publicUser(req.user, req.seller)));

router.patch('/me', allow(), async (req, res) => {
  req.user.name = str(req.body.name, 'Name', { min: 2, max: 60 });
  req.user.phone = phone(req.body.phone);
  await req.user.save();
  res.json(publicUser(req.user, req.seller));
});

router.post('/password', limiter, allow(), async (req, res) => {
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!await checkPassword(String(req.body.current || ''), user.passwordHash)) fail(400, 'Your current password is wrong.');
  user.passwordHash = await hashPassword(password(req.body.next));
  await user.save();
  res.json({ ok: true });
});

router.post('/addresses', allow(), async (req, res) => {
  if (req.user.addresses.length >= 10) fail(400, 'You can save up to 10 addresses.');
  req.user.addresses.push({ label: str(req.body.label, 'Label', { max: 30 }), line: str(req.body.line, 'Address', { min: 5, max: 200 }), city: str(req.body.city, 'City', { max: 40 }), phone: phone(req.body.phone) });
  await req.user.save();
  res.status(201).json(publicUser(req.user, req.seller));
});
router.delete('/addresses/:id', allow(), async (req, res) => {
  req.user.addresses.pull(oid(req.params.id));
  await req.user.save();
  res.json(publicUser(req.user, req.seller));
});
