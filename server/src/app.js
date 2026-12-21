import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { router as auth, duplicateMessage } from './routes/auth.js';
import { router as shop } from './routes/shop.js';
import { router as orders } from './routes/orders.js';
import { router as seller } from './routes/seller.js';
import { router as admin } from './routes/admin.js';

export const app = express();
app.disable('x-powered-by');
app.use(helmet({
  strictTransportSecurity: false, // the project runs on http://localhost
  contentSecurityPolicy: { directives: { imgSrc: ["'self'", 'data:', 'blob:', 'https:'], upgradeInsecureRequests: null } },
}));
app.use(express.json({ limit: '3mb', verify: (req, res, buf) => { if (req.url.includes('/webhooks/')) req.rawBody = buf; } }));
app.use((req, res, next) => { req.body ??= {}; next(); });

app.use('/api/auth', auth);
app.use('/api/seller', seller);
app.use('/api/admin', admin);
app.use('/api', shop, orders);
app.use('/api', (req, res) => res.status(404).json({ error: 'This address does not exist.' }));
app.use('/uploads', express.static(config.uploadsDir));

const dist = path.resolve(config.root, '../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*page}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.code === 11000) return res.status(409).json({ error: err.keyPattern?.phone ? 'This phone number is already saved.' : err.keyPattern?.vehicleNumber ? 'This vehicle number is already saved.' : duplicateMessage(err) });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The picture is too large. Use one under 2 MB.' });
  const status = err.status || (err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Something went wrong on the server. Try again.' : err.message });
});
