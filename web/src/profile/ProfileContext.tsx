// The signed-in member's profile — one shared copy for every screen (Profile,
// Jobs, Resume, Feed, …) so they can never disagree.
//
//   profile        latest server copy (null until loaded)
//   save(patch)    merges into the full profile before PUT — the API replaces every
//                  field, so partial saves would wipe data
//   uploadCv(file) reads the CV, makes it THE CV everywhere (profile fields replaced by
//                  what the CV says, main CV in My CVs updated with its design kept),
//                  uploads the file and saves, in one step. Undo is offered for 30 s.
//
// The copy refreshes when the tab regains focus, so edits made in another tab or
// device show up without a reload.
import { ApiError, type ApiClient, type ParsedCv, type Profile } from '@vca/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { uploadContentType, uploadFile } from '../upload';

export type ProfileInput = Parameters<ApiClient['saveProfile']>[0];
/** Profile fields a CV can fill in. */
export type CvField = 'headline' | 'bio' | 'location' | 'mobile' | 'skills' | 'experience' | 'education';

/** Every editable field, so a save never blanks anything that wasn't meant to change. */
export function toInput(p: Partial<Profile> | null | undefined): ProfileInput {
  return {
    headline: p?.headline ?? '',
    bio: p?.bio ?? '',
    location: p?.location ?? '',
    mobile: p?.mobile ?? '',
    expectedSalary: p?.expectedSalary ?? '',
    skills: p?.skills ?? [],
    focusAreas: p?.focusAreas ?? [],
    mentor: !!p?.mentor,
    mentee: !!p?.mentee,
    openToReferrals: !!p?.openToReferrals,
    experience: (p?.experience ?? []).filter((x) => x.title || x.company),
    education: (p?.education ?? []).filter((x) => x.school || x.degree),
  };
}

/**
 * Merge a parsed CV into the profile. Single-value fields (headline, bio, …) fill
 * only when empty, so nothing the member typed is overwritten. Skills, experience
 * and education are UNION-merged: the CV's entries are added alongside whatever is
 * already there, de-duplicated. This is what makes every section of an uploaded CV
 * actually show up — even on a re-upload or when the profile already has a row or
 * two — without ever discarding the member's own edits.
 */
export function mergeCv(base: ProfileInput, parsed: ParsedCv | undefined): { next: ProfileInput; filled: CvField[] } {
  const next = { ...base };
  const filled: CvField[] = [];
  if (!parsed) return { next, filled };
  const empty = (v: unknown) => !String(v ?? '').trim();
  if (parsed.headline && empty(next.headline)) { next.headline = parsed.headline; filled.push('headline'); }
  if (parsed.summary && empty(next.bio)) { next.bio = parsed.summary; filled.push('bio'); }
  if (parsed.location && empty(next.location)) { next.location = parsed.location; filled.push('location'); }
  if (parsed.phone && empty(next.mobile)) { next.mobile = parsed.phone; filled.push('mobile'); }
  if (parsed.skills?.length) {
    const have = next.skills ?? [];
    const seen = new Set(have.map((s) => s.toLowerCase()));
    const added = parsed.skills.filter((s) => !seen.has(s.toLowerCase()));
    if (added.length) { next.skills = [...have, ...added]; filled.push('skills'); }
  }
  // Union-merge experience by title+company, education by school+degree, so the
  // CV's rows load in even when the profile already holds some, without dupes.
  if (parsed.experience?.length) {
    const have = (next.experience ?? []).filter((x) => x.title || x.company);
    const key = (x: { title?: string; company?: string }) => `${(x.title ?? '').trim().toLowerCase()}|${(x.company ?? '').trim().toLowerCase()}`;
    const seen = new Set(have.map(key));
    const added = parsed.experience.filter((x) => (x.title || x.company) && !seen.has(key(x)));
    if (added.length) { next.experience = [...have, ...added]; filled.push('experience'); }
  }
  if (parsed.education?.length) {
    const have = (next.education ?? []).filter((x) => x.school || x.degree);
    const key = (x: { school?: string; degree?: string }) => `${(x.school ?? '').trim().toLowerCase()}|${(x.degree ?? '').trim().toLowerCase()}`;
    const seen = new Set(have.map(key));
    const added = parsed.education.filter((x) => (x.school || x.degree) && !seen.has(key(x)));
    if (added.length) { next.education = [...have, ...added]; filled.push('education'); }
  }
  return { next, filled };
}

/**
 * Make a parsed CV the profile's content: every field the CV has replaces the profile's
 * (headline, summary, location, phone, skills, experience, education). Fields the CV
 * doesn't have are kept. `filled` lists what changed.
 */
export function replaceCv(base: ProfileInput, parsed: ParsedCv | undefined): { next: ProfileInput; filled: CvField[] } {
  const next = { ...base };
  const filled: CvField[] = [];
  if (!parsed) return { next, filled };
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
  const set = <K extends CvField & keyof ProfileInput>(field: K, value: ProfileInput[K] | undefined, has: boolean) => {
    if (!has || same(next[field], value)) return;
    next[field] = value as ProfileInput[K];
    filled.push(field);
  };
  set('headline', parsed.headline, !!parsed.headline?.trim());
  set('bio', parsed.summary, !!parsed.summary?.trim());
  set('location', parsed.location, !!parsed.location?.trim());
  set('mobile', parsed.phone, !!parsed.phone?.trim());
  set('skills', parsed.skills, !!parsed.skills?.length);
  set('experience', parsed.experience?.filter((x) => x.title || x.company), !!parsed.experience?.some((x) => x.title || x.company));
  set('education', parsed.education?.filter((x) => x.school || x.degree), !!parsed.education?.some((x) => x.school || x.degree));
  return { next, filled };
}

