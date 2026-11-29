// Unit tests for the ATS engine (web/src/components/career/ats.ts): job-description
// keyword extraction and scoring in several languages, weighting and speed.
// Run: npm test -w @vca/web   (Node's built-in runner with type stripping, no deps)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atsScore, roleFromJobDescription } from '../src/components/career/ats.ts';

type Cv = Parameters<typeof atsScore>[0];
const cv = (patch: Partial<Cv>): Cv => ({ name: 'A', title: '', email: 'a@example.com', phone: '1', location: '', summary: '', skills: [], experience: [], education: [], ...patch });

const JD_FRONTEND = `Role: Senior Frontend / Angular Lead (Bengaluru / Hybrid)
We are looking for a hands-on Frontend Architect with 7+ years of experience building enterprise SaaS applications.
Must-Have Requirements:
- Deep expertise in Angular, TypeScript, RxJS, and scalable Micro Frontend / Module Federation architecture.
- Experience optimizing Core Web Vitals, Performance, and building shared UI component libraries.
- Strong understanding of REST APIs, Node.js, Docker, AWS CI/CD pipelines, and automated Unit Testing.
- Proven track record mentoring engineers and owning end-to-end System Design.
Nice to have: GraphQL, Storybook`;

const FRONTEND_CV = cv({
  title: 'Senior Front-End Developer & Angular Technical Lead',
  summary: 'Front-end lead with 10+ years building Angular apps, micro frontends and design systems for enterprise SaaS. Mentoring engineers and owning system design.',
  skills: ['Angular', 'TypeScript', 'RxJS', 'NgRx', 'Node.js', 'Docker', 'AWS', 'REST APIs', 'Micro Frontend', 'Module Federation', 'CI/CD', 'Unit Testing', 'Performance'],
  experience: [
    { title: 'Senior UI Lead', company: 'Eurofins', start: '2025', end: 'Present', description: '- Architected Micro Frontend apps with Module Federation across 4 squads\n- Improved Core Web Vitals and cut load time by 44%' },
    { title: 'UI Developer', company: 'DevOn', start: '2021', end: '2025', description: '- Built shared UI component libraries for 5 apps\n- Cut triage time by 40%' },
  ],
  education: [{ degree: 'B.Tech', school: 'X', year: '2014' }],
});

const SUPPORT_CV = cv({
  title: 'Customer Support Specialist',
  summary: 'Dedicated support specialist experienced in customer handling, issue resolution, active listening, CRM software, and multilingual communication.',
  skills: ['Customer Service', 'CRM', 'Active Listening'],
  experience: [{ title: 'Customer Support Executive', company: 'Concentrix', start: '2023', end: 'Present', description: '- Handled inbound customer queries and billing tickets' }],
});

test('extracts the required and nice-to-have skills from an English job description', () => {
  const role = roleFromJobDescription(JD_FRONTEND);
  for (const k of ['Angular', 'TypeScript', 'RxJS', 'Micro Frontend', 'Module Federation', 'REST APIs', 'Node.js', 'Docker', 'AWS', 'CI/CD', 'Unit Testing', 'System Design']) {
    assert.ok(role.keywords.includes(k), `missing ${k} in ${JSON.stringify(role.keywords)}`);
  }
  assert.deepEqual(role.preferred, ['GraphQL', 'Storybook']);
  // no locations, headers, filler or skills the job never asked for
  for (const bad of ['Bengaluru', 'Hybrid', 'Requirements', 'React', 'JavaScript']) assert.ok(!role.keywords.includes(bad), `unexpected ${bad}`);
  assert.ok(role.keywords.every((k) => !/^(deep|strong|scalable|automated|experience)\b/i.test(k)), JSON.stringify(role.keywords));
});

test('a matching CV scores high and a mismatched CV scores low against the same job', () => {
  const role = roleFromJobDescription(JD_FRONTEND, { label: 'Senior Frontend / Angular Lead' });
  const good = atsScore(FRONTEND_CV, { hasUploadedCV: true, role });
  const bad = atsScore(SUPPORT_CV, { hasUploadedCV: true, role });
  assert.ok(good.score >= 80, `frontend CV scored ${good.score}`);
  assert.ok(bad.score < 40, `support CV scored ${bad.score}`);
  assert.ok(bad.missing.includes('Angular'));
  assert.ok(good.matched.includes('Module Federation'));
});

