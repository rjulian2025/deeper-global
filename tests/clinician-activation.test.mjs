import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const activation = read('src/data/clinical-contributors/activation.ts');
const allowed = runInNewContext(activation.replace('export const','const') + '\nArray.from(ACTIVE_PEACHTREE_SLUGS)');
test('Dec 18 activation includes the eleven current prepared public participants', () => {
  assert.equal(allowed.length, 11);
  for (const withheld of ['alex-crenshaw-phd','erin-benator','jeannine-jannot','sarah-evers','amanda-gaines']) assert.ok(!allowed.includes(withheld));
  const source = read('src/lib/contributor-profiles.ts');
  assert.match(source, /ACTIVE_PEACHTREE_SLUGS.has\(contributor.slug\)/);
  assert.match(source, /contributor.profileStatus === 'complete'/);
  assert.match(source, /contributor.assignmentEligibility === 'public'/);
  assert.match(read('src/lib/indexing-policy.ts'), /PREPARED_NONINDEX_REVIEWER_SLUGS.has\(reviewerMatch\[1\]\) && !ACTIVE_PEACHTREE_SLUGS.has/);
});
test('independent profiles use verified practice URLs and participation labels', () => {
  const source = read('src/data/clinical-contributors/network-participants.ts');
  const participants = runInNewContext(stripTypeScriptTypes(source.replace(/^import type[^\n]*\n/m,'')).replace('export const networkParticipants','const networkParticipants')+'\nnetworkParticipants');
  assert.equal(participants.length,3);
  for (const p of participants) {
    assert.equal(p.trustRoleLabel,'Participating clinician');
    assert.ok(p.practiceUrl.startsWith('https://'));
    assert.match(p.disclaimer,/does not indicate/);
    assert.equal(p.reviewedContentGroups,undefined);
  }
  assert.match(read('src/pages/reviewers/[reviewerSlug].astro'), /filter\(\(\) => activation.source === 'legacy_reviewer'\)/);
  assert.match(read('src/pages/reviewers/index.astro'), /getPublicContributorRouteProfiles\(\)/);
});
