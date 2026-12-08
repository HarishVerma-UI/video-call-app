// Public job view at /jobs/<id> — shown to signed-out visitors who open a shared
// job link. Anyone can read the posting; applying sends them to sign in / sign up.
import { createApi, jobCategoryLabel, type Job } from '@vca/shared';
import { ShareJob } from './ShareJob';
import { useEffect, useMemo, useState } from 'react';
import { API_BASE } from '../../config';

/** "/jobs/abc123" → "abc123", else null. (Not the plural listing route "/jobs".) */
export function publicJobId(pathname: string): string | null {
  return pathname.match(/^\/jobs\/([^/]+)\/?$/)?.[1] ?? null;
}

const fmtSalary = (job: Job): string => {
  const c = job.salaryCurrency || '';
  const n = (v: number) => v.toLocaleString('en-IN');
  if (job.salaryMin && job.salaryMax) return `${c}${n(job.salaryMin)} – ${c}${n(job.salaryMax)}`;
  if (job.salaryMin) return `From ${c}${n(job.salaryMin)}`;
  if (job.salaryMax) return `Up to ${c}${n(job.salaryMax)}`;
  return '';
};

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

  if (error) {
    return (
      <div className="pubjob">
        <div className="pubjob__card pubjob__empty">
          <h1>{error === 'missing' ? 'This job isn’t available' : 'Couldn’t load this job'}</h1>
          <p>{error === 'missing' ? 'The posting may have been closed or removed.' : 'Please try again in a moment.'}</p>
          <a className="btn btn--primary" href="/">Go to Huddle</a>
        </div>
      </div>
    );
  }
  if (!job) return <div className="pubjob"><div className="pubjob__card"><span className="spinner" /></div></div>;

  const salary = fmtSalary(job);
  const applyHref = `/register?next=${encodeURIComponent(`/jobs/${job.id}`)}`;
  const signInHref = `/login?next=${encodeURIComponent(`/jobs/${job.id}`)}`;

  return (
    <div className="pubjob">
      <header className="pubjob__top">
        <a className="pubjob__brand" href="/">Huddle</a>
        <a className="btn btn--secondary btn--sm" href={signInHref}>Sign in</a>
      </header>

      <div className="pubjob__card">
        <div className="pubjob__eyebrow" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>Shared job <ShareJob job={job} /></div>
        <h1 className="pubjob__title">{job.title}</h1>
        <div className="pubjob__company">{job.company}{job.country ? ` · ${job.country}` : ''}</div>

        <div className="pubjob__tags">
          <span className="pubjob__tag">{job.type}</span>
          <span className="pubjob__tag">{job.experience}</span>
          {job.remote && <span className="pubjob__tag pubjob__tag--good">Remote</span>}
          {job.category && <span className="pubjob__tag">{jobCategoryLabel(job.category)}</span>}
          {salary && <span className="pubjob__tag pubjob__tag--pay">{salary}</span>}
        </div>

        {job.description && <section className="pubjob__sec"><h2>About the role</h2><p className="pubjob__desc">{job.description}</p></section>}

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

        <div className="pubjob__cta">
          <p>Sign in or create a free account to apply with your Huddle profile.</p>
          <div className="pubjob__cta-row">
            <a className="btn btn--primary" href={applyHref} data-testid="pubjob-apply">Create account & apply</a>
            <a className="btn btn--secondary" href={signInHref}>I already have an account</a>
          </div>
        </div>
      </div>
    </div>
  );
}
