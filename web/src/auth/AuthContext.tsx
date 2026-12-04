import { createApi, type ApiClient, type AuthResponse, type AuthUser } from '@vca/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { API_BASE } from '../config';

const KEY = 'huddle:session';

interface Session {
  token: string;
  user: AuthUser;
  expiresAt: string;
}

type Status = 'checking' | 'signed-in' | 'signed-out';

interface AuthValue {
  status: Status;
  user: AuthUser | null;
  token: string | null;
  api: ApiClient;
  /** `beforeEnter` runs after the server accepts, before the app switches screens (for the exit animation). */
  login: (email: string, password: string, mode?: 'user' | 'recruiter', beforeEnter?: () => Promise<void>) => Promise<void>;
  register: (input: Parameters<ApiClient['register']>[0], beforeEnter?: () => Promise<void>) => Promise<void>;
  /** Email-code sign-in: signs an existing account in (returns null), or returns the sign-up ticket for a new email. */
  verifyEmailCode: (email: string, code: string, mode?: 'user' | 'recruiter', beforeEnter?: () => Promise<void>) => Promise<string | null>;
  /** Finish a passwordless sign-up (after verifyEmailCode returned a ticket). */
  emailSignup: (input: Parameters<ApiClient['emailSignup']>[0], beforeEnter?: () => Promise<void>) => Promise<void>;
  logout: (reason?: string) => void;
  /** Change name/email; keeps you signed in with the fresh token. */
  updateProfile: (input: { name?: string; email?: string; currentPassword?: string }) => Promise<AuthUser>;
  /** Change password (currentPassword null = set a first one); this device stays signed in, other devices are signed out. */
  changePassword: (currentPassword: string | null, newPassword: string) => Promise<void>;
  /** Finish a password reset with a token from the email link; signs this device in. */
  resetPassword: (token: string, password: string) => Promise<void>;
  /** Re-read the user (e.g. after a change elsewhere). */
  refreshUser: () => Promise<void>;
  /** The signed-in user's profile photo URL (null if none). Shown in avatars app-wide. */
  photoUrl: string | null;
  /** Re-read the signed-in user's profile photo (call after uploading a new one). */
  refreshPhoto: () => Promise<void>;
  /** Message to show on the sign-in page (e.g. "session expired"). */
  notice: string | null;
}

const Ctx = createContext<AuthValue | null>(null);

const BLANK_USER: AuthUser = { id: '', name: '', email: '', createdAt: '' };

