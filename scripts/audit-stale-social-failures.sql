-- Inspect stale failed @deeperglobal social_posts rows (read-only).
-- Table/columns match src/lib/database.types.ts (social_posts).
-- Safe to run in Supabase SQL Editor. Does not modify data.

-- 1) Summary: failed rows by week (Sep 2025 X API credit outage backlog)
SELECT
  date_trunc('week', created_at AT TIME ZONE 'America/New_York') AS week_et,
  count(*) AS failed_count
FROM social_posts
WHERE status = 'failed'
  AND x_post_id IS NULL
GROUP BY 1
ORDER BY 1;

-- 2) Detail: Sep 17–22 failed rows still in DB
SELECT
  id,
  question_id,
  format,
  left(body, 80) AS body_preview,
  status,
  created_at,
  scheduled_for,
  published_at
FROM social_posts
WHERE status = 'failed'
  AND x_post_id IS NULL
  AND created_at >= '2025-09-17'::timestamptz
  AND created_at < '2025-09-23'::timestamptz
ORDER BY created_at;

-- 3) Same questions with a later successful publish (superseded; safe to archive/delete)
SELECT
  f.id AS failed_id,
  f.question_id,
  f.created_at AS failed_at,
  p.id AS published_id,
  p.published_at
FROM social_posts f
JOIN social_posts p
  ON p.question_id = f.question_id
  AND p.status = 'published'
  AND p.published_at > f.created_at
WHERE f.status = 'failed'
  AND f.x_post_id IS NULL
  AND f.created_at >= '2025-09-17'::timestamptz
  AND f.created_at < '2025-09-23'::timestamptz
ORDER BY f.created_at;

-- ---------------------------------------------------------------------------
-- OPTIONAL CLEANUP (review SELECT results first)
-- Deletes only the Sep 17–22 failed rows above. Does NOT set status = approved,
-- so requeue-failed will not pick them up.
-- ---------------------------------------------------------------------------
-- BEGIN;
-- DELETE FROM social_posts
-- WHERE status = 'failed'
--   AND x_post_id IS NULL
--   AND created_at >= '2025-09-17'::timestamptz
--   AND created_at < '2025-09-23'::timestamptz;
-- -- ROLLBACK;  -- use while verifying row count
-- COMMIT;