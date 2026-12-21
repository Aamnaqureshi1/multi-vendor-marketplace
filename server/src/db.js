import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from './config.js';
import { ALL_MODELS } from './models.js';
import { VALIDATORS } from './validators.js';

let localServer;

// No MONGODB_URI? Then run a private MongoDB replica set for this project. The first run downloads
// MongoDB; data is kept in server/.data/mongo. Transactions need a replica set, which this gives us.
async function startLocalMongo() {
  const port = Number(process.env.LOCAL_MONGO_PORT || 27018);
  const uri = `mongodb://127.0.0.1:${port}/multimart?replicaSet=rs0`;
  // Already started by another command of this project (for example "npm run seed" beside "npm start")?
  const running = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 800 }).asPromise().catch(() => null);
  if (running) { await running.close(); return uri; }

  const { MongoMemoryReplSet } = await import('mongodb-memory-server-core');
  const dbPath = path.join(config.dataDir, 'mongo');
  const firstRun = !fs.existsSync(dbPath);
  fs.mkdirSync(dbPath, { recursive: true });
  console.log(firstRun ? 'Starting local MongoDB (the first run downloads it, please wait)...' : 'Starting local MongoDB...');
  localServer = await MongoMemoryReplSet.create({
    replSet: { count: 1, name: 'rs0', storageEngine: 'wiredTiger' },
    binary: { version: process.env.MONGOMS_VERSION || '8.0.4' },
    instanceOpts: [{ dbPath, port, storageEngine: 'wiredTiger', launchTimeout: 60000 }],
  });
  return uri;
}

export async function connect(uri = config.mongoUri) {
  mongoose.set('strictQuery', true);
  mongoose.set('autoIndex', false);
  const target = uri || await startLocalMongo();
  await mongoose.connect(target, { serverSelectionTimeoutMS: 15000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error('This MongoDB is a standalone server, and transactions need a replica set. Leave MONGODB_URI empty, use Atlas, or see "Local MongoDB" in README.md.');
  }
  await prepare();
  if (!uri) console.log(`MongoDB Compass can connect to: mongodb://127.0.0.1:${process.env.LOCAL_MONGO_PORT || 27018}/?directConnection=true`);
}

// Creates collections, applies $jsonSchema validation and builds the indexes.
export async function prepare() {
  const db = mongoose.connection.db;
  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));
  for (const m of ALL_MODELS) {
    const name = m.collection.name;
    if (!existing.has(name)) await db.createCollection(name);
    await db.command({ collMod: name, validator: { $jsonSchema: VALIDATORS[name] }, validationLevel: 'strict', validationAction: 'error' });
    await m.syncIndexes();
  }
}

export async function disconnect() {
  await mongoose.disconnect();
  if (localServer) await localServer.stop({ doCleanup: false });
}
