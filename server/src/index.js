import { app } from './app.js';
import { config } from './config.js';
import { connect, disconnect } from './db.js';
import { User } from './models.js';
import { seed } from './seed.js';
import { housekeeping } from './services/orders.js';
import { gateways } from './services/gateways.js';

try {
  await connect();
  if (config.demoMode && !await User.exists({})) await seed();
} catch (e) {
  console.error(`\nCould not start the database: ${e.message}\n`);
  await disconnect().catch(() => {});
  process.exit(1);
}
const tick = () => housekeeping().catch((e) => console.error('Housekeeping failed:', e.message));
const timer = setInterval(tick, 60000);
tick();
const server = app.listen(config.port, (err) => {
  if (err) { console.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is busy. Set another PORT in server/.env.` : err.message); disconnect().finally(() => process.exit(1)); return; }
  console.log(`Payment gateways: ${Object.keys(gateways).join(', ')}, cash on delivery`);
  console.log(`\n  MultiMart marketplace is running: http://localhost:${config.port}\n`);
});
let stopping = false;
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  server.close();
  server.closeAllConnections();
  disconnect().finally(() => process.exit(0));
});
