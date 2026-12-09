// Social data: profiles, connections, posts and direct messages.
// Each has a memory implementation (tests / no-DB dev) and a MongoDB one, behind
// one interface, mirroring userStore.js. connectSocialStores() wires the Mongo
// versions onto a shared db and creates indexes.

import { randomBytes } from 'node:crypto';
import { connectMentorSessionStore, createMemoryMentorSessionStore } from './mentorStore.js';
import { connectMailStore, createMemoryMailStore } from './mailStore.js';

const now = () => new Date();
const id12 = () => randomBytes(12).toString('hex');
const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);
const pairKey = (a, b) => [String(a), String(b)].sort().join(':');

// --- shaping -------------------------------------------------------------
/** Profile for clients. `full` = viewer may see private fields (self or accepted connection). */
export function publicProfile(p, { full = false, details = false } = {}) {
  if (!p) return null;
  const base = {
    userId: p.userId,
    name: p.name ?? '',
    headline: p.headline ?? '',
    location: p.location ?? '',
    skills: p.skills ?? [],
    mentor: !!p.mentor,
    mentee: !!p.mentee,
    openToReferrals: !!p.openToReferrals,
    focusAreas: p.focusAreas ?? [],
    hasPhoto: !!p.photoKey,
    updatedAt: iso(p.updatedAt),
  };
  if (!details && !full) return base;
  return {
    ...base,
    bio: p.bio ?? '',
    experience: p.experience ?? [],
    education: p.education ?? [],
    ...(full ? {
      email: p.email ?? '',
      mobile: p.mobile ?? '',
      expectedSalary: p.expectedSalary ?? '',
      hasCv: !!p.cvKey,
      cvName: p.cvName ?? '',
      cvUpdatedAt: p.cvKey ? iso(p.cvUpdatedAt ?? p.updatedAt) : null,
    } : {}),
  };
}

// Full profile projection for the admin / recruiter people directory: every
// profile field plus a resolved, time-limited CV download URL. Read-only — used
// where staff review candidates. `media` is optional (no CV link without it).
export async function directoryProfile(profile, media) {
  if (!profile) return null;
  return {
    headline: profile.headline ?? '',
    location: profile.location ?? '',
    mobile: profile.mobile ?? '',
    bio: profile.bio ?? '',
    expectedSalary: profile.expectedSalary ?? '',
    skills: profile.skills ?? [],
    experience: profile.experience ?? [],
    education: profile.education ?? [],
    cvName: profile.cvName ?? '',
    cvUrl: profile.cvKey && media
      ? await media.viewUrl(profile.cvKey, { download: profile.cvName || 'cv' })
      : null,
  };
}

const PROFILE_FIELDS = ['name', 'headline', 'bio', 'location', 'mobile', 'expectedSalary', 'photoKey', 'cvKey', 'cvName', 'cvUpdatedAt', 'skills', 'experience', 'education', 'mentor', 'mentee', 'openToReferrals', 'focusAreas'];
function cleanPatch(patch) {
  const out = {};
  for (const k of PROFILE_FIELDS) if (patch[k] !== undefined) out[k] = patch[k];
  return out;
}

export function publicPost(p, { likedBy } = {}) {
  if (!p) return null;
  return {
    id: p.id,
    authorId: p.authorId,
    authorName: p.authorName ?? '',
    authorPhotoKey: p.authorPhotoKey ?? null,
    text: p.text ?? '',
    imageKey: p.imageKey ?? null,
    likeCount: (p.likes ?? []).length,
    likedByMe: likedBy ? (p.likes ?? []).includes(likedBy) : false,
    comments: (p.comments ?? []).map((c) => ({ id: c.id, userId: c.userId, name: c.name, text: c.text, ts: c.ts })),
    createdAt: iso(p.createdAt),
  };
}

// ===================== PROFILES =====================
export function createMemoryProfileStore() {
  const byUser = new Map();
  return {
    kind: 'memory',
    async get(userId) {
      const p = byUser.get(userId);
      return p ? { ...p } : null;
    },
    async upsert(userId, patch) {
      const prev = byUser.get(userId) ?? { userId, createdAt: now() };
      const next = { ...prev, ...cleanPatch(patch), userId, updatedAt: now() };
      byUser.set(userId, next);
      return { ...next };
    },
    async getMany(userIds) {
      return userIds.map((u) => byUser.get(u)).filter(Boolean).map((p) => ({ ...p }));
    },
    async search({ q = '', role = '', limit = 30, skip = 0, exclude } = {}) {
      const needle = q.trim().toLowerCase();
      let list = [...byUser.values()];
      if (exclude) list = list.filter((p) => p.userId !== exclude);
      if (role === 'mentor') list = list.filter((p) => p.mentor);
      if (role === 'mentee') list = list.filter((p) => p.mentee);
      if (needle)
        list = list.filter((p) =>
          [p.name, p.headline, p.location, ...(p.skills ?? [])].join(' ').toLowerCase().includes(needle),
        );
      const sorted = list.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
      return { items: sorted.slice(skip, skip + limit).map((p) => ({ ...p })), total: sorted.length };
    },
    async remove(userId) {
      return byUser.delete(userId);
    },
  };
}

function mongoProfileStore(col) {
  const toP = (d) => d && { ...d, userId: d._id };
  return {
    kind: 'mongodb',
    async get(userId) {
      return toP(await col.findOne({ _id: userId }));
    },
    async upsert(userId, patch) {
      const set = { ...cleanPatch(patch), updatedAt: now() };
      await col.updateOne({ _id: userId }, { $set: set, $setOnInsert: { createdAt: now() } }, { upsert: true });
      return toP(await col.findOne({ _id: userId }));
    },
    async getMany(userIds) {
      return (await col.find({ _id: { $in: userIds } }).toArray()).map(toP);
    },
    async search({ q = '', role = '', limit = 30, skip = 0, exclude } = {}) {
      const filter = {};
      if (exclude) filter._id = { $ne: exclude };
      if (role === 'mentor') filter.mentor = true;
      if (role === 'mentee') filter.mentee = true;
      const needle = q.trim();
      if (needle) {
        const rx = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        filter.$or = [{ name: rx }, { headline: rx }, { location: rx }, { skills: rx }];
      }
      const [items, total] = await Promise.all([
        col.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).toArray(),
        col.countDocuments(filter),
      ]);
      return { items: items.map(toP), total };
    },
    async remove(userId) {
      const res = await col.deleteOne({ _id: userId });
      return res.deletedCount > 0;
    },
  };
}

