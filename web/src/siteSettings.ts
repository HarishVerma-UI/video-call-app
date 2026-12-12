// Site-wide switches an admin sets (Admin → Site settings), read once when the app loads
// and shared by every screen. Until the answer arrives the defaults apply (all shown),
// so a slow or failed request never hides anything by mistake.
import { createApi, type SiteSettings } from '@vca/shared';
import { useSyncExternalStore } from 'react';
import { API_BASE } from './config';

const DEFAULTS: SiteSettings = { resume: true, directApply: [], callTranscripts: true, sessionReports: true };
let current: SiteSettings = DEFAULTS;
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Fetch (again) from the server; everyone using the hook re-renders. */
export function refreshSiteSettings(): Promise<void> {
  loading = createApi(API_BASE, () => null).siteSettings()
    .then((s) => { current = { ...DEFAULTS, ...s }; emit(); })
    .catch(() => { /* keep what we have */ });
  return loading;
}
/** Use a value the admin just saved, without waiting for a reload. */
export function setSiteSettings(s: SiteSettings) { current = { ...DEFAULTS, ...s }; emit(); }

export function useSiteSettings(): SiteSettings {
  if (!loading) void refreshSiteSettings();
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current, () => current);
}
