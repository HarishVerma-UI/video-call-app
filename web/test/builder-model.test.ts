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