// ===================== SETTINGS =====================
// Admin-editable app settings (e.g. the AI CV builder's master prompt), by key.
export function createMemorySettingsStore() {
  const byKey = new Map();
  return {
    kind: 'memory',
    async get(key) { const d = byKey.get(key); return d ? { ...d } : null; },
    async set(key, value, updatedBy = null) {
      const d = { key, value, updatedBy, updatedAt: now() };
      byKey.set(key, d);
      return { ...d };
    },
    async remove(key) { return byKey.delete(key); },
    /** Every entry whose key starts with `prefix` (e.g. all "waitlist.expert." sign-ups). */
    async list(prefix) { return [...byKey.values()].filter((d) => d.key.startsWith(prefix)).map((d) => ({ ...d })); },
    async removeByPrefix(prefix) { let n = 0; for (const k of [...byKey.keys()]) if (k.startsWith(prefix)) { byKey.delete(k); n++; } return n; },
  };
}

function mongoSettingsStore(col) {
  const toD = (d) => d && { key: d._id, value: d.value, updatedBy: d.updatedBy ?? null, updatedAt: d.updatedAt };
  return {
    kind: 'mongodb',
    async get(key) { return toD(await col.findOne({ _id: key })); },
    async set(key, value, updatedBy = null) {
      await col.updateOne({ _id: key }, { $set: { value, updatedBy, updatedAt: now() } }, { upsert: true });
      return toD(await col.findOne({ _id: key }));
    },
    async remove(key) { return (await col.deleteOne({ _id: key })).deletedCount > 0; },
    async list(prefix) { return (await col.find({ _id: { $regex: `^${rxEscape(prefix)}` } }).toArray()).map(toD); },
    async removeByPrefix(prefix) { return (await col.deleteMany({ _id: { $regex: `^${rxEscape(prefix)}` } })).deletedCount; },
  };
}
const rxEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ===================== PUBLIC CVS =====================
// A CV a member chose to publish at /<their mobile number>. Keyed by that slug
// (digits only, unique); one per member — republishing replaces it.
export function createMemoryPublicCvStore() {
  const bySlug = new Map();
  const copy = (d) => d && structuredClone(d);
  return {
    kind: 'memory',
    async get(slug) { return copy(bySlug.get(slug) ?? null); },
    async getByUser(userId) { return copy([...bySlug.values()].find((d) => d.userId === userId) ?? null); },
    async put(userId, slug, data) {
      for (const [k, d] of bySlug) if (d.userId === userId && k !== slug) bySlug.delete(k);
      const doc = { slug, userId, ...data, updatedAt: now() };
      bySlug.set(slug, doc);
      return copy(doc);
    },
    async removeByUser(userId) {
      let n = 0;
      for (const [k, d] of bySlug) if (d.userId === userId) { bySlug.delete(k); n++; }
      return n > 0;
    },
  };
}

function mongoPublicCvStore(col) {
  const toD = (d) => d && { ...d, slug: d._id };
  return {
    kind: 'mongodb',
    async get(slug) { return toD(await col.findOne({ _id: slug })); },
    async getByUser(userId) { return toD(await col.findOne({ userId })); },
    async put(userId, slug, data) {
      await col.deleteMany({ userId, _id: { $ne: slug } });
      await col.updateOne({ _id: slug }, { $set: { userId, ...data, updatedAt: now() } }, { upsert: true });
      return toD(await col.findOne({ _id: slug }));
    },
    async removeByUser(userId) { return (await col.deleteMany({ userId })).deletedCount > 0; },
  };
}

// ===================== CONNECTIONS =====================
export function createMemoryConnectionStore() {
  const byPair = new Map();
  const shape = (c) => ({ ...c, users: [...c.users] });
  return {
    kind: 'memory',
    async between(a, b) {
      const c = byPair.get(pairKey(a, b));
      return c ? shape(c) : null;
    },
    async request(from, to) {
      const key = pairKey(from, to);
      let c = byPair.get(key);
      if (!c) {
        c = { pair: key, users: [from, to], requester: from, status: 'pending', createdAt: now(), updatedAt: now() };
        byPair.set(key, c);
      }
      return shape(c);
    },
    async accept(a, b) {
      const c = byPair.get(pairKey(a, b));
      if (!c) return null;
      c.status = 'accepted';
      c.updatedAt = now();
      return shape(c);
    },
    async remove(a, b) {
      return byPair.delete(pairKey(a, b));
    },
    async listFor(userId, status) {
      return [...byPair.values()].filter((c) => c.users.includes(userId) && (!status || c.status === status)).map(shape);
    },
    async listAll({ page = 1, limit = 50, status } = {}) {
      let list = [...byPair.values()];
      if (status) list = list.filter((c) => c.status === status);
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      const total = list.length;
      const skip = (Math.max(1, page) - 1) * limit;
      return { items: list.slice(skip, skip + limit).map(shape), total };
    },
    async areConnected(a, b) {
      const c = byPair.get(pairKey(a, b));
      return !!c && c.status === 'accepted';
    },
    async removeByUser(userId) {
      for (const [key, c] of byPair) {
        if (c.users.includes(userId)) byPair.delete(key);
      }
    },
  };
}

