// The small share icon on job cards and the job page (app styling).
import { useEffect, useState, type MouseEvent } from 'react';
import { SHARE_ICON, shareJob } from '../../shareJob';

export function ShareJob({ job, className = '' }: { job: { id: string; title: string; company?: string }; className?: string }) {
  const [done, setDone] = useState<'' | 'copied' | 'failed'>('');
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(''), 1800); return () => clearTimeout(t); }, [done]);
  const onClick = async (e: MouseEvent) => {
    e.stopPropagation();
    const r = await shareJob(job);
    if (r === 'copied' || r === 'failed') setDone(r);
  };
  const label = done === 'copied' ? 'Link copied' : done === 'failed' ? 'Couldn’t copy the link' : 'Share job';
  return (
    <button type="button" className={`jshare ${className}`} onClick={(e) => void onClick(e)} onKeyDown={(e) => e.stopPropagation()} aria-label={`Share ${job.title}`} title={label} data-testid="share-job">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={SHARE_ICON} /></svg>
      {done && <span className="jshare__tip" role="status">{label}</span>}
    </button>
  );
}
