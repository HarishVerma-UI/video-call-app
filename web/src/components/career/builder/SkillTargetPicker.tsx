// "Add skills to: [Best fit ▾]" for the + keyword buttons: the member's own skills
// groups (Frontend, Tools…) or flat Skills section. Hidden when there's only one place.
import { skillTargets, type ResumeBody, type SkillTarget } from './model';

export const AUTO = 'auto';
export function SkillTargetPicker({ body, value, onChange, className }: { body: ResumeBody; value: string; onChange: (key: string) => void; className?: string }) {
  const targets = skillTargets(body);
  if (targets.length < 2) return null;
  return (
    <label className={className ?? 'rb-skilltarget'}>
      <span>Add skills to</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} data-testid="skill-target">
        <option value={AUTO}>Best fit (automatic)</option>
        {targets.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
    </label>
  );
}
/** The chosen target, or null for "best fit". */
export const targetFor = (body: ResumeBody, key: string): SkillTarget | null => (key === AUTO ? null : skillTargets(body).find((t) => t.key === key) ?? null);
