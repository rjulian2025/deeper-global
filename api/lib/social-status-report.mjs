/**
 * Pure helpers for the @deeperglobal social pipeline status email.
 */

/** Vercel publish-approved cron hours (UTC). Matches vercel.json. */
export const PUBLISH_CRON_UTC_HOURS = [1, 13, 17, 21];

/** Ignore failed rows older than this when deciding pipeline health. */
export const FAILED_ACTIONABLE_MAX_AGE_DAYS = 30;

/** Flag stale if no post published in this many hours when queue is non-empty. */
export const FRESHNESS_WARN_HOURS = 30;

/**
 * Next `count` publish slot instants strictly after `after` (UTC cron times).
 */
export function getNextPublishSlotTimes(count, after = new Date()) {
  const slots = [];
  const afterMs = after.getTime();
  const dayStart = new Date(
    Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), after.getUTCDate()),
  );

  for (let dayOffset = 0; slots.length < count && dayOffset < 400; dayOffset += 1) {
    for (const hour of PUBLISH_CRON_UTC_HOURS) {
      const slot = new Date(dayStart.getTime() + dayOffset * 86_400_000);
      slot.setUTCHours(hour, 0, 0, 0);
      if (slot.getTime() > afterMs) {
        slots.push(slot);
        if (slots.length >= count) break;
      }
    }
  }
  return slots;
}

/**
 * Build a map question_id -> latest published_at (ISO string) from published rows.
 */
export function indexLatestPublishedByQuestion(publishedRows) {
  const map = new Map();
  for (const row of publishedRows ?? []) {
    const qid = row?.question_id;
    const at = row?.published_at;
    if (!qid || !at) continue;
    const prev = map.get(qid);
    if (!prev || new Date(at) > new Date(prev)) map.set(qid, at);
  }
  return map;
}

/**
 * Failed posts that still need human action: recent enough and not superseded by a
 * later publish for the same question.
 */
export function filterActionableFailures(
  failedRows,
  latestPublishedByQuestion,
  now = new Date(),
) {
  const maxAgeMs = FAILED_ACTIONABLE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const actionable = [];
  const ignored = { tooOld: 0, superseded: 0 };

  for (const row of failedRows ?? []) {
    const createdAt = row?.created_at ? new Date(row.created_at) : null;
    if (!createdAt || Number.isNaN(createdAt.getTime())) continue;

    if (now.getTime() - createdAt.getTime() > maxAgeMs) {
      ignored.tooOld += 1;
      continue;
    }

    const latestPub = latestPublishedByQuestion.get(row.question_id);
    if (latestPub && new Date(latestPub) > createdAt) {
      ignored.superseded += 1;
      continue;
    }

    actionable.push(row);
  }

  return { actionable, ignored };
}

export function computePipelineHealthy({
  hoursSinceLast,
  actionableFailedCount,
  queueCount,
}) {
  return (
    hoursSinceLast < FRESHNESS_WARN_HOURS &&
    actionableFailedCount === 0 &&
    queueCount > 0
  );
}