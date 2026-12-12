// 1:1 mentor sessions: one record per booking, from request to rating.
// Memory version (tests / no-DB dev) and MongoDB version behind one interface,
// like the other stores. Mentor settings (tracks, open slots) live in the
// settings store under "mentor.<userId>"; only bookings need their own collection.
import { randomBytes } from 'node:crypto';

const now = () => new Date();
const copy = (d) => (d ? structuredClone(d) : null);

/** Session fields the API may change after creation. */
const PATCHABLE = ['meetProvider', 'meetUrl', 'joinUrl', 'googleEventId', 'status', 'reminderSentAt', 'completedAt', 'decidedAt', 'cancelledBy', 'ratings', 'doneMailSentAt', 'transcript', 'report'];

/**
 * Filter: { mentorId, menteeId, userId (either side), status: string|string[], startBefore: Date, startAfter: Date,
 *           reminderUnsent: true, doneMailUnsent: true, limit, skip }
 */
function matches(s, f) {
  if (f.mentorId && s.mentorId !== f.mentorId) return false;
  if (f.menteeId && s.menteeId !== f.menteeId) return false;
  if (f.roomId && s.roomId !== f.roomId) return false;
  if (f.userId && s.mentorId !== f.userId && s.menteeId !== f.userId) return false;
  if (f.status) {
    const list = Array.isArray(f.status) ? f.status : [f.status];
    if (!list.includes(s.status)) return false;
  }
  const at = new Date(s.startAt).getTime();
  if (f.startBefore && !(at < new Date(f.startBefore).getTime())) return false;
  if (f.startAfter && !(at > new Date(f.startAfter).getTime())) return false;
  if (f.reminderUnsent && s.reminderSentAt) return false;
  if (f.doneMailUnsent && s.doneMailSentAt) return false;
  if (f.q) {
    const needle = String(f.q).toLowerCase();
    if (![s.mentorName, s.menteeName, s.category, s.goal].join(' ').toLowerCase().includes(needle)) return false;
  }
  return true;
}

export function createMemoryMentorSessionStore() {
  const byId = new Map();
  return {
    kind: 'memory',
    async create(input) {
      const doc = { ...input, id: randomBytes(12).toString('hex'), ratings: {}, createdAt: now(), updatedAt: now() };
      byId.set(doc.id, doc);
      return copy(doc);
    },
    async get(id) { return copy(byId.get(id) ?? null); },
    async update(id, patch) {
      const cur = byId.get(id);
      if (!cur) return null;
      for (const k of PATCHABLE) if (patch[k] !== undefined) cur[k] = patch[k];
      cur.updatedAt = now();
      return copy(cur);
    },
    /** Change status only if it is still `from` (no double accept / double complete). */
    async transition(id, from, patch) {
      const cur = byId.get(id);
      if (!cur || !(Array.isArray(from) ? from : [from]).includes(cur.status)) return null;
      return this.update(id, patch);
    },
    async find(f = {}) {
      const list = [...byId.values()].filter((s) => matches(s, f)).sort((a, b) => new Date(b.startAt) - new Date(a.startAt));
      const skip = f.skip ?? 0;
      return { items: list.slice(skip, skip + (f.limit ?? 500)).map(copy), total: list.length };
    },
    async removeByUser(userId) {
      let n = 0;
      for (const [k, s] of byId) if (s.mentorId === userId || s.menteeId === userId) { byId.delete(k); n++; }
      return n;
    },
  };
}

const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function mongoFilter(f) {
  const q = {};
  if (f.mentorId) q.mentorId = f.mentorId;
  if (f.menteeId) q.menteeId = f.menteeId;
  if (f.roomId) q.roomId = f.roomId;
  if (f.userId) q.$or = [{ mentorId: f.userId }, { menteeId: f.userId }];
  if (f.status) q.status = Array.isArray(f.status) ? { $in: f.status } : f.status;
  if (f.startBefore || f.startAfter) {
    q.startAt = {};
    if (f.startBefore) q.startAt.$lt = new Date(f.startBefore);
    if (f.startAfter) q.startAt.$gt = new Date(f.startAfter);
  }
  if (f.reminderUnsent) q.reminderSentAt = null;
  if (f.doneMailUnsent) q.doneMailSentAt = null;
  if (f.q) {
    const r = { $regex: rx(f.q), $options: 'i' };
    q.$and = [{ $or: [{ mentorName: r }, { menteeName: r }, { category: r }, { goal: r }] }];
  }
  return q;
}

export function mongoMentorSessionStore(col) {
  const toS = (d) => d && { ...d, id: d._id, _id: undefined, startAt: d.startAt instanceof Date ? d.startAt.toISOString() : d.startAt };
  const clean = (d) => { if (!d) return null; const s = toS(d); delete s._id; return s; };
  return {
    kind: 'mongodb',
    async create(input) {
      const id = randomBytes(12).toString('hex');
      const doc = { _id: id, ...input, startAt: new Date(input.startAt), ratings: {}, reminderSentAt: null, doneMailSentAt: null, createdAt: now(), updatedAt: now() };
      await col.insertOne(doc);
      return clean(doc);
    },
    async get(id) { return clean(await col.findOne({ _id: id })); },
    async update(id, patch) {
      const $set = { updatedAt: now() };
      for (const k of PATCHABLE) if (patch[k] !== undefined) $set[k] = patch[k];
      return clean(await col.findOneAndUpdate({ _id: id }, { $set }, { returnDocument: 'after' }));
    },
    async transition(id, from, patch) {
      const $set = { updatedAt: now() };
      for (const k of PATCHABLE) if (patch[k] !== undefined) $set[k] = patch[k];
      const status = Array.isArray(from) ? { $in: from } : from;
      return clean(await col.findOneAndUpdate({ _id: id, status }, { $set }, { returnDocument: 'after' }));
    },
    async find(f = {}) {
      const q = mongoFilter(f);
      const [rows, total] = await Promise.all([
        col.find(q).sort({ startAt: -1 }).skip(f.skip ?? 0).limit(f.limit ?? 500).toArray(),
        col.countDocuments(q),
      ]);
      return { items: rows.map(clean), total };
    },
    async removeByUser(userId) { return (await col.deleteMany({ $or: [{ mentorId: userId }, { menteeId: userId }] })).deletedCount; },
  };
}

export async function connectMentorSessionStore(db) {
  const col = db.collection('mentorSessions');
  await col.createIndex({ mentorId: 1, startAt: -1 }, { name: 'mentor_sessions_mentor' });
  await col.createIndex({ menteeId: 1, startAt: -1 }, { name: 'mentor_sessions_mentee' });
  await col.createIndex({ status: 1, startAt: 1 }, { name: 'mentor_sessions_due' });
  await col.createIndex({ roomId: 1 }, { name: 'mentor_sessions_room' });
  return mongoMentorSessionStore(col);
}
