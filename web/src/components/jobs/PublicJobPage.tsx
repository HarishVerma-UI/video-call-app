// Public job view at /jobs/<id> — shown to signed-out visitors who open a shared
// job link. Anyone can read the posting; applying sends them to sign in / sign up.
import { createApi, jobCategoryLabel, type Job } from '@vca/shared';
import { currencyCode } from '../../currency';
import { ShareJob } from './ShareJob';
import { HuddleLogo } from '../Brand';
import { useEffect, useMemo, useState } from 'react';
import { API_BASE } from '../../config';

/** "/jobs/abc123" → "abc123", else null. (Not the plural listing route "/jobs".) */
export { publicJobId } from '../../pageRoutes';

const fmtSalary = (job: Job): string => {
  const code = currencyCode(job.salaryCurrency);
  const n = (v: number) => {
    if (code === 'INR' && v >= 1e5) return `₹${+(v / 1e5).toFixed(1)} LPA`;
    try { return /^[A-Z]{3}$/.test(code) ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(v) : `${job.salaryCurrency || ''}${v.toLocaleString('en-IN')}`; }
    catch { return `${job.salaryCurrency || ''}${v.toLocaleString('en-IN')}`; }
  };
  if (job.salaryMin && job.salaryMax) return `${n(job.salaryMin)} – ${n(job.salaryMax)}`;
  if (job.salaryMin) return `From ${n(job.salaryMin)}`;
  if (job.salaryMax) return `Up to ${n(job.salaryMax)}`;
  return '';
};

const TYPE_LABEL: Record<string, string> = { 'full-time': 'Full-time', 'part-time': 'Part-time', contract: 'Contract', internship: 'Internship' };
const LEVEL_LABEL: Record<string, string> = { entry: 'Entry level', mid: 'Mid level', senior: 'Senior', lead: 'Lead' };
const cap = (v: string) => v ? v.charAt(0).toUpperCase() + v.slice(1) : v;

