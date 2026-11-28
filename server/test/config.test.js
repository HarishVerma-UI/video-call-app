// Production config guards: checkConfig() must refuse unsafe launch settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkConfig } from '../src/config.js';

const prod = {
  isProd: true,
  mongoUri: 'mongodb://localhost:27017',
  jwtSecret: 'x'.repeat(40),
  adminPassword: 'a-strong-admin-pass',
  turnUrls: [],
  turnSecret: '',
};

test('checkConfig: a complete prod config has no problems', () => {
  assert.deepEqual(checkConfig(prod), []);
});

test('checkConfig: refuses the default admin password in production', () => {
  const problems = checkConfig({ ...prod, adminPassword: 'admin' });
  assert.ok(problems.some((p) => /ADMIN_PASSWORD/.test(p) && /default/.test(p)), problems.join(' | '));
});

test('checkConfig: refuses a short admin password in production', () => {
  const problems = checkConfig({ ...prod, adminPassword: 'short99' });
  assert.ok(problems.some((p) => /ADMIN_PASSWORD/.test(p) && /10 characters/.test(p)), problems.join(' | '));
});

test('checkConfig: admin password is not checked outside production', () => {
  const problems = checkConfig({ ...prod, isProd: false, adminPassword: 'admin' });
  assert.ok(!problems.some((p) => /ADMIN_PASSWORD/.test(p)), problems.join(' | '));
});

test('checkConfig: still flags a missing/weak JWT secret and missing Mongo', () => {
  const problems = checkConfig({ ...prod, mongoUri: '', jwtSecret: 'short' });
  assert.ok(problems.some((p) => /MONGODB_URI/.test(p)));
  assert.ok(problems.some((p) => /JWT_SECRET/.test(p)));
});
