// Privacy Policy (/privacy) and Terms of Service (/terms), readable signed in or not.
// Based on the founder's drafts (30 Nov 2026), corrected to describe only what Huddle
// actually does. Update CONTACT and the AI paragraph when those facts change.
import { useEffect, type ReactNode } from 'react';
import { HuddleLogo } from './Brand';

export const LEGAL_UPDATED = '30 November 2026';
/** Mailboxes named in the policy: they must exist and be read. */
export const CONTACT = {
  privacy: (import.meta.env.VITE_PRIVACY_EMAIL as string | undefined) || 'privacy@huddlen.co',
  support: (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) || 'support@huddlen.co',
};

export const isLegalPath = (p: string) => /^\/(privacy|terms)\/?$/.test(p);

function Shell({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | Huddle`; window.scrollTo(0, 0); }, [title]);
  return (
    <div className="legal">
      <header className="legal__bar">
        <a className="legal__brand" href="/" aria-label="Huddle home page"><HuddleLogo /></a>
        <nav aria-label="Legal"><a href="/privacy" aria-current={title === 'Privacy Policy' ? 'page' : undefined}>Privacy</a><a href="/terms" aria-current={title === 'Terms of Service' ? 'page' : undefined}>Terms</a></nav>
      </header>
      <main className="legal__doc">
        <h1>{title}</h1>
        <p className="legal__meta">Effective and last updated {LEGAL_UPDATED} · Huddle, Bengaluru, Karnataka, India</p>
        {children}
      </main>
      <footer className="legal__foot"><a href="/">Home</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <span>Privacy questions: {CONTACT.privacy}</span></footer>
    </div>
  );
}

function Privacy() {
  return (
    <Shell title="Privacy Policy">
      <p>Huddle (“we”, “us”) helps people build CVs, find jobs and meet over video. We process personal data under India’s Digital Personal Data Protection Act, 2023 (DPDP Act) and the Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011. You are the Data Principal; Huddle is the Data Fiduciary.</p>

      <h2>1. Data we collect</h2>
      <ul>
        <li><b>Account:</b> name, email, a hashed password (or the ID from Google, GitHub or Facebook if you sign in with them), your account type (job seeker, talent partner or administrator), whether you are a mentor, and when you gave consent.</li>
        <li><b>Career data:</b> CV files you upload (PDF, Word or text), the details read from them, your profile, CVs and cover letters you make in New CV, and your job application tracker. These are stored with your account.</li>
        <li><b>Activity:</b> job applications and their status, posts, messages, connections and notifications.</li>
        <li><b>Technical:</b> IP address, browser details and sign-in times, used for security and rate limiting.</li>
        <li><b>Video calls:</b> live audio and video pass between participants through our servers. <b>We do not record calls.</b></li>
      </ul>

      <h2>2. Why we use it</h2>
      <ol>
        <li><b>CV reading and scoring:</b> to show your CV strength, your match for a job, and whether your profile is ready to apply.</li>
        <li><b>Applications:</b> your profile and CV go to a talent partner only when you click Apply on their job.</li>
        <li><b>Public CV link (optional):</b> if you publish one, your CV is shown at <code>/cv/your-handle</code>. Your phone number and email stay hidden unless you switch them on. You can turn the link off at any time.</li>
        <li><b>Alerts:</b> password resets and updates on your applications, in the app and by email.</li>
        <li><b>Security:</b> to prevent spam, abuse and unauthorized access.</li>
      </ol>
      <p>We <b>never sell, rent or trade</b> your personal data.</p>

      <h2>3. Services that process data for us</h2>
      <ul>
        <li><b>Amazon Web Services (AWS):</b> hosts the app and database. Our servers are in <b>Sydney, Australia</b>, so your data is stored outside India.</li>
        <li><b>Google Gemini API:</b> when you use the AI CV Builder, your chat messages and CV draft are sent to Google to write replies. We ask Google not to store them. Until Huddle uses Google’s paid API tier, Google’s terms allow it to use this content to improve its products, so don’t share sensitive personal details in the chat.</li>
        <li><b>Email delivery provider:</b> sends password resets and application updates.</li>
        <li><b>Google, GitHub or Facebook:</b> only if you choose to sign in with them.</li>
      </ul>

      <h2>4. Your rights</h2>
      <ul>
        <li><b>Access and portability:</b> download everything we hold about you from <b>Profile → Account &amp; Privacy → Download my data</b> (JSON).</li>
        <li><b>Correction:</b> edit your profile and CVs at any time.</li>
        <li><b>Erasure:</b> delete your account from <b>Profile → Account &amp; Privacy → Delete account</b>. Your account, profile, CV files, posts, messages, applications, public CV link and New CV documents are deleted at once. Copies in our nightly backups are overwritten within 7 days.</li>
        <li><b>Withdraw consent:</b> deleting your account withdraws it. You can also email us.</li>
        <li><b>Grievances:</b> contact our Grievance Officer below.</li>
      </ul>

      <h2>5. Retention and security</h2>
      <ul>
        <li>We keep your data while your account is open, and delete it when you delete your account.</li>
        <li>Security: HTTPS for all traffic, passwords hashed with scrypt, role-based access for talent partners and administrators, rate limits on sign-in and uploads, and nightly backups kept for 7 days.</li>
      </ul>

      <h2>6. Age</h2>
      <p>Huddle is for people aged <b>18 and over</b>. We do not knowingly collect data from anyone younger.</p>

      <h2>7. Grievance Officer</h2>
      <p>Harish Kumar Verma, Founder and Grievance Officer, Huddle, Bengaluru, Karnataka, India · <b>{CONTACT.privacy}</b>. We acknowledge grievances within 48 hours and resolve them within 7 business days.</p>
    </Shell>
  );
}

function Terms() {
  return (
    <Shell title="Terms of Service">
      <p>By using Huddle you agree to these Terms. If you do not agree, please do not use Huddle.</p>

      <h2>1. Eligibility and your account</h2>
      <ul>
        <li>You must be at least <b>18 years old</b> and able to enter a binding contract under the Indian Contract Act, 1872.</li>
        <li>Keep your sign-in details safe. You are responsible for activity on your account.</li>
        <li>Give accurate information on your CV, profile and job posts. Impersonation, fake job posts or false credentials lead to the account being closed.</li>
      </ul>

      <h2>2. Job seekers, talent partners and video calls</h2>
      <ul>
        <li><b>Job seekers:</b> you own your CVs, cover letters and content. You let Huddle store, read, score and show them as your settings allow.</li>
        <li><b>Talent Partners:</b> talent partner access is approved by our team. Use candidate data only for genuine hiring. Scraping contact details, mass messaging or charging candidates for interviews is not allowed.</li>
        <li><b>Video calls:</b> behave professionally. Harassment, hate speech and recording others without their consent are not allowed.</li>
        <li><b>Mentor sessions:</b> CV reviews and mock interviews are 1:1 sessions with mentors. Mentors are paid by Huddle for their sessions, so never pay a mentor directly.</li>
      </ul>

      <h2>3. AI features</h2>
      <p>Huddle uses software and AI to estimate your CV strength and job match and to suggest wording. These are advice only. They do not guarantee interviews, shortlisting or job offers. Check every AI suggestion before you use it.</p>

      <h2>4. Fees</h2>
      <p>Huddle is free to use today. If we introduce paid plans, their prices and terms will be shown to you before you pay.</p>

      <h2>5. Intellectual property</h2>
      <p>Huddle’s name, logo, design, software and scoring methods belong to Huddle. Do not copy, reverse-engineer or resell them without written permission.</p>

      <h2>6. Limitation of liability</h2>
      <p>To the extent Indian law allows, Huddle is provided “as is” and “as available”. We are not liable for indirect or consequential losses, hiring decisions made by employers, or temporary interruptions.</p>

      <h2>7. Governing law</h2>
      <p>These Terms are governed by the laws of India. Disputes are subject to the exclusive jurisdiction of the courts in Bengaluru, Karnataka.</p>

      <h2>8. Contact</h2>
      <p>Support: <b>{CONTACT.support}</b> · Privacy and grievances: <b>{CONTACT.privacy}</b> · Bengaluru, Karnataka, India</p>
    </Shell>
  );
}

export function LegalPage({ path }: { path: string }) {
  return /^\/terms/.test(path) ? <Terms /> : <Privacy />;
}