function mongoConnectionStore(col) {
  const shape = (d) => d && { pair: d._id, users: d.users, requester: d.requester, status: d.status, createdAt: d.createdAt, updatedAt: d.updatedAt };
  return {
    kind: 'mongodb',
    async between(a, b) {
      return shape(await col.findOne({ _id: pairKey(a, b) }));
    },
    async request(from, to) {
      const key = pairKey(from, to);
      await col.updateOne(
        { _id: key },
        { $setOnInsert: { users: [from, to], requester: from, status: 'pending', createdAt: now() }, $set: { updatedAt: now() } },
        { upsert: true },
      );
      return shape(await col.findOne({ _id: key }));
    },
    async accept(a, b) {
      const key = pairKey(a, b);
      await col.updateOne({ _id: key }, { $set: { status: 'accepted', updatedAt: now() } });
      return shape(await col.findOne({ _id: key }));
    },
    async remove(a, b) {
      const res = await col.deleteOne({ _id: pairKey(a, b) });
      return res.deletedCount > 0;
    },
    async listFor(userId, status) {
      const filter = { users: userId };
      if (status) filter.status = status;
      return (await col.find(filter).toArray()).map(shape);
    },
    async listAll({ page = 1, limit = 50, status } = {}) {
      const filter = {};
      if (status) filter.status = status;
      const skip = (Math.max(1, page) - 1) * limit;
      const [items, total] = await Promise.all([
        col.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).toArray(),
        col.countDocuments(filter),
      ]);
      return { items: items.map(shape), total };
    },
    async areConnected(a, b) {
      return !!(await col.findOne({ _id: pairKey(a, b), status: 'accepted' }));
    },
    async removeByUser(userId) {
      await col.deleteMany({ users: userId });
    },
  };
}

// ===================== POSTS =====================
export function createMemoryPostStore() {
  const byId = new Map();
  return {
    kind: 'memory',
    async create({ authorId, authorName, authorPhotoKey, text, imageKey }) {
      const post = { id: id12(), authorId, authorName, authorPhotoKey: authorPhotoKey ?? null, text: text ?? '', imageKey: imageKey ?? null, likes: [], comments: [], createdAt: now() };
      byId.set(post.id, post);
      return { ...post };
    },
    async byId(id) {
      const p = byId.get(id);
      return p ? { ...p } : null;
    },
    async update(id, patch) {
      const p = byId.get(id);
      if (!p) return null;
      if (patch.text !== undefined) p.text = patch.text;
      p.updatedAt = now();
      return { ...p };
    },
    async feed(authorIds, { before, limit = 20 } = {}) {
      let list = [...byId.values()];
      if (authorIds) { const set = new Set(authorIds); list = list.filter((p) => set.has(p.authorId)); }
      if (before) list = list.filter((p) => new Date(p.createdAt).getTime() < before);
      return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, limit).map((p) => ({ ...p }));
    },
    async listAll({ page = 1, limit = 50, search = '' } = {}) {
      let list = [...byId.values()];
      const q = String(search).trim().toLowerCase();
      if (q) list = list.filter((p) => (p.text || '').toLowerCase().includes(q) || (p.authorName || '').toLowerCase().includes(q));
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      const total = list.length;
      const skip = (Math.max(1, page) - 1) * limit;
      return { items: list.slice(skip, skip + limit).map((p) => ({ ...p })), total };
    },
    async listComments({ page = 1, limit = 50, search = '' } = {}) {
      const all = [];
      for (const p of byId.values()) for (const c of p.comments) all.push({ ...c, postId: p.id, postAuthor: p.authorName, postExcerpt: (p.text || '').slice(0, 80) });
      const q = String(search).trim().toLowerCase();
      const filtered = q ? all.filter((c) => (c.text || '').toLowerCase().includes(q) || (c.name || '').toLowerCase().includes(q)) : all;
      filtered.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      const skip = (Math.max(1, page) - 1) * limit;
      return { items: filtered.slice(skip, skip + limit), total: filtered.length };
    },
    async toggleLike(id, userId) {
      const p = byId.get(id);
      if (!p) return null;
      p.likes = p.likes.includes(userId) ? p.likes.filter((u) => u !== userId) : [...p.likes, userId];
      return { ...p };
    },
    async addComment(id, { userId, name, text }) {
      const p = byId.get(id);
      if (!p) return null;
      p.comments.push({ id: id12(), userId, name, text, ts: Date.now() });
      return { ...p };
    },
    async removeComment(postId, commentId) {
      const p = byId.get(postId);
      if (!p) return null;
      p.comments = p.comments.filter((c) => c.id !== commentId);
      return { ...p };
    },
    async searchText(q, { before, limit = 20 } = {}) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      let list = [...byId.values()].filter((p) => rx.test(p.text));
      if (before) list = list.filter((p) => new Date(p.createdAt).getTime() < before);
      return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, limit).map((p) => ({ ...p }));
    },
    async remove(id) {
      return byId.delete(id);
    },
    async removeByAuthor(authorId) {
      const removed = [];
      for (const [id, p] of byId) {
        if (p.authorId === authorId) { byId.delete(id); removed.push(p); }
      }
      return removed;
    },
  };
}

