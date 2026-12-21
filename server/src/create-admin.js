// Usage: node server/src/create-admin.js "Full Name" email@example.com 03001234567 "password"
import { connect, disconnect } from './db.js';
import { hashPassword } from './auth.js';
import { email, phone, str } from './lib.js';
import { User } from './models.js';

try {
  const [name, mail, mobile, password] = process.argv.slice(2);
  const user = { name: str(name, 'Name'), email: email(mail), phone: phone(mobile), role: 'admin' };
  user.passwordHash = await hashPassword(str(password, 'Password', { min: 8, max: 72 }));
  await connect();
  await User.create(user);
  console.log(`Admin ${user.email} created.`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
await disconnect();
