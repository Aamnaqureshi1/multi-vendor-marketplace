import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const dataDir = process.env.DATA_DIR || path.join(root, '.data');
fs.mkdirSync(dataDir, { recursive: true });

// If no secret is configured, create one once and keep it, so logins survive a restart.
function secret(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(dataDir, name.toLowerCase());
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

const port = Number(process.env.PORT || 4000);

export const config = {
  root,
  dataDir,
  uploadsDir: path.join(root, 'uploads'),
  port,
  mongoUri: process.env.MONGODB_URI || '',
  jwtSecret: secret('JWT_SECRET'),
  sandboxSecret: secret('SANDBOX_GATEWAY_SECRET'),
  clientUrl: process.env.CLIENT_URL || `http://localhost:${port}`,
  stripeKey: process.env.STRIPE_SECRET_KEY || '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  demoMode: process.env.DEMO_MODE !== 'false',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
  deliveryFee: 150, // rupees, per seller package
  commissionRate: 0.1, // marketplace share of each delivered package
  paymentHoldMinutes: 35, // how long stock is held for an unpaid online order
  riderCapacity: 5, // packages one rider can carry at a time
};
fs.mkdirSync(config.uploadsDir, { recursive: true });

if (config.stripeKey && !/^(sk|rk)_test_/.test(config.stripeKey)) {
  throw new Error('STRIPE_SECRET_KEY must be a test key (sk_test_...). This is a student project; do not use a live key.');
}
