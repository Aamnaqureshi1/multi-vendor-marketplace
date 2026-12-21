import crypto from 'node:crypto';
import mongoose from 'mongoose';

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

// Input readers. Each one returns a plain value of the right type or throws a 400,
// so an object such as {"$gt": ""} can never reach a MongoDB query.
export function str(value, label, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional || min === 0) return '';
    fail(400, `${label} is required.`);
  }
  if (typeof value !== 'string') fail(400, `${label} must be text.`);
  const v = value.trim();
  if (v.length < min) fail(400, min === 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`);
  if (v.length > max) fail(400, `${label} must be at most ${max} characters.`);
  return v;
}
export function num(value, label, { min = 0, max = 1e8, int = false, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    fail(400, `${label} is required.`);
  }
  const v = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(v)) fail(400, `${label} must be a number.`);
  if (int && !Number.isInteger(v)) fail(400, `${label} must be a whole number.`);
  if (v < min || v > max) fail(400, `${label} must be between ${min} and ${max}.`);
  return v;
}
export function oid(value, label = 'Id') {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) fail(400, `${label} is not valid.`);
  return new mongoose.Types.ObjectId(value);
}
export function oneOf(value, list, label) {
  if (!list.includes(value)) fail(400, `${label} must be one of: ${list.join(', ')}.`);
  return value;
}
export function email(value) {
  const v = str(value, 'Email', { max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(400, 'Enter a valid email address.');
  return v;
}
export function phone(value, label = 'Phone') {
  const v = str(value, label, { max: 20 }).replace(/[\s-]/g, '');
  if (!/^(\+92|0)3\d{9}$/.test(v)) fail(400, `${label} must be a Pakistani mobile number, for example 03001234567.`);
  return v.replace(/^\+92/, '0');
}
export const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const code = (prefix) => `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

export function paging(query, size = 20) {
  const page = Math.max(1, Math.min(10000, parseInt(query.page, 10) || 1));
  return { page, limit: size, skip: (page - 1) * size };
}
export async function paged(model, filter, { sort, page, limit, skip, populate, select }) {
  let q = model.find(filter).sort(sort).skip(skip).limit(limit).lean();
  if (populate) q = q.populate(populate);
  if (select) q = q.select(select);
  const [items, total] = await Promise.all([q, model.countDocuments(filter)]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

// Runs work inside a multi-document ACID transaction. MongoDB retries it on a write conflict.
export const inTransaction = (work) => mongoose.connection.transaction(work, {
  readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary',
});
