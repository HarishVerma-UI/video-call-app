// User persistence. Two interchangeable implementations behind one interface:
//   - MongoDB (official driver) when MONGODB_URI is set — use this for real.
//   - In-memory for tests and quick local tries without a database.
//
// Interface:
//   create({ name, email, passwordHash, role?, provider?, providerId? }) -> user  (throws DuplicateEmailError)
//   findByEmail(email) -> user | null                 (email already lower-cased)
//   findById(id) -> user | null
//   findByProvider(provider, providerId) -> user | null
//   recordLogin(id) -> void
//   updateProfile(id, { name?, email? }) -> user     (throws DuplicateEmailError)
//   adminUpdate(id, { name?, email?, role?, passwordHash? }) -> user  (throws DuplicateEmailError)
//   setPassword(id, passwordHash, { revokeSessions }) -> user  (by default bumps tokenVersion)
//   setRole(id, role) -> user
//   list({ limit?, skip?, search? }) -> user[]        (newest first; for the admin dashboard)
//   count({ search? }) -> number
//   remove(id) -> boolean
//   ping() -> void
//   close() -> void
//
// A "user" is { id, name, email, passwordHash, role, provider, providerId,
//               tokenVersion, createdAt, lastLoginAt }.
// passwordHash is null for accounts created via social login only.
// role is 'user' or 'admin'. provider is 'google' | 'github' | 'facebook' | null.
// tokenVersion is copied into every JWT; bumping it invalidates older tokens.

import { randomBytes } from 'node:crypto';
import { isSuperAdmin, normalizeRole } from '../auth/roles.js';

export class DuplicateEmailError extends Error {
  constructor() {
    super('An account with this email already exists.');
  }
}

function userSearchPattern(search) {
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, 'i');
}

/** Build a Mongo filter for the admin user list: text search + canonical-role filter
    (accounting for legacy stored roles: 'admin'→super_admin, 'user'/absent→member). */
function userListFilter(search = '', role = '') {
  const and = [];
  const q = String(search).trim();
  if (q) { const p = userSearchPattern(q); and.push({ $or: [{ name: p }, { email: p }, { role: p }] }); }
  if (role === 'recruiter') and.push({ role: 'recruiter' });
  else if (role === 'super_admin') and.push({ role: { $in: ['super_admin', 'admin'] } });
  else if (role === 'member') and.push({ role: { $nin: ['recruiter', 'super_admin', 'admin'] } });
  return and.length ? { $and: and } : {};
}

/** Shape sent to clients — never includes the password hash. */
export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email ?? '',
    role: normalizeRole(u.role),
    hasPassword: !!u.passwordHash,
    provider: u.provider ?? null,
    recruiterApplication: u.recruiterApplication ?? null,
    permissions: Array.isArray(u.permissions) ? u.permissions : [],
    createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : u.createdAt,
    lastLoginAt: u.lastLoginAt instanceof Date ? u.lastLoginAt.toISOString() : (u.lastLoginAt ?? null),
  };
}

