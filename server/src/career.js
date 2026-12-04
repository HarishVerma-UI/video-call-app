// Career workspace, waitlists and account self-service.
//
//   GET    /api/career/workspace     your New CV documents, letters and job tracker   [signed in]
//   PUT    /api/career/workspace     save them { store, baseRev }  → 409 if another
//                                    device saved in between (the reply carries theirs)
//   GET    /api/waitlist             the waitlists you joined                          [signed in]
//   POST   /api/waitlist             join one { feature }                              [signed in]
//   GET    /api/admin/waitlist       every sign-up                                     [super admin]
//   GET    /api/account/export       everything Huddle holds about you, as JSON        [signed in]
//   DELETE /api/account              delete your account and all its data              [signed in]
//                                    { confirm: "DELETE", password? }
//
// Workspaces and waitlist sign-ups live in the settings store (one entry per
// member / sign-up), so they work with MongoDB and the in-memory store alike.
import { HttpError, readJson, sendJson } from './http.js';
import { recordAudit, actorOf } from './audit.js';
import { isSuperAdmin } from './auth/roles.js';
import { dummyVerify, verifyPassword } from './auth/password.js';

export const WAITLIST_FEATURES = ['expert-review', 'mock-interview'];
const MAX_WORKSPACE_BYTES = 4 * 1024 * 1024; // photos are stored inline as small JPEGs
const wsKey = (userId) => `workspace.${userId}`;
const wlKey = (userId, feature) => `waitlist.${userId}.${feature}`;

/**
 * Remove every piece of data Huddle holds for a user: account, profile, CV
 * files, posts, messages, connections, applications, notifications, the public
 * CV link, New CV documents and waitlist sign-ups. Used by self-service delete
 * and by the admin console.
 */
export async function purgeUserData(userId, { users, social = {}, media, log = () => {} }) {
  const { profiles, connections, posts, dms, jobs, notifications, publicCvs, settings, mentorSessions } = social;
  const profile = await profiles?.get?.(userId).catch(() => null);
  await Promise.all([
    media?.deleteFile?.(profile?.photoKey),
    media?.deleteFile?.(profile?.cvKey),
  ].filter(Boolean));
  await Promise.all([
    profiles?.remove?.(userId),
    connections?.removeByUser?.(userId),
    posts?.removeByAuthor?.(userId),
    dms?.removeByUser?.(userId),
    jobs?.removeApplicationsByUser?.(userId),
    notifications?.removeByUser?.(userId),
    publicCvs?.removeByUser?.(userId),
    settings?.remove?.(wsKey(userId)),
    settings?.removeByPrefix?.(`waitlist.${userId}.`),
    settings?.remove?.(`mentor.${userId}`),
    mentorSessions?.removeByUser?.(userId),
  ].filter(Boolean));
  await users.remove(userId);
  log(`account ${userId}: all data deleted`);
}