test('Spanish: accented terms are extracted and matched', () => {
  const role = roleFromJobDescription('Desarrollador Frontend Senior. Requisitos: experiencia con Angular, TypeScript, RxJS, gestión de equipos, pruebas unitarias y diseño de sistemas. Deseable: inglés fluido.');
  assert.deepEqual(role.keywords, ['Angular', 'TypeScript', 'RxJS', 'gestión de equipos', 'pruebas unitarias', 'diseño de sistemas']);
  assert.deepEqual(role.preferred, ['inglés fluido']);
  const r = atsScore(cv({ skills: ['Angular', 'TypeScript', 'RxJS', 'Gestión de equipos', 'Pruebas unitarias', 'Diseño de sistemas'] }), { hasUploadedCV: true, role });
  assert.equal(r.matched.length, 6);
  assert.deepEqual(r.missing, ['inglés fluido']);
  assert.equal(r.parts[0].got, 35); // all required terms → full keyword marks
});

test('Hindi (Devanagari) terms are extracted and matched, not stripped', () => {
  const role = roleFromJobDescription('ग्राहक सेवा कार्यकारी।\nआवश्यकताएँ: ग्राहक संतुष्टि, शिकायत समाधान, CRM, हिंदी और अंग्रेज़ी में संवाद, टीम वर्क।');
  assert.deepEqual(role.keywords, ['ग्राहक संतुष्टि', 'शिकायत समाधान', 'CRM', 'हिंदी', 'अंग्रेज़ी में संवाद', 'टीम वर्क']);
  const r = atsScore(cv({ summary: 'ग्राहक संतुष्टि और शिकायत समाधान में निपुण।', skills: ['CRM', 'टीम वर्क', 'हिंदी'] }), { hasUploadedCV: true, role });
  assert.deepEqual(r.matched, ['ग्राहक संतुष्टि', 'शिकायत समाधान', 'CRM', 'हिंदी', 'टीम वर्क']);
  assert.deepEqual(r.missing, ['अंग्रेज़ी में संवाद']);
});

test('Russian (Cyrillic): product names starting with a digit and preferred items', () => {
  const role = roleFromJobDescription('Бухгалтер.\nТребования: 1С, бухгалтерский учет, налоговая отчетность, Excel.\nЖелательно: МСФО');
  assert.deepEqual(role.keywords, ['1С', 'бухгалтерский учет', 'налоговая отчетность', 'Excel']);
  assert.deepEqual(role.preferred, ['МСФО']);
});

test('a missing nice-to-have costs less than a missing requirement', () => {
  const role = { id: 'jd', label: 'Job', match: /$^/u, keywords: ['Angular', 'TypeScript', 'RxJS', 'Docker'], preferred: ['GraphQL', 'Storybook'] };
  const missingPreferred = atsScore(cv({ skills: ['Angular', 'TypeScript', 'RxJS', 'Docker'] }), { hasUploadedCV: true, role });
  const missingRequired = atsScore(cv({ skills: ['Angular', 'TypeScript', 'GraphQL', 'Storybook'] }), { hasUploadedCV: true, role });
  assert.ok(missingPreferred.parts[0].got > missingRequired.parts[0].got, `${missingPreferred.parts[0].got} vs ${missingRequired.parts[0].got}`);
});

test('whole words only: JavaScript does not count as Java', () => {
  const role = { id: 'jd', label: 'Job', match: /$^/u, keywords: ['Java'] };
  assert.deepEqual(atsScore(cv({ summary: 'JavaScript developer' }), { hasUploadedCV: true, role }).matched, []);
  assert.deepEqual(atsScore(cv({ summary: 'Java developer' }), { hasUploadedCV: true, role }).matched, ['Java']);
});

test('fast enough to re-score on every keystroke', () => {
  const role = roleFromJobDescription(JD_FRONTEND);
  const t = performance.now();
  for (let i = 0; i < 1000; i++) atsScore(FRONTEND_CV, { hasUploadedCV: true, role });
  const perScore = (performance.now() - t) / 1000;
  assert.ok(perScore < 1, `${perScore.toFixed(3)} ms per score`);
  const t2 = performance.now();
  for (let i = 0; i < 100; i++) roleFromJobDescription(JD_FRONTEND);
  assert.ok((performance.now() - t2) / 100 < 5, 'job description parsing too slow');
});