function mongoPostStore(col, ObjectId) {
  const oid = (id) => (typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : null);
  const toPost = (d) => d && { id: d._id.toString(), authorId: d.authorId, authorName: d.authorName, authorPhotoKey: d.authorPhotoKey ?? null, text: d.text, imageKey: d.imageKey ?? null, likes: d.likes ?? [], comments: d.comments ?? [], createdAt: d.createdAt };
  return {
    kind: 'mongodb',
    async create({ authorId, authorName, authorPhotoKey, text, imageKey }) {
      const doc = { authorId, authorName, authorPhotoKey: authorPhotoKey ?? null, text: text ?? '', imageKey: imageKey ?? null, likes: [], comments: [], createdAt: now() };
      const res = await col.insertOne(doc);
      return toPost({ ...doc, _id: res.insertedId });
    },
    async byId(id) {
      const _id = oid(id);
      return _id ? toPost(await col.findOne({ _id })) : null;
    },
    async update(id, patch) {
      const _id = oid(id);
      if (!_id) return null;
      const set = {};
      if (patch.text !== undefined) set.text = patch.text;
      set.updatedAt = now();
      await col.updateOne({ _id }, { $set: set });
      return toPost(await col.findOne({ _id }));
    },
    async feed(authorIds, { before, limit = 20 } = {}) {
      const filter = authorIds ? { authorId: { $in: authorIds } } : {};
      if (before) filter.createdAt = { $lt: new Date(before) };
      return (await col.find(filter).sort({ createdAt: -1 }).limit(limit).toArray()).map(toPost);
    },
    async listAll({ page = 1, limit = 50, search = '' } = {}) {
      const filter = {};
      const q = String(search).trim();
      if (q) { const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); filter.$or = [{ text: rx }, { authorName: rx }]; }
      const skip = (Math.max(1, page) - 1) * limit;
      const [rows, total] = await Promise.all([
        col.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
        q ? col.countDocuments(filter) : col.estimatedDocumentCount(),
      ]);
      return { items: rows.map(toPost), total };
    },
    async listComments({ page = 1, limit = 50, search = '' } = {}) {
      const rows = await col.find({ 'comments.0': { $exists: true } }).sort({ createdAt: -1 }).limit(500).toArray();
      const all = [];
      for (const d of rows) for (const c of d.comments ?? []) all.push({ ...c, postId: d._id.toString(), postAuthor: d.authorName, postExcerpt: (d.text || '').slice(0, 80) });
      const q = String(search).trim().toLowerCase();
      const filtered = q ? all.filter((c) => (c.text || '').toLowerCase().includes(q) || (c.name || '').toLowerCase().includes(q)) : all;
      filtered.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      const skip = (Math.max(1, page) - 1) * limit;
      return { items: filtered.slice(skip, skip + limit), total: filtered.length };
    },
    async toggleLike(id, userId) {
      const _id = oid(id);
      if (!_id) return null;
      const doc = await col.findOne({ _id });
      if (!doc) return null;
      const has = (doc.likes ?? []).includes(userId);
      await col.updateOne({ _id }, has ? { $pull: { likes: userId } } : { $addToSet: { likes: userId } });
      return toPost(await col.findOne({ _id }));
    },
    async addComment(id, { userId, name, text }) {
      const _id = oid(id);
      if (!_id) return null;
      await col.updateOne({ _id }, { $push: { comments: { id: id12(), userId, name, text, ts: Date.now() } } });
      return toPost(await col.findOne({ _id }));
    },
    async removeComment(postId, commentId) {
      const _id = oid(postId);
      if (!_id) return null;
      await col.updateOne({ _id }, { $pull: { comments: { id: commentId } } });
      return toPost(await col.findOne({ _id }));
    },
    async searchText(q, { before, limit = 20 } = {}) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const filter = { text: rx };
      if (before) filter.createdAt = { $lt: new Date(before) };
      return (await col.find(filter).sort({ createdAt: -1 }).limit(limit).toArray()).map(toPost);
    },
    async remove(id) {
      const _id = oid(id);
      if (!_id) return false;
      const res = await col.deleteOne({ _id });
      return res.deletedCount > 0;
    },
    async removeByAuthor(authorId) {
      const docs = await col.find({ authorId }).toArray();
      if (docs.length) await col.deleteMany({ authorId });
      return docs.map(toPost);
    },
  };
}

// ===================== DIRECT MESSAGES =====================
export function createMemoryDmStore() {
  const byConv = new Map();
  return {
    kind: 'memory',
    async send({ from, fromName, to, text, roomId }) {
      const convId = pairKey(from, to);
      const m = { id: id12(), convId, from, fromName, to, text, roomId: roomId ?? null, ts: Date.now() };
      const arr = byConv.get(convId) ?? [];
      arr.push(m);
      byConv.set(convId, arr);
      return { ...m };
    },
    async thread(a, b, { before, limit = 50 } = {}) {
      let arr = [...(byConv.get(pairKey(a, b)) ?? [])];
      if (before) arr = arr.filter((m) => m.ts < before);
      return arr.slice(-limit);
    },
    async conversations(userId) {
      const out = [];
      for (const arr of byConv.values()) {
        const last = arr[arr.length - 1];
        if (!last || (last.from !== userId && last.to !== userId)) continue;
        out.push({ other: last.from === userId ? last.to : last.from, last });
      }
      return out.sort((x, y) => y.last.ts - x.last.ts);
    },
    async removeByUser(userId) {
      for (const [key, arr] of byConv) {
        if (arr.some((m) => m.from === userId || m.to === userId)) byConv.delete(key);
      }
    },
  };
}

function mongoDmStore(col) {
  const toM = (d) => d && { id: d._id.toString(), convId: d.convId, from: d.from, fromName: d.fromName, to: d.to, text: d.text, roomId: d.roomId ?? null, ts: d.ts };
  return {
    kind: 'mongodb',
    async send({ from, fromName, to, text, roomId }) {
      const doc = { convId: pairKey(from, to), from, fromName, to, text, roomId: roomId ?? null, ts: Date.now() };
      const res = await col.insertOne(doc);
      return toM({ ...doc, _id: res.insertedId });
    },
    async thread(a, b, { before, limit = 50 } = {}) {
      const filter = { convId: pairKey(a, b) };
      if (before) filter.ts = { $lt: before };
      const docs = await col.find(filter).sort({ ts: -1 }).limit(limit).toArray();
      return docs.reverse().map(toM);
    },
    async conversations(userId) {
      const docs = await col
        .aggregate([
          { $match: { $or: [{ from: userId }, { to: userId }] } },
          { $sort: { ts: -1 } },
          { $group: { _id: '$convId', last: { $first: '$$ROOT' } } },
          { $sort: { 'last.ts': -1 } },
          { $limit: 50 },
        ])
        .toArray();
      return docs.map((d) => ({ other: d.last.from === userId ? d.last.to : d.last.from, last: toM(d.last) }));
    },
    async removeByUser(userId) {
      await col.deleteMany({ $or: [{ from: userId }, { to: userId }] });
    },
  };
}

// ===================== ADS (admin-managed promos shown in the feed) =====================
export function publicAd(a) {
  if (!a) return null;
  return {
    id: a.id,
    title: a.title ?? '',
    body: a.body ?? '',
    imageKey: a.imageKey ?? null,
    linkUrl: a.linkUrl ?? '',
    active: a.active !== false,
    createdAt: iso(a.createdAt),
  };
}

const AD_FIELDS = ['title', 'body', 'imageKey', 'linkUrl', 'active'];

