// Talent Pool query builder: rules over job seekers' real profile data, matched ALL
// or ANY, evaluated on the server so every member is searched (not just one page).
// At today's size the members + profiles are filtered in memory; past ~50k members,
// move the skill / location / date rules into a Mongo query first.
//
// Rule = { field, op, value }:
//   skills        any | all | none      "React, Node"       (also matches headline)
//   experience    gte | lte             years, from the experience dates
//   readiness     gte                   0–100, the same score as the member's profile completion
//   location      contains | not_contains
//   headline      contains | not_contains
//   text          contains              name, email, headline, bio, skills
//   has_cv        is                    true | false
//   mentor        is                    true | false
//   joined        within_days           N
//   app_status    is                    an application status, on the caller's jobs

export const QUERY_FIELDS = {
  skills: ['any', 'all', 'none'],
  experience: ['gte', 'lte'],
  readiness: ['gte'],
  location: ['contains', 'not_contains'],
  headline: ['contains', 'not_contains'],
  text: ['contains'],
  has_cv: ['is'],
  mentor: ['is'],
  joined: ['within_days'],
  app_status: ['is'],
};
export const MAX_RULES = 12;

const lc = (s) => String(s ?? '').trim().toLowerCase();
const list = (v) => String(v ?? '').split(/[,;\n]/).map(lc).filter(Boolean);

/** Same 0–100 score as profileCompletion in shared/src/api.ts. */
export function readiness(p) {
  if (!p) return 0;
  let score = 0;
  if (lc(p.headline)) score += 15;
  if (lc(p.bio)) score += 15;
  if (lc(p.location)) score += 10;
  score += Math.min(20, new Set((p.skills ?? []).map(lc).filter(Boolean)).size * 7);
  if ((p.experience ?? []).some((e) => lc(e.title) || lc(e.company))) score += 20;
  if ((p.education ?? []).some((e) => lc(e.school) || lc(e.degree))) score += 10;
  if (p.cvKey) score += 10;
  return Math.min(100, score);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "Jan 2019" / "2019-03" / "03/2019" / "2019" / "Present" → months since year 0 (null if unreadable). */
export function monthIndex(s, nowDate = new Date()) {
  const t = lc(s);
  if (!t) return null;
  if (/present|current|now|till date|today/.test(t)) return nowDate.getFullYear() * 12 + nowDate.getMonth();
  const y = /(19|20)\d{2}/.exec(t);
  if (!y) return null;
  let m = 0;
  const mon = MONTHS.findIndex((x) => t.includes(x));
  if (mon >= 0) m = mon;
  else {
    const num = /(?:^|\D)(\d{1,2})[/-](?:19|20)\d{2}|(?:19|20)\d{2}[/-](\d{1,2})/.exec(t);
    const n = Number(num?.[1] ?? num?.[2]);
    if (n >= 1 && n <= 12) m = n - 1;
  }
  return Number(y[0]) * 12 + m;
}
/** Years of experience: the span covered by the jobs (overlaps counted once). */
export function experienceYears(p, nowDate = new Date()) {
  const spans = (p?.experience ?? []).map((e) => {
    const a = monthIndex(e.start, nowDate);
    const b = monthIndex(e.end || 'present', nowDate);
    return a != null && b != null && b >= a ? [a, b] : null;
  }).filter(Boolean).sort((x, y) => x[0] - y[0]);
  let months = 0;
  let cur = null;
  for (const [a, b] of spans) {
    if (!cur || a > cur[1]) { if (cur) months += cur[1] - cur[0]; cur = [a, b]; } else cur[1] = Math.max(cur[1], b);
  }
  if (cur) months += cur[1] - cur[0];
  return Math.round((months / 12) * 10) / 10;
}

export function cleanRules(input) {
  const rules = (Array.isArray(input) ? input : []).slice(0, MAX_RULES).map((r) => ({
    field: String(r?.field ?? ''), op: String(r?.op ?? ''), value: typeof r?.value === 'boolean' || typeof r?.value === 'number' ? r.value : String(r?.value ?? '').slice(0, 300),
  })).filter((r) => QUERY_FIELDS[r.field]?.includes(r.op));
  return rules;
}

/** Does one candidate { user, profile, apps } pass one rule? */
function test(rule, c, nowMs) {
  const p = c.profile ?? {};
  const v = rule.value;
  switch (rule.field) {
    case 'skills': {
      const want = list(v);
      if (!want.length) return true;
      const have = new Set((p.skills ?? []).map(lc));
      const head = lc(p.headline);
      const hit = (w) => have.has(w) || [...have].some((h) => h.includes(w)) || head.includes(w);
      if (rule.op === 'all') return want.every(hit);
      if (rule.op === 'none') return !want.some(hit);
      return want.some(hit);
    }
    case 'experience': {
      const n = Number(v);
      if (!Number.isFinite(n)) return true;
      const y = experienceYears(p, new Date(nowMs));
      return rule.op === 'lte' ? y <= n : y >= n;
    }
    case 'readiness': return readiness(p) >= Number(v || 0);
    case 'location':
    case 'headline': {
      const hay = lc(rule.field === 'location' ? p.location : p.headline);
      const words = list(v);
      const hit = !words.length || words.some((w) => hay.includes(w));
      return rule.op === 'not_contains' ? !(words.length && hit) : hit;
    }
    case 'text': {
      const needle = lc(v);
      if (!needle) return true;
      return [c.user.name, c.user.email, p.headline, p.bio, ...(p.skills ?? [])].some((x) => lc(x).includes(needle));
    }
    case 'has_cv': return Boolean(p.cvKey) === (v === true || v === 'true');
    case 'mentor': return Boolean(p.mentor) === (v === true || v === 'true');
    case 'joined': {
      const days = Number(v);
      if (!Number.isFinite(days) || days <= 0) return true;
      return nowMs - Date.parse(c.user.createdAt) <= days * 864e5;
    }
    case 'app_status': return (c.apps ?? []).some((a) => a.status === v);
    default: return true;
  }
}

/** Filter + sort candidates. sort: readiness | newest | experience */
export function runTalentQuery(candidates, { rules = [], match = 'all', sort = 'readiness' } = {}, nowMs = Date.now()) {
  const rs = cleanRules(rules);
  const pass = (c) => (!rs.length ? true : match === 'any' ? rs.some((r) => test(r, c, nowMs)) : rs.every((r) => test(r, c, nowMs)));
  const out = candidates.filter(pass).map((c) => ({ ...c, readiness: readiness(c.profile), years: experienceYears(c.profile, new Date(nowMs)) }));
  out.sort((a, b) => (sort === 'newest' ? String(b.user.createdAt).localeCompare(String(a.user.createdAt))
    : sort === 'experience' ? b.years - a.years : b.readiness - a.readiness));
  return out;
}
