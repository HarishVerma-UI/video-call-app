// Public CV at <app>/cv/<handle> (older links: <app>/<mobile number>), open to anyone,
// no sign-in. Shows the copy the member published, in their template or their own
// My CVs design, with PDF / CSV downloads. Phone and email only when the owner chose.
import { createApi, type PublicCv } from '@vca/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE } from '../../config';
import { CV_LABELS, CvPaper, TEMPLATE_IDS, type TemplateId } from './CvPaper';
import { downloadCsv, downloadPdf } from './CvExport';
import { ResumePage } from './builder/Page';
import { PAGE, toPlainText, type ResumeBody } from './builder/model';
import { downloadPagePdf } from './builder/tools';
import './builder/builder.css';
import './career.css';

/** "/cv/priya-sharma" → "priya-sharma"; older "/919876543210" → "919876543210"; else null. */
export function publicCvSlug(pathname: string): string | null {
  return pathname.match(/^\/cv\/([a-z0-9-]{3,40})\/?$/)?.[1] ?? pathname.match(/^\/(\d{7,15})\/?$/)?.[1] ?? null;
}

export function PublicCvPage({ slug }: { slug: string }) {
  const api = useMemo(() => createApi(API_BASE, () => null), []);
  const [data, setData] = useState<PublicCv | null>(null);
  const [error, setError] = useState<'' | 'missing' | 'failed'>('');
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  // Members share these links themselves; keep them out of search results.
  useEffect(() => {
    const m = document.createElement('meta');
    m.name = 'robots';
    m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    return () => m.remove();
  }, []);
  useEffect(() => {
    api.publicCv(slug)
      .then((r) => { setData(r); document.title = `${r.cv.name || 'CV'} | CV`; })
      .catch((e: { status?: number }) => setError(e?.status === 404 ? 'missing' : 'failed'));
  }, [api, slug]);
  const tpl: TemplateId = TEMPLATE_IDS.includes(data?.template as TemplateId) ? (data!.template as TemplateId) : 'modern-tech';
  const design = (data?.resume ?? null) as ResumeBody | null;
  const pageW = design ? PAGE[design.design.page].w : 794;
  const pageH = design ? PAGE[design.design.page].h : 1123;
  useEffect(() => {
    const fit = () => { const w = wrap.current?.clientWidth; if (w) setScale(Math.min(1, w / pageW)); };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [data, pageW]);

  const pdf = async () => {
    if (!data) return;
    setBusy(true);
    try {
      if (design) await downloadPagePdf(<ResumePage body={design} docId="public" />, { page: design.design.page, fileName: `${(data.cv.name || 'cv').replace(/[^\p{L}\p{N}]+/gu, '-')}-CV.pdf`, title: data.cv.name || 'CV', text: toPlainText(design) });
      else await downloadPdf(data.cv, tpl);
    } finally { setBusy(false); }
  };

  return (
    <div className="pcv">
      <div className="pcv__bar">
        <a className="pcv__brand" href="/">Huddle <span>· Resume</span></a>
        {data && (
          <div className="pcv__btns">
            <button className="pcv__btn pcv__btn--primary" onClick={() => void pdf()} disabled={busy} data-testid="pcv-pdf">{busy ? 'Preparing…' : 'Download PDF'}</button>
            <button className="pcv__btn" onClick={() => downloadCsv(data.cv)} data-testid="pcv-csv">Download CSV</button>
          </div>
        )}
      </div>
      {!data && !error && <div className="pcv__msg" aria-busy="true"><p>Loading CV…</p></div>}
      {error && (
        <div className="pcv__msg" data-testid="pcv-missing">
          <h1>{error === 'missing' ? 'No CV at this link' : 'Couldn’t load this CV'}</h1>
          <p>{error === 'missing' ? 'It may have been turned off by its owner, or the link is wrong.' : 'Please check your connection and try again.'}</p>
        </div>
      )}
      {data && (
        <div className="pcv__paper" ref={wrap} style={{ height: pageH * scale }} data-testid="pcv-paper">
          <div style={{ width: pageW, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
            {design ? <ResumePage body={design} docId="public" /> : <CvPaper cv={data.cv} tpl={tpl} t={CV_LABELS} />}
          </div>
        </div>
      )}
      {data && <p className="pcv__foot">{!data.showContact && 'Contact details are hidden by the owner. · '}Updated {new Date(data.updatedAt).toLocaleDateString()} · Made with Huddle</p>}
    </div>
  );
}