export function createCareer({ users, social = {}, media, requireUser, log = () => {} }) {
  const settings = social.settings;

  async function workspace(req, res, user) {
    if (!settings) throw new HttpError(503, 'Saving isn’t available right now.');
    if (req.method === 'GET') {
      const d = await settings.get(wsKey(user.id));
      sendJson(res, 200, { store: d?.value?.store ?? null, rev: d?.value?.rev ?? 0, updatedAt: d?.updatedAt ?? null });
      return;
    }
    if (req.method === 'PUT') {
      const body = await readJson(req, MAX_WORKSPACE_BYTES + 64 * 1024);
      const store = body.store;
      if (!store || typeof store !== 'object' || !Array.isArray(store.docs) || !Array.isArray(store.apps)) {
        throw new HttpError(400, 'That isn’t a valid set of documents.');
      }
      if (JSON.stringify(store).length > MAX_WORKSPACE_BYTES) {
        throw new HttpError(413, 'Your documents are too large to save (4 MB). Remove photos or old versions and try again.');
      }
      const cur = await settings.get(wsKey(user.id));
      const rev = cur?.value?.rev ?? 0;
      const baseRev = Number(body.baseRev ?? -1);
      if (cur && baseRev !== rev) {
        // Another device saved since this one loaded: hand back theirs to merge.
        sendJson(res, 409, { error: 'Your documents changed on another device.', code: 'stale', store: cur.value.store, rev, updatedAt: cur.updatedAt });
        return;
      }
      const saved = await settings.set(wsKey(user.id), { store, rev: rev + 1 }, user.id);
      sendJson(res, 200, { rev: rev + 1, updatedAt: saved.updatedAt });
      return;
    }
    throw new HttpError(405, 'Method not allowed');
  }

  async function waitlist(req, res, user) {
    if (!settings) throw new HttpError(503, 'The waitlist isn’t available right now.');
    if (req.method === 'GET') {
      const mine = await settings.list(`waitlist.${user.id}.`);
      sendJson(res, 200, { joined: mine.map((d) => d.value.feature) });
      return;
    }
    if (req.method === 'POST') {
      const { feature } = await readJson(req, 4 * 1024);
      if (!WAITLIST_FEATURES.includes(feature)) throw new HttpError(400, 'Unknown waitlist.');
      await settings.set(wlKey(user.id, feature), { feature, userId: user.id, name: user.name, email: user.email, at: new Date().toISOString() }, user.id);
      recordAudit({ ...actorOf(user), action: 'joined a waitlist', category: 'career', target: feature });
      sendJson(res, 200, { joined: true, feature });
      return;
    }
    throw new HttpError(405, 'Method not allowed');
  }

  async function exportAccount(res, user) {
    const full = await users.findById(user.id);
    const { profiles, posts, jobs, publicCvs, connections } = social;
    const [profile, applications, publicCv, ws, wl, network] = await Promise.all([
      profiles?.get?.(user.id),
      jobs?.applicationsForUser?.(user.id),
      publicCvs?.getByUser?.(user.id),
      settings?.get?.(wsKey(user.id)),
      settings?.list?.(`waitlist.${user.id}.`),
      connections?.listForUser?.(user.id).catch?.(() => null) ?? null,
    ]);
    const myPosts = posts?.listByAuthor ? await posts.listByAuthor(user.id).catch(() => []) : undefined;
    const data = {
      exportedAt: new Date().toISOString(),
      account: { id: full?.id, name: full?.name, email: full?.email, role: full?.role, createdAt: full?.createdAt ?? null, consentAt: full?.consentAt ?? null },
      profile: profile ? { ...profile, photoKey: undefined, cvKey: undefined, hasPhoto: !!profile.photoKey, hasCvFile: !!profile.cvKey } : null,
      jobApplications: applications ?? [],
      publicCvLink: publicCv ?? null,
      newCvDocuments: ws?.value?.store ?? null,
      waitlists: (wl ?? []).map((d) => d.value),
      ...(network ? { connections: network } : {}),
      ...(myPosts ? { posts: myPosts } : {}),
    };
    recordAudit({ ...actorOf(user), action: 'exported their data', category: 'account', target: user.email || user.id });
    sendJson(res, 200, data, { 'Content-Disposition': 'attachment; filename="huddle-my-data.json"', 'Cache-Control': 'no-store' });
  }

  async function deleteAccount(req, res, user) {
    const body = await readJson(req, 4 * 1024);
    if (body.confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm.', { fields: { confirm: 'Type DELETE to confirm.' } });
    const full = await users.findById(user.id);
    if (!full) throw new HttpError(404, 'Account not found.');
    if (isSuperAdmin(full.role)) throw new HttpError(400, 'The super admin account can’t be deleted here.');
    // Accounts with a password confirm it; social sign-in accounts confirm by typing DELETE.
    const ok = full.passwordHash ? await verifyPassword(String(body.password ?? ''), full.passwordHash) : (await dummyVerify('x'), true);
    if (!ok) throw new HttpError(403, 'That password isn’t right.', { fields: { password: 'That password isn’t right.' } });
    recordAudit({ ...actorOf(full), action: 'deleted their account', category: 'account', target: full.name || full.email || full.id });
    await purgeUserData(full.id, { users, social, media, log });
    sendJson(res, 200, { deleted: true });
  }

  return {
    async handle(req, res, pathname) {
      if (pathname === '/api/career/workspace') return (await workspace(req, res, await requireUser(req)), true);
      if (pathname === '/api/waitlist') return (await waitlist(req, res, await requireUser(req)), true);
      if (pathname === '/api/admin/waitlist' && req.method === 'GET') {
        const user = await requireUser(req);
        if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
        const all = settings ? await settings.list('waitlist.') : [];
        sendJson(res, 200, { entries: all.map((d) => d.value).sort((a, b) => String(b.at).localeCompare(String(a.at))) });
        return true;
      }
      if (pathname === '/api/account/export' && req.method === 'GET') return (await exportAccount(res, await requireUser(req)), true);
      if (pathname === '/api/account' && req.method === 'DELETE') return (await deleteAccount(req, res, await requireUser(req)), true);
      return false;
    },
  };
}