const posted = (iso?: string | null): string => {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  if (!Number.isFinite(days) || days < 0) return '';
  if (days === 0) return 'Posted today';
  if (days === 1) return 'Posted yesterday';
  if (days < 30) return `Posted ${days} days ago`;
  return `Posted ${new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
};

type Block = { kind: 'h'; text: string } | { kind: 'p'; text: string } | { kind: 'ul'; items: string[] };
const BULLET = /^\s*(?:[-*•·▪◦‣]|\d{1,2}[.)])\s+/;

/** Plain-text description → headings ("Skills:" lines), bullet lists and paragraphs. */
export function descBlocks(text: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ kind: 'p', text: para.join(' ') }); para = []; } };
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (BULLET.test(line)) {
      flush();
      const item = line.replace(BULLET, '');
      const last = out[out.length - 1];
      if (last?.kind === 'ul') last.items.push(item); else out.push({ kind: 'ul', items: [item] });
      continue;
    }
    const head = /^([^:.!?]{2,60}):\s*(.*)$/.exec(line);
    if (head && !/https?$/i.test(head[1])) {
      flush();
      out.push({ kind: 'h', text: head[1] });
      if (head[2]) para.push(cap(head[2]));
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

const EMPLOYMENT: Record<string, string> = { 'full-time': 'FULL_TIME', 'part-time': 'PART_TIME', contract: 'CONTRACTOR', internship: 'INTERN' };

/** schema.org JobPosting, so the posting can show in Google for Jobs. */
export function jobPostingLd(job: Job, url: string): Record<string, unknown> {
  const posted = job.createdAt ? new Date(job.createdAt) : new Date();
  const until = new Date(posted.getTime() + 60 * 864e5); // postings are reviewed after 60 days
  const text = [job.description, job.requirements.length ? `Requirements:\n- ${job.requirements.join('\n- ')}` : '', job.skills.length ? `Skills: ${job.skills.join(', ')}` : '']
    .filter(Boolean).join('\n\n');
  const currency = /^[A-Z]{3}$/.test(job.salaryCurrency || '') ? job.salaryCurrency : '';
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org', '@type': 'JobPosting',
    title: job.title, description: text.replace(/</g, '&lt;').replace(/\n/g, '<br>'),
    datePosted: posted.toISOString().slice(0, 10), validThrough: until.toISOString(),
    employmentType: EMPLOYMENT[job.type] ?? 'OTHER',
    hiringOrganization: { '@type': 'Organization', name: job.company || 'Confidential' },
    directApply: !job.applyUrl, url, identifier: { '@type': 'PropertyValue', name: 'huddlex', value: job.id },
    ...(job.skills.length ? { skills: job.skills.join(', ') } : {}),
  };
  if (job.remote) {
    ld.jobLocationType = 'TELECOMMUTE';
    if (job.country) ld.applicantLocationRequirements = { '@type': 'Country', name: job.country };
  } else if (job.country) {
    ld.jobLocation = { '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: job.country } };
  }
  if (currency && (job.salaryMin || job.salaryMax)) {
    ld.baseSalary = { '@type': 'MonetaryAmount', currency, value: { '@type': 'QuantitativeValue', unitText: 'YEAR',
      ...(job.salaryMin ? { minValue: job.salaryMin } : {}), ...(job.salaryMax ? { maxValue: job.salaryMax } : {}) } };
  }
  return ld;
}

/** Title, description, canonical and JobPosting data for this posting (removed again on leave). */
function useJobSeo(job: Job | null) {
  useEffect(() => {
    if (!job) return;
    const url = `${location.origin}/jobs/${encodeURIComponent(job.id)}`;
    const desc = `${job.title} at ${job.company}${job.remote ? ' (remote)' : job.country ? `, ${job.country}` : ''}. ${job.description}`.replace(/\s+/g, ' ').slice(0, 155);
    document.title = `${job.title} at ${job.company} | Jobs on huddlex`;
    const added: Element[] = [];
    const meta = (attr: string, key: string, content: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); added.push(el); }
      el.setAttribute('content', content);
    };
    meta('name', 'description', desc);
    meta('name', 'robots', 'index, follow');
    meta('property', 'og:title', `${job.title} at ${job.company}`);
    meta('property', 'og:description', desc);
    meta('property', 'og:url', url);
    const canonical = document.createElement('link');
    canonical.rel = 'canonical'; canonical.href = url;
    const ld = document.createElement('script');
    ld.type = 'application/ld+json'; ld.dataset.testid = 'job-ld';
    ld.textContent = JSON.stringify(jobPostingLd(job, url)).replace(/</g, '\\u003c');
    document.head.append(canonical, ld);
    added.push(canonical, ld);
    return () => { for (const el of added) el.remove(); };
  }, [job]);
}

export function PublicJobPage({ jobId }: { jobId: string }) {
  const api = useMemo(() => createApi(API_BASE, () => null), []);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<'' | 'missing' | 'failed'>('');

  useEffect(() => {
    api.publicJob(jobId)
      .then((r) => setJob(r.job))
      .catch((e: { status?: number }) => setError(e?.status === 404 ? 'missing' : 'failed'));
  }, [api, jobId]);
  useJobSeo(job);

  const top = (
    <header className="pubjob__top">
      <a className="pubjob__brand" href="/" aria-label="huddlex home page"><HuddleLogo /></a>
      <nav className="pubjob__nav">
        <a className="pubjob__link" href="/jobs">Browse jobs</a>
        <a className="btn btn--secondary btn--sm" href={`/login?next=${encodeURIComponent(`/jobs/${jobId}`)}`}>Sign in</a>
      </nav>
    </header>
  );

  if (error) {
    return (
      <div className="pubjob">
        {top}
        <div className="pubjob__card pubjob__empty">
          <h1>{error === 'missing' ? 'This job isn’t available' : 'Couldn’t load this job'}</h1>
          <p>{error === 'missing' ? 'The posting may have been closed or removed.' : 'Please try again in a moment.'}</p>
          <a className="btn btn--primary" href="/jobs">See open jobs on huddlex</a>
        </div>
      </div>
    );
  }
  if (!job) return <div className="pubjob">{top}<div className="pubjob__card pubjob__empty"><span className="spinner" /></div></div>;

  const salary = fmtSalary(job);
  const applyHref = `/register?next=${encodeURIComponent(`/jobs/${job.id}`)}`;
  const signInHref = `/login?next=${encodeURIComponent(`/jobs/${job.id}`)}`;
  const company = job.company || 'Confidential company';
  const where = job.remote ? (job.country ? `Remote · ${job.country}` : 'Remote') : (job.country || '—');
  const facts: [string, string][] = [
    ['Location', where],
    ['Job type', TYPE_LABEL[job.type] ?? cap(job.type)],
    ['Experience', LEVEL_LABEL[job.experience] ?? cap(job.experience)],
    ...(job.category ? [['Category', jobCategoryLabel(job.category)] as [string, string]] : []),
    ...(salary ? [['Salary (yearly)', salary] as [string, string]] : []),
  ];
  const when = posted(job.createdAt);

  return (
    <div className="pubjob">
      {top}

      <div className="pubjob__layout">
        <main className="pubjob__card pubjob__main">
          <div className="pubjob__hero">
            <span className="pubjob__logo" aria-hidden="true">{company.trim().charAt(0).toUpperCase()}</span>
            <div className="pubjob__head">
              <h1 className="pubjob__title">{job.title}</h1>
              <div className="pubjob__company">{company}<span className="pubjob__dot" aria-hidden="true">·</span>{where}</div>
              <div className="pubjob__meta">
                {job.remote && <span className="pubjob__tag pubjob__tag--good">Remote</span>}
                {when && <span className="pubjob__when">{when}</span>}
              </div>
            </div>
            <div className="pubjob__share"><ShareJob job={job} /></div>
          </div>

          <dl className="pubjob__facts">
            {facts.map(([k, v]) => <div key={k} className="pubjob__fact"><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>

          {job.description && (
            <section className="pubjob__sec">
              <h2>About the role</h2>
              <div className="pubjob__desc">
                {descBlocks(job.description).map((b, i) => b.kind === 'h' ? <h3 key={i}>{b.text}</h3>
                  : b.kind === 'ul' ? <ul key={i} className="pubjob__list">{b.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
                  : <p key={i}>{b.text}</p>)}
              </div>
            </section>
          )}

          {job.requirements.length > 0 && (
            <section className="pubjob__sec">
              <h2>Requirements</h2>
              <ul className="pubjob__list">{job.requirements.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </section>
          )}

          {job.skills.length > 0 && (
            <section className="pubjob__sec">
              <h2>Skills</h2>
              <div className="pubjob__chips">{job.skills.map((s, i) => <span className="pubjob__chip" key={i}>{s}</span>)}</div>
            </section>
          )}
        </main>

        <aside className="pubjob__card pubjob__side" aria-label="Apply for this job">
          <h2 className="pubjob__side-title">Interested in this role?</h2>
          <p>Create a free huddlex account to apply with your profile and CV, and track your application.</p>
          <a className="btn btn--primary pubjob__btn" href={applyHref} data-testid="pubjob-apply">Create account &amp; apply</a>
          <a className="btn btn--secondary pubjob__btn" href={signInHref}>I already have an account</a>
          <ul className="pubjob__perks">
            <li>See how well your CV matches</li>
            <li>One-click apply to more jobs</li>
            <li>Free, takes under a minute</li>
          </ul>
        </aside>
      </div>

      <div className="pubjob__mobilebar">
        <span>{job.title}</span>
        <a className="btn btn--primary" href={applyHref}>Apply now</a>
      </div>

      <footer className="pubjob__foot">
        <span>© {new Date().getFullYear()} huddlex</span>
        <a href="/terms">Terms</a><a href="/privacy">Privacy</a>
      </footer>
    </div>
  );
}