export function createMemoryAdStore() {
  const byId = new Map();
  return {
    kind: 'memory',
    async create({ title, body, imageKey, linkUrl, active }) {
      const ad = { id: id12(), title: title ?? '', body: body ?? '', imageKey: imageKey ?? null, linkUrl: linkUrl ?? '', active: active !== false, createdAt: now() };
      byId.set(ad.id, ad);
      return { ...ad };
    },
    async list({ activeOnly = false } = {}) {
      let list = [...byId.values()];
      if (activeOnly) list = list.filter((a) => a.active !== false);
      return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map((a) => ({ ...a }));
    },
    async byId(id) {
      const a = byId.get(id);
      return a ? { ...a } : null;
    },
    async update(id, patch) {
      const a = byId.get(id);
      if (!a) return null;
      for (const k of AD_FIELDS) if (patch[k] !== undefined) a[k] = patch[k];
      a.updatedAt = now();
      return { ...a };
    },
    async remove(id) {
      return byId.delete(id);
    },
  };
}

function mongoAdStore(col, ObjectId) {
  const oid = (id) => (typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : null);
  const toAd = (d) => d && { id: d._id.toString(), title: d.title, body: d.body, imageKey: d.imageKey ?? null, linkUrl: d.linkUrl ?? '', active: d.active !== false, createdAt: d.createdAt };
  return {
    kind: 'mongodb',
    async create({ title, body, imageKey, linkUrl, active }) {
      const doc = { title: title ?? '', body: body ?? '', imageKey: imageKey ?? null, linkUrl: linkUrl ?? '', active: active !== false, createdAt: now() };
      const res = await col.insertOne(doc);
      return toAd({ ...doc, _id: res.insertedId });
    },
    async list({ activeOnly = false } = {}) {
      const filter = activeOnly ? { active: { $ne: false } } : {};
      return (await col.find(filter).sort({ createdAt: -1 }).toArray()).map(toAd);
    },
    async byId(id) {
      const _id = oid(id);
      return _id ? toAd(await col.findOne({ _id })) : null;
    },
    async update(id, patch) {
      const _id = oid(id);
      if (!_id) return null;
      const set = {};
      for (const k of AD_FIELDS) if (patch[k] !== undefined) set[k] = patch[k];
      set.updatedAt = now();
      await col.updateOne({ _id }, { $set: set });
      return toAd(await col.findOne({ _id }));
    },
    async remove(id) {
      const _id = oid(id);
      if (!_id) return false;
      const res = await col.deleteOne({ _id });
      return res.deletedCount > 0;
    },
  };
}

// ===================== NOTIFICATIONS (likes/comments on your posts) =====================
export function publicNotification(n) {
  if (!n) return null;
  return {
    id: n.id,
    kind: n.kind,
    actorId: n.actorId,
    actorName: n.actorName ?? '',
    postId: n.postId ?? null,
    roomId: n.roomId ?? null,
    jobId: n.jobId ?? null,
    text: n.text ?? '',
    read: !!n.read,
    ts: typeof n.ts === 'number' ? n.ts : new Date(n.ts ?? now()).getTime(),
  };
}

export function createMemoryNotificationStore() {
  const byUser = new Map(); // userId -> array (newest first)
  return {
    kind: 'memory',
    async add({ userId, kind, actorId, actorName, postId, roomId, jobId, text }) {
      const n = { id: id12(), userId, kind, actorId, actorName: actorName ?? '', postId: postId ?? null, roomId: roomId ?? null, jobId: jobId ?? null, text: text ?? '', read: false, ts: Date.now() };
      const list = byUser.get(userId) ?? [];
      list.unshift(n);
      byUser.set(userId, list.slice(0, 200));
      return { ...n };
    },
    async list(userId, { limit = 30 } = {}) {
      return (byUser.get(userId) ?? []).slice(0, limit).map((n) => ({ ...n }));
    },
    async unreadCount(userId) {
      return (byUser.get(userId) ?? []).filter((n) => !n.read).length;
    },
    async markAllRead(userId) {
      for (const n of byUser.get(userId) ?? []) n.read = true;
      return true;
    },
    async removeByUser(userId) { return byUser.delete(userId); },
  };
}

function mongoNotificationStore(col) {
  return {
    kind: 'mongodb',
    async add({ userId, kind, actorId, actorName, postId, roomId, jobId, text }) {
      const doc = { userId, kind, actorId, actorName: actorName ?? '', postId: postId ?? null, roomId: roomId ?? null, jobId: jobId ?? null, text: text ?? '', read: false, ts: Date.now() };
      const res = await col.insertOne(doc);
      return { id: res.insertedId.toString(), ...doc };
    },
    async list(userId, { limit = 30 } = {}) {
      const rows = await col.find({ userId }).sort({ ts: -1 }).limit(limit).toArray();
      return rows.map((d) => ({ id: d._id.toString(), ...d }));
    },
    async unreadCount(userId) {
      return col.countDocuments({ userId, read: { $ne: true } });
    },
    async markAllRead(userId) {
      await col.updateMany({ userId, read: { $ne: true } }, { $set: { read: true } });
      return true;
    },
    async removeByUser(userId) { return (await col.deleteMany({ userId })).deletedCount > 0; },
  };
}

// ===================== JOBS & APPLICATIONS =====================
const rxEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function publicJob(j) {
  if (!j) return null;
  return {
    id: j.id,
    title: j.title ?? '',
    company: j.company ?? '',
    category: j.category ?? 'tech',
    country: j.country ?? '',
    type: j.type ?? 'full-time',
    experience: j.experience ?? 'mid',
    salaryMin: j.salaryMin ?? null,
    salaryMax: j.salaryMax ?? null,
    salaryCurrency: j.salaryCurrency ?? 'USD',
    remote: !!j.remote,
    description: j.description ?? '',
    requirements: j.requirements ?? [],
    skills: j.skills ?? [],
    active: j.active !== false,
    applyUrl: j.applyUrl ?? '',
    source: j.source ?? '',
    postedBy: j.postedBy ?? '',
    postedByName: j.postedByName ?? '',
    createdAt: iso(j.createdAt),
  };
}

