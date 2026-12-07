// Where a missing skill belongs in the member's own CV: their skills section, and when
// they group skills ("Frontend: React, Angular" / "Tools: Git, Jira"), the group that
// fits it best. Used by the CV builder Checks, the Jobs Tailor popup and Job match, so
// a "+ skill" button never invents a new section or a fake "Additional skills" group.

/** Rough skill families. A skill matches the first family whose pattern hits. */
const FAMILIES: { id: string; group: RegExp; skill: RegExp }[] = [
  { id: 'frontend', group: /front|ui|web|client/i, skill: /^(react|angular|vue|svelte|next(\.?js)?|nuxt|html5?|css3?|s[ac]ss|tailwind|bootstrap|javascript|typescript|js|ts|jquery|redux|rxjs|ngrx|webpack|vite|storybook|material ?ui|figma|ux|ui)$/i },
  { id: 'backend', group: /back|server|api|services?/i, skill: /^(node(\.?js)?|express|nest(\.?js)?|java|spring( boot)?|kotlin|python|django|flask|fastapi|\.net|c#|asp\.net|go(lang)?|ruby|rails|php|laravel|rest|graphql|grpc|microservices)$/i },
  { id: 'data', group: /data|database|db|storage|analytics/i, skill: /^(sql|mysql|postgres(ql)?|mongo(db)?|redis|oracle|sql server|elasticsearch|dynamodb|cassandra|kafka|spark|hadoop|pandas|power ?bi|tableau|excel|etl|snowflake|bigquery)$/i },
  { id: 'cloud', group: /cloud|devops|infra|platform|ops/i, skill: /^(aws|azure|gcp|google cloud|docker|kubernetes|k8s|terraform|ansible|jenkins|ci\/?cd|github actions|gitlab ci|linux|nginx|serverless|lambda)$/i },
  { id: 'testing', group: /test|qa|quality/i, skill: /^(jest|jasmine|karma|mocha|cypress|playwright|selenium|junit|pytest|testing library|unit testing|tdd|e2e)$/i },
  { id: 'ai', group: /ai|ml|machine|data science|intelligence/i, skill: /^(machine learning|ml|ai|deep learning|nlp|llm|pytorch|tensorflow|scikit-learn|genai|computer vision|langchain)$/i },
  { id: 'mobile', group: /mobile|app/i, skill: /^(android|ios|swift|flutter|react native|kotlin multiplatform|xamarin)$/i },
  { id: 'tools', group: /tool|other|misc|additional|platforms?/i, skill: /^(git|github|gitlab|bitbucket|jira|confluence|postman|npm|yarn|vs ?code|agile|scrum|kanban)$/i },
  { id: 'soft', group: /soft|people|leader|personal/i, skill: /^(communication|leadership|mentoring|teamwork|stakeholder management|problem solving|ownership)$/i },
];

export const skillFamily = (skill: string): string | null => FAMILIES.find((f) => f.skill.test(skill.trim()))?.id ?? null;

export interface SkillGroup { name: string; items: string[] }

/**
 * Index of the group a new skill fits best: a group named for its family, or one that
 * already holds skills of that family. No signal → a catch-all group ("Other",
 * "Tools", "Additional"), else the first group.
 */
export function bestGroupIndex(groups: SkillGroup[], skill: string): number {
  if (groups.length <= 1) return 0;
  const fam = skillFamily(skill);
  const def = fam ? FAMILIES.find((f) => f.id === fam) : null;
  let best = -1;
  let bestScore = 0;
  groups.forEach((g, i) => {
    let score = 0;
    if (def && def.group.test(g.name)) score += 3;
    if (fam) score += 2 * g.items.filter((x) => skillFamily(x) === fam).length;
    if (score > bestScore) { bestScore = score; best = i; }
  });
  if (best >= 0) return best;
  const catchAll = groups.findIndex((g) => /other|additional|misc|tools/i.test(g.name));
  return catchAll >= 0 ? catchAll : 0;
}

/** The same keyword as it is written in a job posting ("storybook" → "Storybook"). */
export function originalCase(keyword: string, text: string): string {
  if (!text) return keyword;
  const esc = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(^|[^\\w])(${esc})(?=$|[^\\w])`, 'i').exec(text);
  return m?.[2] ?? keyword;
}

export const hasSkill = (list: string[], skill: string) => list.some((x) => x.trim().toLowerCase() === skill.trim().toLowerCase());

export const splitSkills = (s: string) => s.split(/[,;•\n]/).map((x) => x.trim()).filter(Boolean);
const joinSkills = (cur: string, add: string) => (cur.trim() ? `${cur.trim().replace(/[,;]\s*$/, '')}, ${add}` : add);

/** Studio CvData shape: add to the flat list, and to the right group when there are groups. */
export function addSkillToCv<T extends { skills: string[]; skillGroups?: { category: string; items: string }[] }>(cv: T, skill: string, groupIndex?: number): T {
  const s = skill.trim();
  if (!s) return cv;
  const groups = cv.skillGroups ?? [];
  const inGroups = groups.some((g) => hasSkill(splitSkills(g.items), s));
  const skills = hasSkill(cv.skills, s) ? cv.skills : [...cv.skills, s];
  if (!groups.length || inGroups) return { ...cv, skills };
  const i = groupIndex ?? bestGroupIndex(groups.map((g) => ({ name: g.category, items: splitSkills(g.items) })), s);
  return { ...cv, skills, skillGroups: groups.map((g, j) => (j === i ? { ...g, items: joinSkills(g.items, s) } : g)) };
}

/** Flat skills that aren't in any group yet go into their best group (keeps the user's grouping). */
export function mergeSkillsIntoGroups<T extends { skills: string[]; skillGroups?: { category: string; items: string }[] }>(cv: T): T {
  if (!cv.skillGroups?.length) return cv;
  let next = cv;
  for (const s of cv.skills) next = addSkillToCv(next, s);
  return next;
}

export { joinSkills };