// ---------------------------------------------------------------------------
export function createMemoryUserStore() {
  const byId = new Map();
  const byEmail = new Map();
  return {
    kind: 'memory',
    async create({ name, email, passwordHash, role = 'member', provider = null, providerId = null, recruiterApplication = null, consentAt = null }) {
      if (email && byEmail.has(email)) throw new DuplicateEmailError();
      const now = new Date();
      const user = {
        id: randomBytes(12).toString('hex'),
        name,
        email,
        passwordHash: passwordHash ?? null,
        role,
        provider,
        providerId,
        recruiterApplication,
        consentAt,
        passwordReset: null,
        tokenVersion: 0,
        createdAt: now,
        lastLoginAt: null,
      };
      byId.set(user.id, user);
      if (email) byEmail.set(email, user);
      return { ...user };
    },
    async findByEmail(email) {
      const u = byEmail.get(email);
      return u ? { ...u } : null;
    },
    async findById(id) {
      const u = byId.get(id);
      return u ? { ...u } : null;
    },
    async findByProvider(provider, providerId) {
      for (const u of byId.values()) if (u.provider === provider && u.providerId === providerId) return { ...u };
      return null;
    },
    async recordLogin(id) {
      const u = byId.get(id);
      if (u) u.lastLoginAt = new Date();
    },
    async updateProfile(id, { name, email }) {
      const u = byId.get(id);
      if (!u) return null;
      if (email && email !== u.email) {
        if (byEmail.has(email)) throw new DuplicateEmailError();
        byEmail.delete(u.email);
        u.email = email;
        byEmail.set(email, u);
      }
      if (name) u.name = name;
      return { ...u };
    },
    async adminUpdate(id, { name, email, role, passwordHash, recruiterApplication, permissions }) {
      const u = byId.get(id);
      if (!u) return null;
      if (email && email !== u.email) {
        if (byEmail.has(email)) throw new DuplicateEmailError();
        byEmail.delete(u.email);
        u.email = email;
        byEmail.set(email, u);
      }
      if (name) u.name = name;
      if (role) u.role = role;
      if (recruiterApplication !== undefined) u.recruiterApplication = recruiterApplication;
      if (permissions !== undefined) u.permissions = permissions;
      if (passwordHash !== undefined) {
        u.passwordHash = passwordHash;
        u.tokenVersion = (u.tokenVersion ?? 0) + 1; // force re-login on password reset
      }
      return { ...u };
    },
    async setPassword(id, passwordHash, { revokeSessions = true } = {}) {
      const u = byId.get(id);
      if (!u) return null;
      u.passwordHash = passwordHash;
      u.passwordReset = null; // any pending reset token is now spent
      if (revokeSessions) u.tokenVersion = (u.tokenVersion ?? 0) + 1;
      return { ...u };
    },
    // Store (or clear with null) a one-time password-reset token on the account.
    async setResetToken(id, reset) {
      const u = byId.get(id);
      if (!u) return null;
      u.passwordReset = reset;
      return { ...u };
    },
    async findByResetHash(tokenHash) {
      for (const u of byId.values()) if (u.passwordReset?.tokenHash === tokenHash) return { ...u };
      return null;
    },
    async setRole(id, role) {
      const u = byId.get(id);
      if (!u) return null;
      u.role = role;
      return { ...u };
    },
    async list({ limit = 500, skip = 0, search = '', role = '' } = {}) {
      const query = search.trim().toLowerCase();
      return [...byId.values()]
        .filter((user) => !query || [user.name, user.email, normalizeRole(user.role)].some((value) => String(value ?? '').toLowerCase().includes(query)))
        .filter((user) => !role || normalizeRole(user.role) === role)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .slice(skip, skip + limit)
        .map((u) => ({ ...u }));
    },
    async count({ search = '', role = '' } = {}) {
      const query = search.trim().toLowerCase();
      return [...byId.values()].filter((user) =>
        (!query || [user.name, user.email, normalizeRole(user.role)].some((value) => String(value ?? '').toLowerCase().includes(query))) &&
        (!role || normalizeRole(user.role) === role),
      ).length;
    },
    async remove(id) {
      const u = byId.get(id);
      if (!u) return false;
      byId.delete(id);
      if (u.email) byEmail.delete(u.email);
      return true;
    },
    async ping() {},
    async close() {},
  };
}

// ---------------------------------------------------------------------------
/**
 * Wraps a MongoDB collection. Exported separately so tests can pass a fake
 * collection; production code uses connectMongoUserStore().
 * @param {import('mongodb').Collection} users
 * @param {typeof import('mongodb').ObjectId} ObjectId
 */
