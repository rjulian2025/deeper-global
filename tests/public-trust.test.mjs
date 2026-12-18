import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = path => readFileSync(new URL('../src/pages/' + path + '.astro', import.meta.url), 'utf8');
const protocol = page('protocol');
const peachtree = page('organizations/peachtree-psychology');

test('trust protocol explains credits, source limits and AI assistance in public language', () => {
  assert.match(protocol, /Clinical contributor/);
  assert.match(protocol, /Clinically reviewed by/);
  assert.match(protocol, /Editorial review/);
  assert.match(protocol, /may use AI/);
  assert.match(protocol, /does not mean the clinician\s+read or approved/);
  assert.match(protocol, /href="\/editorial-policy\/"/);
  assert.match(protocol, /href="\/privacy\/"/);
  assert.doesNotMatch(protocol, /Supabase|v1 architecture|risk class|future path/i);
});

test('practice page keeps the approved profile filter and avoids proposed counts', () => {
  assert.match(peachtree, /noindex=\{true\}/);
  assert.match(peachtree, /getPublishableClinicalContributors\(\)/);
  assert.match(peachtree, /org.relationshipLanguage/);
  assert.match(peachtree, /href="\/protocol\/"/);
  assert.match(peachtree, /does not establish that the clinician read/);
  assert.doesNotMatch(peachtree, /proposed|provisional|report.only|pre-apply|production apply|profiles prepared/i);
});
