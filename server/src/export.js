// "npm run export": writes every collection to database-export/ as JSON.
// Compass (Add data > Import) and mongoimport --jsonArray can read the files.
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from './config.js';
import { connect, disconnect } from './db.js';
import { ALL_MODELS } from './models.js';

try {
  await connect();
  const dir = path.resolve(config.root, '../database-export');
  fs.mkdirSync(dir, { recursive: true });
  for (const m of ALL_MODELS) {
    const docs = await m.collection.find().sort({ _id: 1 }).toArray();
    fs.writeFileSync(path.join(dir, `${m.collection.name}.json`), mongoose.mongo.BSON.EJSON.stringify(docs, null, 1));
    console.log(`${m.collection.name}: ${docs.length} documents`);
  }
  console.log(`Saved in ${dir}`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
await disconnect();
