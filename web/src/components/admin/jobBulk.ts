// Bulk jobs from JSON: one array, two kinds of item.
//   · no "id"   → a new job (needs "title" and "company")
//   · with "id" → an update to that job; only the fields given change
// Talent partners can only update their own jobs (the server checks it again).
import type { Job, JobInput } from '@vca/shared';

export const JOB_FIELDS = [
  'title', 'company', 'category', 'type', 'experience', 'country', 'remote',
  'salaryMin', 'salaryMax', 'salaryCurrency', 'description', 'requirements', 'skills',
  'applyUrl', 'source', 'active',
] as const;
type Field = (typeof JOB_FIELDS)[number];

export const ALLOWED = {
  /** Same list as the server's JOB_CATS. */
  category: ['tech', 'data', 'design', 'product', 'sales', 'marketing', 'hr', 'finance', 'operations', 'support', 'telecalling', 'non-tech'],
  type: ['full-time', 'part-time', 'contract', 'internship'],
  experience: ['entry', 'mid', 'senior', 'lead'],
} as const;

export interface PlanItem { index: number; input: Partial<JobInput>; label: string }
export interface UpdateItem extends PlanItem { id: string; changed: Field[] }
export interface JobPlan {
  creates: PlanItem[];
  updates: UpdateItem[];
  invalid: { index: number; why: string }[];
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strList = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[,\n]/) : []).map((s) => s.trim()).filter(Boolean);