export interface CvResult { profile: Profile; filled: CvField[]; lowConfidence: boolean }

/**
 * Read → upload → fill → save, for any screen (also used at sign-up, before this
 * context exists). `base` is the full profile to merge into — pass the form's
 * unsaved values when uploading from the editor.
 */
export async function attachCv(api: ApiClient, file: File, base: ProfileInput, mode: 'replace' | 'merge' = 'replace'): Promise<CvResult> {
  const contentType = uploadContentType(file, 'cv'); // validates type + size first
  const parsed = await api.parseCv(file, contentType).then((r) => r.parsed).catch(() => undefined);
  const cvKey = await uploadFile(api, 'cv', file);
  const { next, filled } = mode === 'replace' ? replaceCv(base, parsed) : mergeCv(base, parsed);
  const { profile } = await api.saveProfile({ ...next, cvKey, cvName: file.name });
  return { profile, filled, lowConfidence: !parsed || parsed.lowConfidence };
}

interface ProfileValue {
  profile: Profile | null;
  loading: boolean;
  refresh: () => Promise<Profile | null>;
  /** Save changes on top of the current profile. */
  save: (patch: Partial<ProfileInput>) => Promise<Profile>;
  /** Upload a CV and make it the CV everywhere. `base` defaults to the saved profile. */
  uploadCv: (file: File, base?: ProfileInput) => Promise<CvResult>;
  /** Put the current profile into the main CV in My CVs (design kept), e.g. after a profile save. */
  syncMainCv: (p?: Profile) => Promise<void>;
  /** Adopt a profile the server just returned (e.g. after a photo upload). */
  replace: (p: Profile) => void;
}

const Ctx = createContext<ProfileValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { api, refreshPhoto, user } = useAuth();
  const [undo, setUndo] = useState<{ previous: Profile; id: number } | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef<Profile | null>(null);
  latest.current = profile;

  const adopt = useCallback((p: Profile) => {
    const photoChanged = latest.current?.photoUrl !== p.photoUrl;
    latest.current = p;
    setProfile(p);
    if (photoChanged) void refreshPhoto(); // keep avatars app-wide in step
  }, [refreshPhoto]);

  const refresh = useCallback(async () => {
    try {
      const { profile: p } = await api.myProfile();
      adopt(p);
      return p;
    } catch {
      return latest.current;
    } finally {
      setLoading(false);
    }
  }, [api, adopt]);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);

  const save = useCallback(async (patch: Partial<ProfileInput>) => {
    const current = latest.current ?? (await refresh());
    const { profile: p } = await api.saveProfile({ ...toInput(current), ...patch });
    adopt(p);
    return p;
  }, [api, adopt, refresh]);

  const syncMainCv = useCallback(async (p?: Profile, versionName?: string) => {
    const prof = p ?? latest.current;
    if (!user || !prof) return;
    // Best effort: the profile is already saved; My CVs catches up on its next sync.
    // The CV code is loaded on demand, so it stays out of every page's first download.
    await import('../components/career/mainCvSync')
      .then(({ putMainCvFromProfile }) => putMainCvFromProfile(api, user, prof, versionName))
      .catch(() => {});
  }, [api, user]);

  const uploadCv = useCallback(async (file: File, base?: ProfileInput) => {
    const current = latest.current ?? (await refresh());
    const result = await attachCv(api, file, base ?? toInput(current));
    adopt(result.profile);
    await syncMainCv(result.profile, 'Before CV upload');
    if (current) setUndo({ previous: current, id: Date.now() });
    return result;
  }, [api, adopt, refresh, syncMainCv]);

  // "Undo" for 30 seconds after an upload: the previous file and details come back everywhere.
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 30_000);
    return () => clearTimeout(t);
  }, [undo]);
  const undoUpload = async () => {
    if (!undo) return;
    setUndoBusy(true);
    try {
      const prev = undo.previous;
      const { profile: p } = await api.saveProfile({ ...toInput(prev), cvKey: prev.cvKey ?? '', cvName: prev.cvName ?? '' });
      adopt(p);
      await syncMainCv(p, 'Before undo');
      setUndo(null);
    } finally { setUndoBusy(false); }
  };

  const value = useMemo(() => ({ profile, loading, refresh, save, uploadCv, syncMainCv, replace: adopt }), [profile, loading, refresh, save, uploadCv, syncMainCv, adopt]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {undo && (
        <div className="cv-undo" role="status" data-testid="cv-undo" key={undo.id}>
          <span>Your CV is updated everywhere: profile, My CVs, Jobs and Job match.</span>
          <button type="button" onClick={() => void undoUpload()} disabled={undoBusy} data-testid="cv-undo-btn">{undoBusy ? 'Undoing…' : 'Undo'}</button>
          <button type="button" className="cv-undo__x" onClick={() => setUndo(null)} aria-label="Dismiss">×</button>
        </div>
      )}
    </Ctx.Provider>
  );
}

export function useProfile(): ProfileValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useProfile must be used inside <ProfileProvider>');
  return v;
}

/** User-facing error text for a failed CV upload. */
export const cvErrorText = (err: unknown) => (err instanceof ApiError ? err.message : (err as Error)?.message || 'Upload failed.');
