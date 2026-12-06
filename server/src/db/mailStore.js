// Bulk email campaigns: one document per campaign with its recipients array.
// Counters (sent, failed, opened…) are updated atomically so pixel hits and the
// sender never overwrite each other. Memory store for tests / no database.
import { randomBytes } from 'node:crypto';

const now = () => new Date().toISOString();
const COUNTERS = ['sent', 'failed', 'skipped', 'opened', 'clicked', 'unsubscribed', 'opens', 'clicks'];
const copy = (x) => (x ? JSON.parse(JSON.stringify(x)) : null);
const summary = (c) => {
  if (!c) return null;
  const { recipients: _r, ...rest } = c;
  return rest;
};

export function createMemoryMailStore() {
  const byId = new Map();
  const rec = (id, i) => byId.get(id)?.recipients?.[i];
  return {
    kind: 'memory',
    async create(input) {
      const id = randomBytes(12).toString('hex');
      const doc = { ...input, id, status: 'sending', createdAt: now(), updatedAt: now(), ...Object.fromEntries(COUNTERS.map((k) => [k, 0])) };
      doc.skipped = doc.recipients.filter((r) => r.status === 'skipped').length;
      byId.set(id, doc);
      return copy(doc);
    },
    async get(id) { return copy(byId.get(id) ?? null); },
    async list({ page = 1, limit = 20 } = {}) {
      const all = [...byId.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { items: all.slice((page - 1) * limit, page * limit).map((c) => copy(summary(c))), total: all.length };
    },
    async activeIds() { return [...byId.values()].filter((c) => c.status === 'sending').map((c) => c.id); },
    async setStatus(id, status, extra = {}) {
      const c = byId.get(id);
      if (!c) return null;
      Object.assign(c, extra, { status, updatedAt: now() });
      return copy(summary(c));
    },
    async markSent(id, i, ok, error = '') {
      const r = rec(id, i);
      if (!r || r.status !== 'queued') return;
      r.status = ok ? 'sent' : 'failed';
      r.sentAt = now();
      if (!ok) r.error = String(error).slice(0, 200);
      byId.get(id)[ok ? 'sent' : 'failed']++;
    },
    async recordOpen(id, i) {
      const r = rec(id, i);
      if (!r) return false;
      if (!r.opens) { byId.get(id).opened++; r.firstOpenAt = now(); }
      r.opens = (r.opens ?? 0) + 1;
      r.lastOpenAt = now();
      byId.get(id).opens++;
      return true;
    },
    async recordClick(id, i) {
      const r = rec(id, i);
      if (!r) return false;
      if (!r.clicks) byId.get(id).clicked++;
      r.clicks = (r.clicks ?? 0) + 1;
      r.lastClickAt = now();
      byId.get(id).clicks++;
      return true;
    },
    async recordUnsubscribe(id, i) {
      const r = rec(id, i);
      if (!r || r.unsubscribedAt) return false;
      r.unsubscribedAt = now();
      byId.get(id).unsubscribed++;
      return true;
    },
  };
}

export function mongoMailStore(col) {
  const clean = (d) => { if (!d) return null; const { _id, ...rest } = d; return { id: _id, ...rest }; };
  return {
    kind: 'mongodb',
    async create(input) {
      const id = randomBytes(12).toString('hex');
      const doc = { _id: id, ...input, status: 'sending', createdAt: now(), updatedAt: now(), ...Object.fromEntries(COUNTERS.map((k) => [k, 0])) };
      doc.skipped = doc.recipients.filter((r) => r.status === 'skipped').length;
      await col.insertOne(doc);
      return clean(doc);
    },
    async get(id) { return clean(await col.findOne({ _id: id })); },
    async list({ page = 1, limit = 20 } = {}) {
      const [rows, total] = await Promise.all([
        col.find({}, { projection: { recipients: 0 } }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
        col.countDocuments({}),
      ]);
      return { items: rows.map(clean), total };
    },
    async activeIds() { return (await col.find({ status: 'sending' }, { projection: { _id: 1 } }).toArray()).map((d) => d._id); },
    async setStatus(id, status, extra = {}) {
      return clean(await col.findOneAndUpdate({ _id: id }, { $set: { ...extra, status, updatedAt: now() } }, { returnDocument: 'after', projection: { recipients: 0 } }));
    },
    async markSent(id, i, ok, error = '') {
      const p = `recipients.${i}`;
      await col.updateOne(
        { _id: id, [`${p}.status`]: 'queued' },
        { $set: { [`${p}.status`]: ok ? 'sent' : 'failed', [`${p}.sentAt`]: now(), ...(ok ? {} : { [`${p}.error`]: String(error).slice(0, 200) }) }, $inc: { [ok ? 'sent' : 'failed']: 1 } },
      );
    },
    async recordOpen(id, i) {
      const p = `recipients.${i}`;
      const first = await col.updateOne({ _id: id, [`${p}.email`]: { $exists: true }, [`${p}.opens`]: { $in: [0, null] } }, { $inc: { opened: 1 }, $set: { [`${p}.firstOpenAt`]: now() } });
      const r = await col.updateOne({ _id: id, [`${p}.email`]: { $exists: true } }, { $inc: { opens: 1, [`${p}.opens`]: 1 }, $set: { [`${p}.lastOpenAt`]: now() } });
      return first.matchedCount > 0 || r.matchedCount > 0;
    },
    async recordClick(id, i) {
      const p = `recipients.${i}`;
      await col.updateOne({ _id: id, [`${p}.email`]: { $exists: true }, [`${p}.clicks`]: { $in: [0, null] } }, { $inc: { clicked: 1 } });
      const r = await col.updateOne({ _id: id, [`${p}.email`]: { $exists: true } }, { $inc: { clicks: 1, [`${p}.clicks`]: 1 }, $set: { [`${p}.lastClickAt`]: now() } });
      return r.matchedCount > 0;
    },
    async recordUnsubscribe(id, i) {
      const p = `recipients.${i}`;
      const r = await col.updateOne({ _id: id, [`${p}.email`]: { $exists: true }, [`${p}.unsubscribedAt`]: { $exists: false } }, { $inc: { unsubscribed: 1 }, $set: { [`${p}.unsubscribedAt`]: now() } });
      return r.modifiedCount > 0;
    },
  };
}

export async function connectMailStore(db) {
  const col = db.collection('mailCampaigns');
  await col.createIndex({ createdAt: -1 }, { name: 'mail_campaigns_recent' });
  await col.createIndex({ status: 1 }, { name: 'mail_campaigns_status' });
  return mongoMailStore(col);
}