/** After a social login the server sends us back with the token in the URL hash. */
function readOAuthToken(): string | null {
  try {
    const h = location.hash;
    const m = h.match(/(?:^#|&)auth_token=([^&]+)/);
    if (!m) return null;
    const token = decodeURIComponent(m[1]);
    // Strip the token from the URL so it isn't left in history or copied.
    const cleaned = h.replace(/(?:^#|&)auth_token=[^&]+/, '').replace(/^#/, '');
    history.replaceState(null, '', location.pathname + location.search + (cleaned ? `#${cleaned}` : ''));
    return token || null;
  } catch {
    return null;
  }
}

// Read once at module load, before React renders, so StrictMode's double-invoked
// state initializers can't consume (and clear) the token twice.
const OAUTH_TOKEN = readOAuthToken();

function load(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
    if (!s?.token || !s.user) return null;
    if (new Date(s.expiresAt).getTime() < Date.now()) return null;
    return s;
  } catch {
    return null;
  }
}
function save(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage disabled — session lasts for this tab only */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => {
    if (OAUTH_TOKEN) {
      // Provisional session; the /me check below fills in the real user and persists it.
      return { token: OAUTH_TOKEN, user: BLANK_USER, expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString() };
    }
    return load();
  });
  const [status, setStatus] = useState<Status>(() => (session ? 'checking' : 'signed-out'));
  const [notice, setNotice] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(session?.token ?? null);
  tokenRef.current = session?.token ?? null;

  const logout = useCallback((reason?: string) => {
    // "/" is the public landing page when signed out — send members to the sign-in form instead.
    if (location.pathname === '/') history.replaceState(null, '', '/login');
    save(null);
    setSession(null);
    setStatus('signed-out');
    setPhotoUrl(null);
    setNotice(reason ?? null);
  }, []);

  const api = useMemo(
    () => createApi(API_BASE, () => tokenRef.current, () => logout('Your session expired. Please sign in again.')),
    [logout],
  );

  // Confirm a stored token is still valid (and refresh the user's details).
  useEffect(() => {
    if (status !== 'checking') return;
    let cancelled = false;
    api
      .me()
      .then(({ user }) => {
        if (cancelled) return;
        setSession((s) => {
          const next = s ? { ...s, user } : s;
          save(next);
          return next;
        });
        setStatus('signed-in');
      })
      .catch((err) => {
        if (cancelled) return;
        // Offline with a previously saved session? Trust it; the next call re-checks.
        if (err?.status === 0 && session && session.user.id) setStatus('signed-in');
        else logout();
      });
    return () => {
      cancelled = true;
    };
  }, [status, api, logout, session]);

  // Sign out everywhere when another tab signs out.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      const s = load();
      setSession(s);
      setStatus(s ? 'signed-in' : 'signed-out');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const accept = useCallback((r: AuthResponse) => {
    const s = { token: r.token, user: r.user, expiresAt: r.expiresAt };
    save(s);
    tokenRef.current = s.token;
    setSession(s);
    setNotice(null);
    setStatus('signed-in');
  }, []);

  const refreshPhoto = useCallback(async () => {
    try {
      const { profile } = await api.myProfile();
      setPhotoUrl(profile.photoUrl ?? null);
    } catch {
      /* ignore — avatars fall back to initials */
    }
  }, [api]);

  // Load the signed-in user's profile photo once, so avatars app-wide can show it.
  const signedIn = status === 'signed-in';
  useEffect(() => {
    if (signedIn) void refreshPhoto();
  }, [signedIn, refreshPhoto]);

  const value: AuthValue = {
    status,
    user: status === 'signed-in' ? session?.user ?? null : null,
    token: status === 'signed-in' ? session?.token ?? null : null,
    api,
    notice,
    logout,
    login: async (email, password, mode = 'user', beforeEnter) => {
      const r = await api.login({ email, password, mode });
      await beforeEnter?.();
      accept(r);
    },
    verifyEmailCode: async (email, code, mode, beforeEnter) => {
      const r = await api.verifyEmailCode({ email, code, ...(mode ? { mode } : {}) });
      if ('needsSignup' in r) return r.ticket;
      await beforeEnter?.();
      accept(r);
      return null;
    },
    emailSignup: async (input, beforeEnter) => {
      const r = await api.emailSignup(input);
      tokenRef.current = r.token;
      try {
        await beforeEnter?.();
      } catch (error) {
        tokenRef.current = null;
        throw error;
      }
      accept(r);
    },
    register: async (input, beforeEnter) => {
      const r = await api.register(input);
      tokenRef.current = r.token;
      try {
        await beforeEnter?.();
      } catch (error) {
        tokenRef.current = null;
        throw error;
      }
      accept(r);
    },
    updateProfile: async (input) => {
      const r = await api.updateProfile(input);
      accept(r);
      return r.user;
    },
    changePassword: async (currentPassword, newPassword) => {
      accept(await api.changePassword(currentPassword === null ? { newPassword } : { currentPassword, newPassword }));
    },
    resetPassword: async (token, password) => {
      accept(await api.resetPassword({ token, password }));
    },
    refreshUser: async () => {
      const { user } = await api.me();
      setSession((s) => {
        const next = s ? { ...s, user } : s;
        save(next);
        return next;
      });
    },
    photoUrl,
    refreshPhoto,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}