/** Check one item's fields; returns the cleaned input or why it can't be used. */
function clean(o: Record<string, unknown>, categories: readonly string[]): { input: Partial<JobInput> } | { why: string } {
  const unknown = Object.keys(o).filter((k) => k !== 'id' && !(JOB_FIELDS as readonly string[]).includes(k));
  if (unknown.length) return { why: `unknown field${unknown.length > 1 ? 's' : ''} ${unknown.map((k) => `"${k}"`).join(', ')}` };
  const out: Record<string, unknown> = {};
  for (const k of JOB_FIELDS) {
    if (!(k in o)) continue;
    const v = o[k];
    switch (k) {
      case 'remote': case 'active':
        if (typeof v !== 'boolean') return { why: `"${k}" must be true or false` };
        out[k] = v; break;
      case 'salaryMin': case 'salaryMax':
        if (v === null || v === '') { out[k] = null; break; }
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return { why: `"${k}" must be a number` };
        out[k] = v; break;
      case 'requirements': case 'skills':
        out[k] = strList(v); break;
      case 'category':
        if (!categories.includes(String(v))) return { why: `"category" must be one of ${categories.join(', ')}` };
        out[k] = v; break;
      case 'type': case 'experience':
        if (!(ALLOWED[k] as readonly string[]).includes(String(v))) return { why: `"${k}" must be one of ${ALLOWED[k].join(', ')}` };
        out[k] = v; break;
      case 'applyUrl': {
        const u = String(v ?? '').trim();
        if (u && !/^https?:\/\//i.test(u)) return { why: '"applyUrl" must start with http:// or https://' };
        out[k] = u; break;
      }
      default:
        if (typeof v !== 'string') return { why: `"${k}" must be text` };
        out[k] = v.trim();
    }
  }
  if ('title' in out && !out.title) return { why: '"title" can’t be empty' };
  if ('company' in out && !out.company) return { why: '"company" can’t be empty' };
  if (typeof out.salaryMin === 'number' && typeof out.salaryMax === 'number' && out.salaryMin > out.salaryMax) return { why: '"salaryMin" is more than "salaryMax"' };
  return { input: out as Partial<JobInput> };
}

/** Sort pasted JSON into new jobs and updates to `mine` (the jobs this person may edit). */
export function planJobImport(raw: string, mine: Job[], categories: readonly string[] = ALLOWED.category): JobPlan | { error: string } {
  let data: unknown;
  try { data = JSON.parse(raw); } catch (e) {
    return { error: `That isn’t valid JSON${e instanceof Error && /position \d+/.test(e.message) ? ` (${/position \d+/.exec(e.message)![0]})` : ''}. Paste an array of job objects.` };
  }
  const arr = Array.isArray(data) ? data : [data];
  if (!arr.length) return { error: 'The array is empty.' };
  if (arr.length > 200) return { error: 'At most 200 jobs at a time.' };
  const byId = new Map(mine.map((j) => [j.id, j]));
  const seen = new Set<string>();
  const plan: JobPlan = { creates: [], updates: [], invalid: [] };
  arr.forEach((item, index) => {
    if (!isObj(item)) { plan.invalid.push({ index, why: 'not an object' }); return; }
    const c = clean(item, categories);
    if ('why' in c) { plan.invalid.push({ index, why: c.why }); return; }
    if (item.id !== undefined && item.id !== null && item.id !== '') {
      const id = String(item.id);
      const job = byId.get(id);
      if (!job) { plan.invalid.push({ index, why: `"id" ${id} is not one of your jobs` }); return; }
      if (seen.has(id)) { plan.invalid.push({ index, why: `"id" ${id} appears twice` }); return; }
      seen.add(id);
      const changed = (Object.keys(c.input) as Field[]).filter((k) => JSON.stringify(c.input[k]) !== JSON.stringify((job as unknown as Record<string, unknown>)[k] ?? (k === 'salaryMin' || k === 'salaryMax' ? null : '')));
      if (!changed.length) { plan.invalid.push({ index, why: `no changes for “${job.title}”` }); return; }
      const input = Object.fromEntries(changed.map((k) => [k, c.input[k]])) as Partial<JobInput>;
      plan.updates.push({ index, id, input, changed, label: `${input.title ?? job.title} · ${input.company ?? job.company}` });
      return;
    }
    if (!c.input.title) { plan.invalid.push({ index, why: 'missing "title" (or add "id" to update a job)' }); return; }
    if (!c.input.company) { plan.invalid.push({ index, why: 'missing "company"' }); return; }
    plan.creates.push({ index, input: c.input, label: `${c.input.title} · ${c.input.company}` });
  });
  return plan;
}

/** Jobs as editable JSON: change what you need, keep "id", paste back to update. */
export function jobsToJson(jobs: Job[]): string {
  return JSON.stringify(jobs.map((j) => {
    const o: Record<string, unknown> = { id: j.id };
    for (const k of JOB_FIELDS) o[k] = (j as unknown as Record<string, unknown>)[k] ?? null;
    return o;
  }), null, 2);
}

/** A sample: two new jobs and, when there is one to change, an update to your newest job. */
export function sampleJobsJson(mine: Job[]): string {
  const items: Record<string, unknown>[] = [
    {
      title: 'Senior Angular Developer',
      company: 'Acme Software',
      category: 'tech',
      type: 'full-time',
      experience: 'senior',
      country: 'Bengaluru, IN',
      remote: false,
      salaryMin: 2500000,
      salaryMax: 4000000,
      salaryCurrency: '₹',
      description: 'Build and own customer-facing Angular apps with a small product team.',
      requirements: ['5+ years with Angular', 'Strong TypeScript and RxJS', 'Experience with component libraries'],
      skills: ['Angular', 'TypeScript', 'RxJS', 'Storybook'],
      active: true,
    },
    {
      title: 'UI/UX Designer',
      company: 'Acme Software',
      category: 'design',
      type: 'contract',
      experience: 'mid',
      country: 'Pune, IN',
      remote: true,
      skills: ['Figma', 'Design systems', 'Prototyping'],
      applyUrl: 'https://example.com/careers/ui-ux-designer',
    },
  ];
  const first = mine[0];
  if (first) items.push({ id: first.id, salaryMax: (first.salaryMax ?? 0) + 500000, active: true });
  else items.push({ id: 'PASTE-A-JOB-ID', active: false });
  return JSON.stringify(items, null, 2);
}