export function mongoUserStoreFromCollection(users, ObjectId, extra = {}) {
  const toUser = (doc) =>
    doc && {
      id: doc._id.toString(),
      name: doc.name,
      email: doc.email,
      passwordHash: doc.passwordHash ?? null,
      role: doc.role ?? 'user',
      provider: doc.provider ?? null,
      providerId: doc.providerId ?? null,
      recruiterApplication: doc.recruiterApplication ?? null,
      permissions: Array.isArray(doc.permissions) ? doc.permissions : [],
      passwordReset: doc.passwordReset ?? null,
      tokenVersion: doc.tokenVersion ?? 0,
      createdAt: doc.createdAt,
      lastLoginAt: doc.lastLoginAt ?? null,
    };
  const oid = (id) => (typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : null);

  return {
    kind: 'mongodb',
    async create({ name, email, passwordHash, role = 'member', provider = null, providerId = null, recruiterApplication = null, consentAt = null }) {
      const now = new Date();
      const doc = {
        name,
        email,
        passwordHash: passwordHash ?? null,
        role,
        provider,
        providerId,
        recruiterApplication,
        consentAt,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: null,
      };
      try {
        const res = await users.insertOne(doc);
        return toUser({ ...doc, _id: res.insertedId });
      } catch (err) {
        if (err?.code === 11000) throw new DuplicateEmailError(); // unique index on email
        throw err;
      }
    },
    async findByEmail(email) {
      return toUser(await users.findOne({ email }));
    },
    async findById(id) {
      const _id = oid(id);
      return _id ? toUser(await users.findOne({ _id })) : null;
    },
    async findByProvider(provider, providerId) {
      return toUser(await users.findOne({ provider, providerId }));
    },
    async recordLogin(id) {
      const _id = oid(id);
      if (_id) await users.updateOne({ _id }, { $set: { lastLoginAt: new Date() } });
    },
    async updateProfile(id, { name, email }) {
      const _id = oid(id);
      if (!_id) return null;
      const $set = { updatedAt: new Date() };
      if (name) $set.name = name;
      if (email) $set.email = email;
      try {
        await users.updateOne({ _id }, { $set });
      } catch (err) {
        if (err?.code === 11000) throw new DuplicateEmailError();
        throw err;
      }
      return toUser(await users.findOne({ _id }));
    },
    async adminUpdate(id, { name, email, role, passwordHash, recruiterApplication, permissions }) {
      const _id = oid(id);
      if (!_id) return null;
      const $set = { updatedAt: new Date() };
      const $inc = {};
      if (name) $set.name = name;
      if (email) $set.email = email;
      if (role) $set.role = role;
      if (recruiterApplication !== undefined) $set.recruiterApplication = recruiterApplication;
      if (permissions !== undefined) $set.permissions = permissions;
      if (passwordHash !== undefined) {
        $set.passwordHash = passwordHash;
        $inc.tokenVersion = 1;
      }
      try {
        await users.updateOne({ _id }, { $set, ...(Object.keys($inc).length ? { $inc } : {}) });
      } catch (err) {
        if (err?.code === 11000) throw new DuplicateEmailError();
        throw err;
      }
      return toUser(await users.findOne({ _id }));
    },
    async setPassword(id, passwordHash, { revokeSessions = true } = {}) {
      const _id = oid(id);
      if (!_id) return null;
      await users.updateOne(
        { _id },
        { $set: { passwordHash, updatedAt: new Date() }, $unset: { passwordReset: '' }, ...(revokeSessions ? { $inc: { tokenVersion: 1 } } : {}) },
      );
      return toUser(await users.findOne({ _id }));
    },
    async setResetToken(id, reset) {
      const _id = oid(id);
      if (!_id) return null;
      await users.updateOne({ _id }, reset ? { $set: { passwordReset: reset } } : { $unset: { passwordReset: '' } });
      return toUser(await users.findOne({ _id }));
    },
    async findByResetHash(tokenHash) {
      return toUser(await users.findOne({ 'passwordReset.tokenHash': tokenHash }));
    },
    async setRole(id, role) {
      const _id = oid(id);
      if (!_id) return null;
      await users.updateOne({ _id }, { $set: { role, updatedAt: new Date() } });
      return toUser(await users.findOne({ _id }));
    },
    async list({ limit = 500, skip = 0, search = '', role = '' } = {}) {
      const filter = userListFilter(search, role);
      const docs = await users.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).toArray();
      return docs.map(toUser);
    },
    async count({ search = '', role = '' } = {}) {
      return users.countDocuments(userListFilter(search, role));
    },
    async remove(id) {
      const _id = oid(id);
      if (!_id) return false;
      const res = await users.deleteOne({ _id });
      return res.deletedCount > 0;
    },
    ping: extra.ping ?? (async () => {}),
    close: extra.close ?? (async () => {}),
  };
}

/** Connect to MongoDB and make sure indexes exist. */
export async function connectMongoUserStore(uri, dbName, log = () => {}) {
  // Imported lazily so tests and memory mode don't need the driver loaded.
  const { MongoClient, ObjectId } = await import('mongodb');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, appName: 'huddle-server' });
  await client.connect();
  const db = client.db(dbName);
  const users = db.collection('users');
  // Email is unique but optional (social accounts may share nothing else): a
  // partial index lets several docs omit it while still enforcing uniqueness.
  const emailIndex = {
    key: { email: 1 },
    options: { unique: true, name: 'email_unique', partialFilterExpression: { email: { $type: 'string' } } },
  };
  try {
    await users.createIndex(emailIndex.key, emailIndex.options);
  } catch (err) {
    if (err?.code !== 85 && err?.code !== 86 && err?.codeName !== 'IndexOptionsConflict' && err?.codeName !== 'IndexKeySpecsConflict') throw err;
    const indexes = await users.listIndexes().toArray();
    if (!indexes.some((index) => index.name === emailIndex.options.name)) throw err;
    await users.dropIndex(emailIndex.options.name);
    await users.createIndex(emailIndex.key, emailIndex.options);
  }
  await users.createIndex({ provider: 1, providerId: 1 }, { name: 'provider_lookup', sparse: true });
  await users.createIndex({ createdAt: -1, _id: -1 }, { name: 'created_at_directory' });
  log(`MongoDB connected (db="${db.databaseName}")`);
  const store = mongoUserStoreFromCollection(users, ObjectId, {
    ping: () => db.command({ ping: 1 }),
    close: () => client.close(),
  });
  // Shared with the message store so both use one connection.
  return Object.assign(store, { db });
}

/**
 * Make sure an admin account exists (seeded from config). Called once at startup.
 * If the account exists it is promoted to admin; otherwise it is created.
 */
export async function seedAdmin(store, { email, password, name }, hashPassword, log = () => {}) {
  const existing = await store.findByEmail(email);
  if (existing) {
    if (!isSuperAdmin(existing.role)) {
      await store.setRole(existing.id, 'super_admin');
      log(`admin  promoted existing account ${email} to super_admin`);
    }
    return existing;
  }
  const user = await store.create({ name, email, passwordHash: await hashPassword(password), role: 'super_admin' });
  log(`admin  seeded super_admin account ${email}`);
  return user;
}
