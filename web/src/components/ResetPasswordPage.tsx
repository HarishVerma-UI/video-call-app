// /reset-password. Sign-in is passwordless now (email code), so:
//   • no ?token  → explains no password is needed, with a link to sign in.
//   • ?token=…   → a reset link emailed before the switch still works: choose a
//     new password, which signs you in.
import { ApiError } from '@vca/shared';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Line } from './Line';
import { HuddleLogo } from './Brand';

const tokenFromUrl = () => new URLSearchParams(location.search).get('token') ?? '';

export function ResetPasswordPage() {
  const token = tokenFromUrl();
  return (
    <div className="auth">
      <main className="auth__panel">
        <div className="auth__card">
          <a className="auth__brandmark auth__brandmark--link" href="/" aria-label="huddlex home page"><HuddleLogo /></a>
          <a className="auth__back" href="/login">← Back to sign in</a>
          {token ? <SetNewPassword token={token} /> : <NoPasswordNeeded />}
        </div>
      </main>
    </div>
  );
}

/* ---------- no token: passwords are no longer needed ---------- */
function NoPasswordNeeded() {
  return (
    <>
      <h1 className="auth__title">No password needed</h1>
      <p className="auth__lede">huddlex now signs you in with a 6-digit code sent to your email, so there’s nothing to reset.</p>
      <a className="btn btn--primary btn--wide" href="/login" data-testid="reset-to-login">Sign in with an email code</a>
    </>
  );
}

/* ---------- step 2: set a new password with the token ---------- */
function SetNewPassword({ token }: { token: string }) {
  const { resetPassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<{ password?: string; confirm?: string }>({});
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f: { password?: string; confirm?: string } = {};
    if (password.length < 8) f.password = 'Use at least 8 characters.';
    else if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) f.password = 'Mix in at least one letter and one number.';
    if (confirm !== password) f.confirm = 'Passwords don’t match.';
    setFields(f);
    if (Object.keys(f).length) return;

    setBusy(true); setError('');
    try {
      await resetPassword(token, password);
      // Signed in — land in the app with a clean URL.
      window.location.assign('/');
    } catch (err) {
      if (err instanceof ApiError && err.fields?.password) {
        setFields({ password: err.fields.password });
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not reset your password. Try again.');
      }
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="auth__title">Choose a new password</h1>
      <p className="auth__lede">Pick a new password for your account. You’ll be signed in right after.</p>
      {error && <p className="auth__msg" role="alert">{error} <a href="/login">Sign in with an email code</a>.</p>}
      <form className="auth__form" onSubmit={submit} noValidate>
        <Line name="new-password" label="New password" type="password" autoComplete="new-password" value={password} onChange={setPassword} error={fields.password} autoFocus />
        <Line name="confirm-password" label="Confirm new password" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={fields.confirm} />
        <button className="btn btn--primary" type="submit" disabled={busy} data-testid="reset-submit">
          {busy ? 'Saving…' : 'Set password & sign in'}
        </button>
      </form>
    </>
  );
}
