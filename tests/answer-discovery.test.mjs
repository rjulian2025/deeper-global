import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// Load the actual scoring code in isolation from Supabase and Astro's bundler.
const content = readFileSync(new URL('../src/lib/content.ts', import.meta.url), 'utf8');
const code = stripTypeScriptTypes(content.replace(/^import .*$/gm, ''));
const fixtures = `
  const isAdhdHubSlug = s => s.startsWith('adhd-');
  const isAiMentalHealthHubSlug = s => s.startsWith('ai-');
  const isAnxietyHubSlug = s => s.startsWith('anxiety-');
  const isModalityAnswerSlug = () => false;
  const RETIRED_DUPLICATE_REVIEW_STATUS = 'retired';
  const siteUrl = path => path;
`;
const { getRelatedQuestions, buildRelatedContentContext, libraryPageLinks } =
  await import('data:text/javascript;base64,' + Buffer.from(fixtures + code).toString('base64'));

test('each shared hub carries one bonus, below an explicit follow-up', () => {
  for (const prefix of ['adhd', 'anxiety', 'ai']) {
    const source = { slug: prefix + '-question', question: 'Source', category: 'A', related_questions: ['follow-up'] };
    const hub = { slug: prefix + '-candidate', question: 'Other', category: 'B' };
    const follow = { slug: 'follow-up', question: 'Follow up', category: 'C' };
    assert.deepEqual(getRelatedQuestions(source, [source, hub, follow]), [follow, hub]);
  }
});

test('ties are stable across build order and distribute links among equal candidates', () => {
  const all = Array.from({ length: 100 }, (_, i) => ({ slug: 'answer-' + i, category: 'A', question: 'Question ' + i }));
  const reversed = [...all].reverse();
  const forwardContext = buildRelatedContentContext(all);
  const reverseContext = buildRelatedContentContext(reversed);
  const targets = new Set();
  for (const source of all) {
    const picks = getRelatedQuestions(source, all, 4, forwardContext);
    assert.equal(new Set(picks).size, 4);
    assert.ok(!picks.includes(source));
    assert.deepEqual(picks, getRelatedQuestions(source, reversed, 4, reverseContext));
    for (const target of picks) targets.add(target.slug);
  }
  assert.ok(targets.size >= 90);
});

test('library links are bounded, sequential and canonical', () => {
  for (const total of [1, 2, 8, 24, 105]) {
    for (let n = 1; n <= total; n++) {
      const links = libraryPageLinks(n, total);
      assert.ok(links.length <= 12);
      assert.equal(links[0].href, '/answers/');
      assert.equal(links.at(-1).number, total);
      assert.equal(links.find(x => x.rel === 'prev')?.number, n > 1 ? n - 1 : undefined);
      assert.equal(links.find(x => x.rel === 'next')?.number, n < total ? n + 1 : undefined);
    }
  }
  const reachable = libraryPageLinks(1, 24).flatMap(x => libraryPageLinks(x.number, 24));
  assert.equal(new Set(reachable.map(x => x.number)).size, 24);
});
