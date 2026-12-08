// Share a job: the phone's share sheet where there is one, else copy the link.
// The link is the job's own page (/jobs/<id>), which works signed in or out.
export const jobUrl = (id: string) => `${location.origin}/jobs/${encodeURIComponent(id)}`;

export async function shareJob(job: { id: string; title: string; company?: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const url = jobUrl(job.id);
  const text = `${job.title}${job.company ? ` at ${job.company}` : ''} on huddlex`;
  if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: text, text, url }); return 'shared'; } catch (e) { return (e as Error)?.name === 'AbortError' ? 'cancelled' : 'failed'; }
  }
  try { await navigator.clipboard.writeText(url); return 'copied'; } catch { /* old browsers / no permission */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = url; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok ? 'copied' : 'failed';
  } catch { return 'failed'; }
}

/** The share icon's path (a box with an arrow up), 24×24 stroke. */
export const SHARE_ICON = 'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13';
