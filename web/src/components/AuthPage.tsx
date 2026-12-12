// Sign in / create account. Passwordless: everything goes through the email-code
// flow in OtpAuth (passwords are no longer offered; old reset links still work).
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { HuddleLogo } from './Brand';
import { ModeToggle } from './ModeToggle';
import { OtpAuth, type OtpProgress } from './OtpAuth';

type Tab = 'login' | 'register';
type InfoPage = 'about' | 'privacy';

function pathTab(): Tab {
  return location.pathname === '/register' ? 'register' : 'login';
}

/** Details carried over from the landing page, e.g. /register?role=recruiter&name=…&email=…&location=… */
function landingParams() {
  const q = new URLSearchParams(location.search);
  return {
    role: (q.get('role') === 'recruiter' ? 'recruiter' : 'member') as 'recruiter' | 'member',
    name: (q.get('name') ?? '').slice(0, 80),
    email: (q.get('email') ?? '').slice(0, 200),
  };
}
const TAB_TITLES = { login: 'Sign in | huddlex', register: 'Create your free account | huddlex' } as const;

function pathInfoPage(): InfoPage | null {
  if (location.pathname === '/about') return 'about';
  if (location.pathname === '/privacy') return 'privacy';
  return null;
}

/** Read ?oauth_error=… left by a failed social login redirect, then clean the URL. */
function readOAuthError(): string | null {
  try {
    const u = new URL(location.href);
    const err = u.searchParams.get('oauth_error');
    if (!err) return null;
    u.searchParams.delete('oauth_error');
    history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    return err;
  } catch {
    return null;
  }
}

// Social sign-in (Google / GitHub / Facebook) is switched off: email code only.

export function AuthPage() {
  const { notice } = useAuth();
  const [tab, setTabState] = useState<Tab>(pathTab);
  const infoPage = pathInfoPage();
  const [prefill] = useState(landingParams);
  const [message, setMessage] = useState<string | null>(() => readOAuthError() ?? notice);
  const [progress, setProgress] = useState<OtpProgress>({ step: 'email', signingUp: false });
  const early = progress.step === 'email' || progress.step === 'code';

  useEffect(() => setMessage((m) => m ?? notice), [notice]);
  useEffect(() => { document.title = infoPage ? `${infoPage === 'about' ? 'About' : 'Privacy'} | huddlex` : TAB_TITLES[tab]; }, [tab, infoPage]);

  const setTab = (t: Tab) => {
    setTabState(t);
    setMessage(null);
    const path = t === 'register' ? '/register' : '/login';
    if (!location.pathname.startsWith('/r/') && location.pathname !== path) history.replaceState(null, '', path);
  };

  return (
    <div className="auth auth--otp">
      <main className="auth__panel">
        <ModeToggle className="auth__mode" />
        {infoPage ? (
          <section className="auth__card auth__card--wide" aria-labelledby="public-page-title">
            <div className="auth__brandmark" aria-label="huddlex">
              <HuddleLogo />
            </div>
            <a className="auth__back" href="/login">← Back to sign in</a>
            <h1 className="auth__title" id="public-page-title">{infoPage === 'about' ? 'About huddlex' : 'Privacy'}</h1>
            {infoPage === 'about' ? (
              <>
                <p>huddlex brings people together for video calls and helps job seekers, talent partners and mentors connect around professional opportunities.</p>
                <p>Job seekers and mentors can build a profile and connect with others. Talent Partner tools and job requirements are available only to accounts approved by an administrator.</p>
                <p>Talent Partner applications are reviewed by the huddlex administrators. Choosing talent partner at sign-in does not grant access by itself.</p>
              </>
            ) : (
              <>
                <p>huddlex uses account information such as your name and email to provide sign-in and account services. Profile details you add, including work history, skills, location, and education, are used to support professional features.</p>
                <p>If you apply for talent partner access, the company, website, and explanation you submit are visible to administrators who review the application. Approved talent partners can use the talent partner features allowed by their account role.</p>
                <p>Video calls and messaging are provided as part of the service. Avoid adding sensitive information that is not needed for your profile. The operator of this huddlex deployment is responsible for configuring data retention and publishing any additional legal disclosures required for its users.</p>
              </>
            )}
            <a className="btn btn--primary btn--wide" href="/register">Create an account</a>
          </section>
        ) : <div className="auth__card otp-card">
          <a className="auth__brandmark auth__brandmark--link" href="/" aria-label="huddlex home page">
            <HuddleLogo />
          </a>
          <a className="auth__back" href="/" data-testid="back-home">← Back to home</a>
          <div className="seg" role="tablist" aria-label="Account">
            <button role="tab" aria-selected={tab === 'login'} className={tab === 'login' ? 'is-on' : ''} onClick={() => setTab('login')} data-testid="tab-login">
              Sign in (Quick OTP)
            </button>
            <button role="tab" aria-selected={tab === 'register'} className={tab === 'register' ? 'is-on' : ''} onClick={() => setTab('register')} data-testid="tab-register">
              Create account
            </button>
            <i className="seg__thumb" style={{ transform: `translateX(${tab === 'login' ? 0 : 100}%)` }} />
          </div>

          {/* A new email on the Sign in tab continues as a sign-up: say so, not "Welcome back". */}
          <h1 className="auth__title">{tab === 'login' && !progress.signingUp ? 'Welcome back' : progress.signingUp && tab === 'login' ? 'Finish creating your account' : 'Create your account'}</h1>
          <p className="auth__lede">
            {progress.signingUp
              ? 'Your email is verified. Pick your role and add your CV to finish.'
              : tab === 'login'
                ? 'Sign in with a 6-digit code sent to your email.'
                : 'Verify your email, pick your role, and let us fill your profile from your CV.'}
          </p>

          {message && (
            <p className="auth__msg" role="alert" data-testid="auth-message">
              {message}
            </p>
          )}

          <OtpAuth
            key={tab}
            tab={tab}
            initialEmail={prefill.email}
            initialName={prefill.name}
            initialRole={prefill.role}
            onMessage={setMessage}
            onProgress={setProgress}
          />

          {/* Only before the email is verified: later steps are past choosing sign-in or sign-up. */}
          {early && <p className="otp-cross">
            {tab === 'login'
              ? <>New to huddlex? <button type="button" className="link-btn" onClick={() => setTab('register')} data-testid="cross-register">Create an account</button></>
              : <>Already have an account? <button type="button" className="link-btn" onClick={() => setTab('login')} data-testid="cross-login">Sign in</button></>}
          </p>}
          <footer className="auth__legal--note" data-testid="login-legal">
            {/* Both tabs, until the sign-up form shows its own consent checkbox. */}
            {early && <p>By continuing you confirm you’re 18 or older and agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</p>}
            <p>Connect with people. Find your next opportunity. · <a href="/about">About</a></p>
          </footer>
        </div>}
        {infoPage && (
          <nav className="auth__legal" aria-label="Legal and company information">
            <a href="/about">About</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="/register">Create account</a>
          </nav>
        )}
      </main>
    </div>
  );
}