export function publicApplication(a) {
  if (!a) return null;
  return {
    id: a.id,
    jobId: a.jobId,
    userId: a.userId,
    userName: a.userName ?? '',
    note: a.note ?? '',
    status: a.status ?? 'applied',
    // The CV sent with this application (a copy picked when applying), if any.
    cvName: a.cvKey ? (a.cvName || 'CV') : '',
    // Applied from the public site without an account: how to reach them.
    ...(a.guest ? { guest: { email: a.guest.email ?? '', phone: a.guest.phone ?? '' } } : {}),
    // Put forward by a talent partner on the candidate's behalf.
    ...(a.addedBy ? { addedBy: { id: a.addedBy.id, name: a.addedBy.name ?? '' } } : {}),
    // The ATS match the applicant saw for the CV they sent (0-100), when known.
    ...(Number.isFinite(a.atsScore) ? { atsScore: a.atsScore } : {}),
    createdAt: iso(a.createdAt),
  };
}

const JOB_FIELDS = ['title', 'company', 'category', 'country', 'type', 'experience', 'salaryMin', 'salaryMax', 'salaryCurrency', 'remote', 'description', 'requirements', 'skills', 'active', 'applyUrl', 'source'];
function pickJob(input) {
  return {
    title: input.title ?? '',
    company: input.company ?? '',
    category: input.category ?? 'tech',
    country: input.country ?? '',
    type: input.type ?? 'full-time',
    experience: input.experience ?? 'mid',
    salaryMin: input.salaryMin ?? null,
    salaryMax: input.salaryMax ?? null,
    salaryCurrency: input.salaryCurrency ?? 'USD',
    remote: !!input.remote,
    description: input.description ?? '',
    requirements: Array.isArray(input.requirements) ? input.requirements : [],
    skills: Array.isArray(input.skills) ? input.skills : [],
    active: input.active !== false,
    applyUrl: input.applyUrl ?? '',
    source: input.source ?? '',
    postedBy: input.postedBy ?? '',
    postedByName: input.postedByName ?? '',
  };
}

