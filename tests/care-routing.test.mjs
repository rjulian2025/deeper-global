import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/pages/answers/[slug].astro', import.meta.url), 'utf8');
const allowed = source.match(/const couples = .*;\nconst attention = .*;/)[0];
const condition = source.match(/\{([^{}\n]+) && \(\s*<aside class="practice-route"/)[1];
const route = (slug, crisisSensitive=false) => runInNewContext(
  allowed + '\n' + condition, { question: { slug }, crisisSensitive }
);

test('hold back couples promotion where abuse guidance needs clinical review', () => {
  assert.equal(route('how-can-couples-rebuild-trust-after-lying'), false);
  assert.equal(route('unlisted'), false);
});
test('keep the five other routes and always respect the crisis flag', () => {
  for (const slug of [
    'tell-my-partner-i-feel-disconnected', 'when-is-imago-relationship-therapy-a-good-fit-for-couples',
    'how-do-i-manage-adhd-burnout','how-do-i-cope-with-adhd-time-blindness','how-do-i-stay-focused-at-work-with-adhd'
  ]) {
    assert.equal(route(slug), true, slug);
    assert.equal(route(slug, true), false, slug);
  }
});
