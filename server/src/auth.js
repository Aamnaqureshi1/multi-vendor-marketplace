import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { fail } from './lib.js';
import { Seller, User } from './models.js';

export const hashPassword = (p) => bcrypt.hash(p, 10);
export const checkPassword = (p, hash) => bcrypt.compare(p, hash);
export const signToken = (user) => jwt.sign({ sub: String(user._id) }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '7d' });

// Reads the user from the database on every request, so a blocked account stops working at once.
export async function loadUser(req) {
  const token = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (!token) return null;
  try {
    const { sub } = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    const user = await User.findById(sub);
    return user && !user.isBlocked ? user : null;
  } catch { return null; }
}

// allow('seller') -> only sellers; allow() -> anyone who is logged in.
export const allow = (...roles) => async (req, res, next) => {
  req.user = await loadUser(req);
  if (!req.user) fail(401, 'Log in to continue.');
  if (roles.length && !roles.includes(req.user.role)) fail(403, 'Your account does not have access to this.');
  if (req.user.role === 'seller') req.seller = await Seller.findOne({ user: req.user._id });
  next();
};
export const approvedSeller = (req, res, next) => {
  if (req.seller?.status !== 'approved') fail(403, 'Your store must be approved by the admin first.');
  next();
};