export function createMemoryJobStore() {
  const jobs = new Map();
  const apps = new Map();
  const keep = (j, f) => {
    if (f.activeOnly && j.active === false) return false;
    if (f.category && j.category !== f.category) return false;
    if (f.country && (j.country ?? '').toLowerCase() !== f.country.toLowerCase()) return false;
    if (f.type && j.type !== f.type) return false;
    if (f.experience && j.experience !== f.experience) return false;
    if (f.remote && !j.remote) return false;
    if (f.postedBy && j.postedBy !== f.postedBy) return false;
    if (f.q) {
      const hay = [j.title, j.company, j.description, ...(j.skills ?? []), ...(j.requirements ?? [])].join(' ').toLowerCase();
      if (!hay.includes(f.q.toLowerCase())) return false;
    }
    return true;
  };
  return {
    kind: 'memory',
    async create(input) {
      const job = { id: id12(), ...pickJob(input), createdAt: now() };
      jobs.set(job.id, job);
      return { ...job };
    },
    async list(f = {}) {
      const list = [...jobs.values()].filter((j) => keep(j, f)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return (f.limit ? list.slice(0, f.limit) : list).map((j) => ({ ...j }));
    },
    async byId(id) {
      const j = jobs.get(id);
      return j ? { ...j } : null;
    },
    async update(id, patch) {
      const j = jobs.get(id);
      if (!j) return null;
      for (const k of JOB_FIELDS) if (patch[k] !== undefined) j[k] = patch[k];
      j.updatedAt = now();
      return { ...j };
    },
    async remove(id) {
      for (const [aid, a] of apps) if (a.jobId === id) apps.delete(aid);
      return jobs.delete(id);
    },
    async apply({ jobId, userId, userName, note, cvKey, cvName, guest, addedBy, atsScore }) {
      const existing = [...apps.values()].find((a) => a.jobId === jobId && a.userId === userId);
      if (existing) {
        if (note) existing.note = note;
        if (cvKey) { existing.cvKey = cvKey; existing.cvName = cvName ?? ''; }
        if (guest) { existing.guest = guest; existing.userName = userName ?? existing.userName; }
        return { ...existing };
      }
      const app = { id: id12(), jobId, userId, userName: userName ?? '', note: note ?? '', status: 'applied', createdAt: now(), ...(cvKey ? { cvKey, cvName: cvName ?? '' } : {}), ...(guest ? { guest } : {}), ...(addedBy ? { addedBy } : {}), ...(Number.isFinite(atsScore) ? { atsScore } : {}) };
      apps.set(app.id, app);
      return { ...app };
    },
    async hasApplied(jobId, userId) {
      return [...apps.values()].some((a) => a.jobId === jobId && a.userId === userId);
    },
    async applicationsForUser(userId) {
      return [...apps.values()].filter((a) => a.userId === userId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map((a) => ({ ...a }));
    },
    async applicationsForJob(jobId) {
      return [...apps.values()].filter((a) => a.jobId === jobId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map((a) => ({ ...a }));
    },
    async applicationsForJobIds(ids) {
      const set = new Set(ids);
      return [...apps.values()].filter((a) => set.has(a.jobId)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map((a) => ({ ...a }));
    },
    async applicationsAll({ page = 1, limit = 50, status, search = '' } = {}) {
      let list = [...apps.values()];
      if (status) list = list.filter((a) => a.status === status);
      const q = String(search).trim().toLowerCase();
      if (q) list = list.filter((a) => (a.userName || '').toLowerCase().includes(q));
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      const total = list.length;
      const skip = (Math.max(1, page) - 1) * limit;
      return { items: list.slice(skip, skip + limit).map((a) => ({ ...a })), total };
    },
    async applicationsPage({ jobIds, page = 1, limit = 25, status, search = '' } = {}) {
      const set = new Set(jobIds || []);
      let list = [...apps.values()].filter((a) => set.has(a.jobId));
      if (status) list = list.filter((a) => a.status === status);
      const q = String(search).trim().toLowerCase();
      if (q) list = list.filter((a) => (a.userName || '').toLowerCase().includes(q));
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      const total = list.length;
      const skip = (Math.max(1, page) - 1) * limit;
      return { items: list.slice(skip, skip + limit).map((a) => ({ ...a })), total };
    },
    async applicationById(id) {
      const a = apps.get(id);
      return a ? { ...a } : null;
    },
    async setApplicationStatus(id, status) {
      const a = apps.get(id);
      if (!a) return null;
      a.status = status;
      a.updatedAt = now();
      return { ...a };
    },
    async applicantCounts() {
      const counts = {};
      for (const a of apps.values()) counts[a.jobId] = (counts[a.jobId] ?? 0) + 1;
      return counts;
    },
    async removeApplicationsByUser(userId) {
      for (const [aid, a] of apps) if (a.userId === userId) apps.delete(aid);
    },
  };
}

function mongoJobStore(jobsCol, appsCol, ObjectId) {
  const oid = (id) => (typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : null);
  const toJob = (d) => d && { id: d._id.toString(), ...pickJob(d), createdAt: d.createdAt };
  const toApp = (d) => d && { id: d._id.toString(), jobId: d.jobId, userId: d.userId, userName: d.userName ?? '', note: d.note ?? '', status: d.status ?? 'applied', createdAt: d.createdAt, ...(d.cvKey ? { cvKey: d.cvKey, cvName: d.cvName ?? '' } : {}), ...(d.guest ? { guest: d.guest } : {}), ...(d.addedBy ? { addedBy: d.addedBy } : {}), ...(Number.isFinite(d.atsScore) ? { atsScore: d.atsScore } : {}) };
  const filterFrom = (f) => {
    const q = {};
    if (f.activeOnly) q.active = { $ne: false };
    if (f.category) q.category = f.category;
    if (f.country) q.country = new RegExp(`^${rxEsc(f.country)}$`, 'i');
    if (f.type) q.type = f.type;
    if (f.experience) q.experience = f.experience;
    if (f.remote) q.remote = true;
    if (f.postedBy) q.postedBy = f.postedBy;
    if (f.q) {
      const rx = new RegExp(rxEsc(f.q), 'i');
      q.$or = [{ title: rx }, { company: rx }, { description: rx }, { skills: rx }, { requirements: rx }];
    }
    return q;
  };
  return {
    kind: 'mongodb',
    async create(input) {
      const doc = { ...pickJob(input), createdAt: now() };
      const res = await jobsCol.insertOne(doc);
      return toJob({ ...doc, _id: res.insertedId });
    },
    async list(f = {}) {
      let cur = jobsCol.find(filterFrom(f)).sort({ createdAt: -1 });
      if (f.limit) cur = cur.limit(f.limit);
      return (await cur.toArray()).map(toJob);
    },
    async byId(id) {
      const _id = oid(id);
      return _id ? toJob(await jobsCol.findOne({ _id })) : null;
    },
    async update(id, patch) {
      const _id = oid(id);
      if (!_id) return null;
      const set = {};
      for (const k of JOB_FIELDS) if (patch[k] !== undefined) set[k] = patch[k];
      set.updatedAt = now();
      await jobsCol.updateOne({ _id }, { $set: set });
      return toJob(await jobsCol.findOne({ _id }));
    },
    async remove(id) {
      const _id = oid(id);
      if (!_id) return false;
      await appsCol.deleteMany({ jobId: id });
      const res = await jobsCol.deleteOne({ _id });
      return res.deletedCount > 0;
    },
    async apply({ jobId, userId, userName, note, cvKey, cvName, guest, addedBy, atsScore }) {
      const existing = await appsCol.findOne({ jobId, userId });
      if (existing) {
        const set = {};
        if (note) set.note = note;
        if (cvKey) { set.cvKey = cvKey; set.cvName = cvName ?? ''; }
        if (guest) { set.guest = guest; if (userName) set.userName = userName; }
        if (Object.keys(set).length) await appsCol.updateOne({ _id: existing._id }, { $set: set });
        return toApp(await appsCol.findOne({ _id: existing._id }));
      }
      const doc = { jobId, userId, userName: userName ?? '', note: note ?? '', status: 'applied', createdAt: now(), ...(cvKey ? { cvKey, cvName: cvName ?? '' } : {}), ...(guest ? { guest } : {}), ...(addedBy ? { addedBy } : {}), ...(Number.isFinite(atsScore) ? { atsScore } : {}) };
      const res = await appsCol.insertOne(doc);
      return toApp({ ...doc, _id: res.insertedId });
    },
    async hasApplied(jobId, userId) {
      return !!(await appsCol.findOne({ jobId, userId }));
    },
    async applicationsForUser(userId) {
      return (await appsCol.find({ userId }).sort({ createdAt: -1 }).toArray()).map(toApp);
    },
    async applicationsForJob(jobId) {
      return (await appsCol.find({ jobId }).sort({ createdAt: -1 }).toArray()).map(toApp);
    },
    async applicationsForJobIds(ids) {
      return (await appsCol.find({ jobId: { $in: ids } }).sort({ createdAt: -1 }).toArray()).map(toApp);
    },
    async applicationsAll({ page = 1, limit = 50, status, search = '' } = {}) {
      const filter = {};
      if (status) filter.status = status;
      const q = String(search).trim();
      if (q) filter.userName = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const skip = (Math.max(1, page) - 1) * limit;
      const [rows, total] = await Promise.all([
        appsCol.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
        appsCol.countDocuments(filter),
      ]);
      return { items: rows.map(toApp), total };
    },
    async applicationsPage({ jobIds, page = 1, limit = 25, status, search = '' } = {}) {
      const filter = { jobId: { $in: jobIds || [] } };
      if (status) filter.status = status;
      const q = String(search).trim();
      if (q) filter.userName = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const skip = (Math.max(1, page) - 1) * limit;
      const [rows, total] = await Promise.all([
        appsCol.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
        appsCol.countDocuments(filter),
      ]);
      return { items: rows.map(toApp), total };
    },
    async applicationById(id) {
      const _id = oid(id);
      return _id ? toApp(await appsCol.findOne({ _id })) : null;
    },
    async setApplicationStatus(id, status) {
      const _id = oid(id);
      if (!_id) return null;
      await appsCol.updateOne({ _id }, { $set: { status, updatedAt: now() } });
      return toApp(await appsCol.findOne({ _id }));
    },
    async applicantCounts() {
      const rows = await appsCol.aggregate([{ $group: { _id: '$jobId', n: { $sum: 1 } } }]).toArray();
      const counts = {};
      for (const r of rows) counts[r._id] = r.n;
      return counts;
    },
    async removeApplicationsByUser(userId) {
      await appsCol.deleteMany({ userId });
    },
  };
}

// ===================== AUDIT LOG (every tracked platform action) =====================
export function publicAuditEvent(e) {
  if (!e) return null;
  return {
    id: e.id,
    actorId: e.actorId ?? null,
    actorName: e.actorName ?? 'System',
    action: e.action ?? '',
    category: e.category ?? 'system',
    target: e.target ?? '',
    meta: e.meta ?? '',
    ts: typeof e.ts === 'number' ? e.ts : new Date(e.ts ?? now()).getTime(),
  };
}

const AUDIT_CATEGORIES = ['auth', 'content', 'jobs', 'admin', 'system'];
function auditFilter(f = {}) {
  const cat = AUDIT_CATEGORIES.includes(f.category) ? f.category : null;
  const before = f.before ? Number(f.before) : null;
  return { cat, before };
}

export function createMemoryAuditStore() {
  const events = []; // newest first
  return {
    kind: 'memory',
    async record({ actorId, actorName, action, category, target, meta }) {
      const e = { id: id12(), actorId: actorId ?? null, actorName: actorName ?? 'System', action: action ?? '', category: AUDIT_CATEGORIES.includes(category) ? category : 'system', target: target ?? '', meta: meta ?? '', ts: Date.now() };
      events.unshift(e);
      if (events.length > 5000) events.length = 5000;
      return { ...e };
    },
    async list({ page = 1, limit = 50, category, before } = {}) {
      const { cat, before: b } = auditFilter({ category, before });
      let list = events;
      if (cat) list = list.filter((e) => e.category === cat);
      if (b) list = list.filter((e) => e.ts < b);
      const skip = (Math.max(1, page) - 1) * limit;
      return list.slice(skip, skip + limit).map((e) => ({ ...e }));
    },
    async count({ category } = {}) {
      const { cat } = auditFilter({ category });
      return cat ? events.filter((e) => e.category === cat).length : events.length;
    },
  };
}

function mongoAuditStore(col) {
  return {
    kind: 'mongodb',
    async record({ actorId, actorName, action, category, target, meta }) {
      const doc = { actorId: actorId ?? null, actorName: actorName ?? 'System', action: action ?? '', category: AUDIT_CATEGORIES.includes(category) ? category : 'system', target: target ?? '', meta: meta ?? '', ts: Date.now() };
      const res = await col.insertOne(doc);
      return { id: res.insertedId.toString(), ...doc };
    },
    async list({ page = 1, limit = 50, category, before } = {}) {
      const { cat, before: b } = auditFilter({ category, before });
      const q = {};
      if (cat) q.category = cat;
      if (b) q.ts = { $lt: b };
      const skip = (Math.max(1, page) - 1) * limit;
      const rows = await col.find(q).sort({ ts: -1 }).skip(skip).limit(limit).toArray();
      return rows.map((d) => ({ id: d._id.toString(), ...d }));
    },
    async count({ category } = {}) {
      const { cat } = auditFilter({ category });
      return cat ? col.countDocuments({ category: cat }) : col.estimatedDocumentCount();
    },
  };
}

// ===================== wiring =====================
export async function connectSocialStores(db, log = () => {}) {
  const { ObjectId } = await import('mongodb');
  const profiles = mongoProfileStore(db.collection('profiles'));
  const connections = mongoConnectionStore(db.collection('connections'));
  const posts = mongoPostStore(db.collection('posts'), ObjectId);
  const dms = mongoDmStore(db.collection('dms'));
  const ads = mongoAdStore(db.collection('ads'), ObjectId);
  const notifications = mongoNotificationStore(db.collection('notifications'));
  const jobs = mongoJobStore(db.collection('jobs'), db.collection('jobApplications'), ObjectId);
  const audit = mongoAuditStore(db.collection('auditEvents'));
  const publicCvs = mongoPublicCvStore(db.collection('publicCvs'));
  const settings = mongoSettingsStore(db.collection('settings'));
  await db.collection('publicCvs').createIndex({ userId: 1 }, { name: 'public_cvs_user' });
  await db.collection('profiles').createIndex({ updatedAt: -1 }, { name: 'profiles_recent' });
  await db.collection('connections').createIndex({ users: 1 }, { name: 'connections_users' });
  await db.collection('posts').createIndex({ authorId: 1, createdAt: -1 }, { name: 'posts_author' });
  await db.collection('dms').createIndex({ convId: 1, ts: -1 }, { name: 'dms_conv' });
  await db.collection('ads').createIndex({ createdAt: -1 }, { name: 'ads_recent' });
  await db.collection('notifications').createIndex({ userId: 1, ts: -1 }, { name: 'notifications_user' });
  await db.collection('jobs').createIndex({ createdAt: -1 }, { name: 'jobs_recent' });
  await db.collection('jobApplications').createIndex({ jobId: 1, userId: 1 }, { name: 'job_apps_unique', unique: true });
  await db.collection('jobApplications').createIndex({ userId: 1, createdAt: -1 }, { name: 'job_apps_user' });
  await db.collection('auditEvents').createIndex({ ts: -1 }, { name: 'audit_recent' });
  await db.collection('auditEvents').createIndex({ category: 1, ts: -1 }, { name: 'audit_category' });
  const mentorSessions = await connectMentorSessionStore(db);
  const mailCampaigns = await connectMailStore(db);
  log('social stores ready (profiles, connections, posts, dms, ads, notifications, jobs, audit, mentor sessions)');
  return { profiles, connections, posts, dms, ads, notifications, jobs, audit, publicCvs, settings, mentorSessions, mailCampaigns };
}

export function createMemorySocialStores() {
  return {
    profiles: createMemoryProfileStore(),
    connections: createMemoryConnectionStore(),
    posts: createMemoryPostStore(),
    dms: createMemoryDmStore(),
    ads: createMemoryAdStore(),
    notifications: createMemoryNotificationStore(),
    jobs: createMemoryJobStore(),
    audit: createMemoryAuditStore(),
    publicCvs: createMemoryPublicCvStore(),
    settings: createMemorySettingsStore(),
    mentorSessions: createMemoryMentorSessionStore(),
    mailCampaigns: createMemoryMailStore(),
  };
}
