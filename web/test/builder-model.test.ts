// Unit tests for My CVs ↔ master CV conversion (web/src/components/career/builder/model.ts).
// Run: npm test -w @vca/web
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCvData, toCvData } from '../src/components/career/builder/model.ts';

const base = { name: 'Asha Rao', title: 'Front-End Lead', email: '', phone: '', location: '', summary: 'Builds UIs.', experience: [], education: [] };

test('grouped skills survive the round trip: groups stay groups, skills are the real skills', () => {
  const cv = { ...base, skills: [], skillGroups: [
    { category: 'Frameworks', items: 'Angular, React' },
    { category: 'Cloud & DevOps', items: 'AWS; Docker' },
  ] };
  const back = toCvData(fromCvData(cv));
  assert.deepEqual(back.skillGroups, cv.skillGroups);
  assert.deepEqual(back.skills, ['Angular', 'React', 'AWS', 'Docker']);
  assert.ok(!back.skills.includes('Frameworks'), 'a category name is not a skill');
});

test('a flat skills list stays flat', () => {
  const back = toCvData(fromCvData({ ...base, skills: ['SQL', 'Excel'] }));
  assert.deepEqual(back.skills, ['SQL', 'Excel']);
  assert.equal(back.skillGroups, undefined);
});

// ---- the member's own layout is kept: template, skill groups, extra skills sections ----
import { addSkillToResume, applyCvContent, defaultDesign, mergeStores, newResume, newSection, emptyItem, MASTER_TAG, oneMainCv, skillTargets, suggestSkillTarget, toCvData as toCv, withMainCv } from '../src/components/career/builder/model.ts';
import { addSkillToCv, bestGroupIndex, originalCase } from '../src/components/career/skillPlace.ts';

const grouped = () => {
  const d = newResume('Main CV');
  d.design = { ...defaultDesign('banner'), primary: '#7c3aed' };
  d.tags = [MASTER_TAG];
  d.basics = { ...d.basics, name: 'Asha Rao' };
  d.sections = [
    newSection('skills', { title: 'Technical skills', items: [
      emptyItem({ title: 'Frontend', keywords: 'React, Angular' }),
      emptyItem({ title: 'Cloud & DevOps', keywords: 'AWS, Docker' }),
      emptyItem({ title: 'Tools', keywords: 'Git, Jira' }),
    ] }),
    newSection('skills', { title: 'Soft skills', items: [emptyItem({ title: 'Mentoring' })] }),
    newSection('projects', { title: 'Projects', items: [emptyItem({ title: 'Design system' })] }),
  ];
  return d;
};
const kw = (d: { sections: { title: string; items: { title: string; keywords?: string }[] }[] }, group: string) =>
  d.sections.flatMap((s) => s.items).find((i) => i.title === group)?.keywords ?? '';

test('a missing skill goes into the group where it fits, once, in the posting’s spelling', () => {
  const d = grouped();
  let r = addSkillToResume(d, originalCase('storybook', 'We use Storybook and Jest.'));
  r = addSkillToResume(r, 'kubernetes');
  r = addSkillToResume(r, 'react'); // already there (any case): unchanged
  assert.equal(kw(r, 'Frontend'), 'React, Angular, Storybook');
  assert.equal(kw(r, 'Cloud & DevOps'), 'AWS, Docker, kubernetes');
  assert.equal(r.sections.length, 3, 'no new section');
  assert.equal(r.sections[1]!.items.length, 1, 'the second skills section is left alone');
});

test('the member can pick another group; an unknown skill falls back to a catch-all group', () => {
  const d = grouped();
  const tools = skillTargets(d).find((x) => x.label === 'Tools')!;
  assert.equal(kw(addSkillToResume(d, 'Storybook', tools), 'Tools'), 'Git, Jira, Storybook');
  assert.equal(suggestSkillTarget(d, 'Quantum knitting')!.label, 'Tools');
  assert.equal(bestGroupIndex([{ name: 'Languages', items: ['Java'] }, { name: 'Other', items: [] }], 'Zzz'), 1);
});

test('re-applying CV content keeps the template, colour, groups and extra sections', () => {
  const d = grouped();
  const cv = { ...toCv(d), summary: 'New summary', skills: [...toCv(d).skills, 'Terraform'] };
  const next = applyCvContent(d, cv);
  assert.deepEqual(next.design, d.design, 'design untouched');
  assert.equal(next.sections.filter((s) => s.kind === 'skills').length, 2, 'both skills sections stay');
  assert.match(kw(next, 'Cloud & DevOps'), /Terraform/);
  assert.ok(next.sections.some((s) => s.kind === 'projects'), 'projects kept');
  const { store } = withMainCv({ docs: [d], apps: [] }, cv);
  assert.equal(store.docs.length, 1, 'no second main CV');
  assert.equal((store.docs[0] as typeof d).design.template, 'banner');
});

test('two main CVs (a device created one early) → the oldest keeps the tag', () => {
  const real = grouped();
  real.createdAt = '2026-01-01T00:00:00.000Z';
  const early = newResume('Main CV');
  early.tags = [MASTER_TAG];
  early.createdAt = '2026-06-01T00:00:00.000Z';
  const merged = mergeStores({ docs: [early], apps: [] }, { docs: [real], apps: [] });
  const mains = merged.docs.filter((x) => x.tags.includes(MASTER_TAG));
  assert.equal(mains.length, 1);
  assert.equal(mains[0]!.id, real.id);
  assert.equal(oneMainCv(merged), merged, 'already one: unchanged');
});

test('studio CV data: a skill joins the right group and the flat list', () => {
  const cv = { skills: ['React', 'AWS'], skillGroups: [{ category: 'Frontend', items: 'React' }, { category: 'Cloud', items: 'AWS' }] };
  const out = addSkillToCv(cv, 'Docker');
  assert.deepEqual(out.skillGroups, [{ category: 'Frontend', items: 'React' }, { category: 'Cloud', items: 'AWS, Docker' }]);
  assert.deepEqual(out.skills, ['React', 'AWS', 'Docker']);
});

import { tailoredCopy } from '../src/components/career/builder/model.ts';
test('a job copy and a new main CV keep the user’s own template, never a default one', () => {
  const d = { ...grouped(), tags: [] as string[] };
  const job = { id: 'j1', title: 'UI Lead', company: 'Acme' };
  const copy = tailoredCopy(d, toCv(d), job, 'React');
  assert.deepEqual(copy.design, d.design, 'tailored copy: same design');
  assert.notEqual(copy.design, d.design, 'a copy, not the same object');
  // No main CV yet: the new main CV takes the design of the CV edited last.
  const { store } = withMainCv({ docs: [d], apps: [] }, { ...toCv(d), summary: 'Changed' });
  const main = store.docs.find((x) => x.kind === 'resume' && x.tags.includes(MASTER_TAG)) as typeof d;
  assert.equal(main.design.template, d.design.template);
  assert.deepEqual(main.design, d.design);
});
