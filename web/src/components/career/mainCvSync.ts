// One CV everywhere: after a CV upload (or a profile save) the main CV in My CVs gets
// the same content, keeping its design. Works from any page: it updates the member's
// saved workspace on the server (merging with anything unsynced in this browser) and
// this browser's copy, so My CVs shows it straight away.
import type { ApiClient, ApiError, Profile } from '@vca/shared';
import { cvFromProfile } from './MasterCv';
import { loadMeta, loadStore, mergeStores, normalizeStore, saveMeta, saveStore, withMainCv, type Store } from './builder/model';
import type { CvData } from './CvPaper';

export async function putMainCv(api: ApiClient, userId: string, cv: CvData, versionName?: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const w = await api.careerWorkspace();
    const server = normalizeStore(w.store as Partial<Store> | null);
    const meta = loadMeta(userId);
    // Merge with this browser's copy too (newest edit per document wins), so a template
    // or design change that hasn't reached the account yet is never overwritten.
    const base = mergeStores(server, loadStore(userId));
    const { store, changed } = withMainCv(base, cv, versionName);
    if (!changed && !meta.pending) return false;
    try {
      const r = await api.saveCareerWorkspace({ store, baseRev: w.rev });
      saveStore(userId, store);
      saveMeta(userId, { rev: r.rev, pending: false, synced: true });
      return true;
    } catch (e) {
      if ((e as ApiError)?.status !== 409) throw e;
    }
  }
  return false;
}

/** The profile as a CV (name and email from the account), into the main CV. */
export function putMainCvFromProfile(api: ApiClient, user: { id: string; name: string; email?: string | null }, profile: Profile, versionName?: string) {
  return putMainCv(api, user.id, cvFromProfile(profile, { name: user.name, email: user.email ?? '' }), versionName);
}
