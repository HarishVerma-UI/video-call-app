// Bulk jobs JSON: new jobs vs updates (web/src/components/admin/jobBulk.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobsToJson, planJobImport, sampleJobsJson } from '../src/components/admin/jobBulk.ts';

const job = (id: string, extra = {}) => ({
  id, title: 'Angular Dev', company: 'Acme', category: 'tech', country: 'Pune, IN', type: 'full-time', experience: 'mid',
  salaryMin: 100, salaryMax: 200, salaryCurrency: '₹', remote: false, description: '', requirements: [], skills: ['Angular'],
  active: true, applyUrl: '', source: '', createdAt: null, ...extra,
}) as any;
const mine = [job('j1'), job('j2', { title: 'Designer' })];

test('items without id are new jobs, items with id update only the fields given', () => {
  const p = planJobImport(JSON.stringify([
    { title: 'QA Lead', company: 'Acme', skills: 'Selenium, Cypress' },
    { id: 'j1', salaryMax: 300, active: false, title: 'Angular Dev' },
  ]), mine);
  assert.ok(!('error' in p));
  assert.equal(p.creates.length, 1);
  assert.deepEqual(p.creates[0]!.input.skills, ['Selenium', 'Cypress']);
  assert.equal(p.updates.length, 1);
  assert.deepEqual(p.updates[0]!.changed, ['salaryMax', 'active'], 'an unchanged title is not sent');
  assert.deepEqual(p.updates[0]!.input, { salaryMax: 300, active: false });
});

test('bad items are skipped with a reason; someone else’s job cannot be updated', () => {
  const p = planJobImport(JSON.stringify([
    { id: 'other', active: false },
    { title: 'No company' },
    { title: 'X', company: 'Y', type: 'weekly' },
    { title: 'X', company: 'Y', salary: 5 },
    { title: 'X', company: 'Y', applyUrl: 'ftp://x' },
    { id: 'j2', title: 'Designer' },
    { id: 'j1', remote: true }, { id: 'j1', remote: true },
  ]), mine);
  assert.ok(!('error' in p));
  assert.equal(p.updates.length, 1);
  const why = p.invalid.map((x) => x.why).join(' | ');
  for (const w of ['not one of your jobs', 'missing "company"', '"type" must be one of', 'unknown field "salary"', 'https://', 'no changes', 'appears twice']) assert.match(why, new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('invalid JSON is reported, and the sample + export round-trip cleanly', () => {
  const bad = planJobImport('[{ "title": ', mine);
  assert.ok('error' in bad);
  const sample = planJobImport(sampleJobsJson(mine), mine);
  assert.ok(!('error' in sample));
  assert.equal(sample.creates.length, 2);
  assert.equal(sample.updates.length, 1, 'the sample updates your newest job');
  assert.equal(sample.invalid.length, 0);
  const back = planJobImport(jobsToJson(mine), mine);
  assert.ok(!('error' in back));
  assert.equal(back.updates.length, 0, 'an untouched export changes nothing');
});
