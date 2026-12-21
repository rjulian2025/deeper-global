import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computePipelineHealthy,
  filterActionableFailures,
  getNextPublishSlotTimes,
  indexLatestPublishedByQuestion,
  PUBLISH_CRON_UTC_HOURS,
} from '../api/lib/social-status-report.mjs';

test('getNextPublishSlotTimes returns cron-aligned instants after reference time', () => {
  const after = new Date('2025-12-22T13:05:00.000Z');
  const slots = getNextPublishSlotTimes(3, after);
  assert.equal(slots.length, 3);
  assert.equal(slots[0].toISOString(), '2025-12-22T17:00:00.000Z');
  assert.equal(slots[1].toISOString(), '2025-12-22T21:00:00.000Z');
  assert.equal(slots[2].toISOString(), '2025-12-23T01:00:00.000Z');
  for (const slot of slots) {
    assert.ok(PUBLISH_CRON_UTC_HOURS.includes(slot.getUTCHours()));
  }
});

test('filterActionableFailures drops stale and superseded rows', () => {
  const failed = [
    {
      id: 'old',
      question_id: 'q1',
      created_at: '2025-08-01T00:00:00.000Z',
      body: 'stale',
    },
    {
      id: 'superseded',
      question_id: 'q2',
      created_at: '2025-12-01T00:00:00.000Z',
      body: 'later published',
    },
    {
      id: 'actionable',
      question_id: 'q3',
      created_at: '2025-12-15T00:00:00.000Z',
      body: 'needs review',
    },
  ];
  const latest = indexLatestPublishedByQuestion([
    { question_id: 'q2', published_at: '2025-12-10T12:00:00.000Z' },
  ]);
  const now = new Date('2025-12-21T12:00:00.000Z');
  const { actionable, ignored } = filterActionableFailures(failed, latest, now);
  assert.equal(actionable.length, 1);
  assert.equal(actionable[0].id, 'actionable');
  assert.equal(ignored.tooOld, 1);
  assert.equal(ignored.superseded, 1);
});

test('computePipelineHealthy requires fresh publish, empty actionable failures, and queue', () => {
  assert.equal(
    computePipelineHealthy({ hoursSinceLast: 6, actionableFailedCount: 0, queueCount: 10 }),
    true,
  );
  assert.equal(
    computePipelineHealthy({ hoursSinceLast: 31, actionableFailedCount: 0, queueCount: 10 }),
    false,
  );
  assert.equal(
    computePipelineHealthy({ hoursSinceLast: 6, actionableFailedCount: 1, queueCount: 10 }),
    false,
  );
  assert.equal(
    computePipelineHealthy({ hoursSinceLast: 6, actionableFailedCount: 0, queueCount: 0 }),
    false,
  );
});

test('vercel.json schedules social status email after morning publish cron', async () => {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = join(import.meta.dirname, '..');
  const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  const socialCrons = vercel.crons.filter((c) => c.path === '/api/reports/social-status-email');
  assert.equal(socialCrons.length, 2);
  for (const cron of socialCrons) {
    assert.match(cron.schedule, /^15 13 \* \* [15]$/);
  }
  const publishEightAm = vercel.crons.find(
    (c) => c.path === '/api/cron/publish-approved' && c.schedule === '0 13 * * *',
  );
  assert.ok(publishEightAm, 'expected 8 AM ET publish cron at 13:00 UTC');
});