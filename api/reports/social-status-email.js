/**
 * @deeperglobal X pipeline status report — Monday & Friday email.
 *
 * Checks pipeline health, posts published since the last report, upcoming
 * schedule, queue depth, and any failures. Sends to REPORT_EMAIL_TO via Resend.
 *
 * Authorization: same CRON_SECRET used by other cron endpoints.
 * Vercel calls this with Bearer <CRON_SECRET> automatically.
 *
 * Query params:
 *   dryRun=1  — returns JSON report, no email sent
 */

import {
  computePipelineHealthy,
  FAILED_ACTIONABLE_MAX_AGE_DAYS,
  filterActionableFailures,
  FRESHNESS_WARN_HOURS,
  getNextPublishSlotTimes,
  indexLatestPublishedByQuestion,
} from '../lib/social-status-report.mjs';

const DEFAULT_REPORT_TO = 'rjulian@qvbrands.com';
const SITE_URL = 'https://deeper.global';
const X_HANDLE = '@deeperglobal';
const X_PROFILE_URL = 'https://twitter.com/deeperglobal';

/** Window shown in the "recently published" section (days). */
const PUBLISHED_WINDOW_DAYS = 7;

/** Posts shown in the upcoming queue preview. */
const QUEUE_PREVIEW_COUNT = 14;

// ── Auth ─────────────────────────────────────────────────────────────────────

function isAuthorized(req) {
  const secret = (process.env.CRON_SECRET ?? process.env.REPORT_CRON_SECRET ?? '').trim();
  if (!secret) return false;
  const auth = req.headers.authorization ?? req.headers.Authorization;
  const header = req.headers['x-cron-secret'] ?? req.headers['x-report-secret'];
  const query = req.query?.secret;
  return auth === `Bearer ${secret}` || header === secret || query === secret;
}

// ── Supabase helpers ──────────────────────────────────────────────────────────

function supabaseConfig() {
  const url =
    process.env.SUPABASE_URL ??
    process.env.PUBLIC_SUPABASE_URL ??
    process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    process.env.PUBLIC_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return { url, key };
}

async function supabaseQuery(path, params = {}) {
  const { url, key } = supabaseConfig();
  if (!url || !key) throw new Error('Missing Supabase credentials.');
  const search = new URLSearchParams(params).toString();
  const response = await fetch(`${url}/rest/v1/${path}${search ? `?${search}` : ''}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: 'return=representation' },
  });
  if (!response.ok) throw new Error(`Supabase ${path} failed: ${await response.text()}`);
  return response.json();
}

// ── Data fetch ────────────────────────────────────────────────────────────────

async function fetchPipelineData() {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - PUBLISHED_WINDOW_DAYS);
  const sinceIso = since.toISOString();

  const now = new Date().toISOString();

  const [recentlyPublished, allFailed, upcomingQueue, totalApproved] = await Promise.all([
    // Posts published in the last 7 days
    supabaseQuery('social_posts', {
      select: 'id,format,body,x_post_id,published_at,question_id',
      status: 'eq.published',
      published_at: `gte.${sinceIso}`,
      order: 'published_at.desc',
      limit: 50,
    }),
    // All failed posts (filtered to actionable in application code)
    supabaseQuery('social_posts', {
      select: 'id,format,body,status,created_at,question_id',
      status: 'eq.failed',
      order: 'created_at.desc',
      limit: 100,
    }),
    // Next N approved posts in queue
    supabaseQuery('social_posts', {
      select: 'id,format,body,scheduled_for,question_id',
      status: 'eq.approved',
      'x_post_id': 'is.null',
      order: 'scheduled_for.asc.nullsfirst',
      limit: QUEUE_PREVIEW_COUNT,
    }),
    // Total approved count
    supabaseQuery('social_posts', {
      select: 'id',
      status: 'eq.approved',
      'x_post_id': 'is.null',
      limit: 500,
    }),
  ]);

  const failedQuestionIds = [
    ...new Set(
      (Array.isArray(allFailed) ? allFailed : [])
        .map((row) => row.question_id)
        .filter(Boolean),
    ),
  ];

  let publishedForFailedQuestions = [];
  if (failedQuestionIds.length > 0) {
    publishedForFailedQuestions = await supabaseQuery('social_posts', {
      select: 'question_id,published_at',
      status: 'eq.published',
      question_id: `in.(${failedQuestionIds.join(',')})`,
      order: 'published_at.desc',
      limit: 500,
    });
  }

  const latestPublishedByQuestion = indexLatestPublishedByQuestion(publishedForFailedQuestions);
  const { actionable: actionableFailed, ignored: ignoredFailed } = filterActionableFailures(
    allFailed,
    latestPublishedByQuestion,
  );
  const totalFailedCount = Array.isArray(allFailed) ? allFailed.length : 0;
  const ignoredFailedCount = ignoredFailed.tooOld + ignoredFailed.superseded;

  // Pipeline freshness check
  const lastPublished = recentlyPublished[0] ?? null;
  const lastPublishedAt = lastPublished?.published_at ? new Date(lastPublished.published_at) : null;
  const hoursSinceLast = lastPublishedAt
    ? (Date.now() - lastPublishedAt.getTime()) / (1000 * 60 * 60)
    : Infinity;

  const queueCount = Array.isArray(totalApproved) ? totalApproved.length : 0;

  const queueRunsUntilIso =
    queueCount > 0
      ? getNextPublishSlotTimes(queueCount, new Date()).at(-1)?.toISOString() ?? null
      : null;

  const pipelineHealthy = computePipelineHealthy({
    hoursSinceLast,
    actionableFailedCount: actionableFailed.length,
    queueCount,
  });

  const upcomingPublishSlots = getNextPublishSlotTimes(
    Math.min(QUEUE_PREVIEW_COUNT, Math.max(queueCount, 0)),
    new Date(),
  );

  return {
    generatedAt: new Date().toISOString(),
    pipelineHealthy,
    hoursSinceLast: Math.round(hoursSinceLast),
    lastPublishedAt: lastPublishedAt?.toISOString() ?? null,
    recentlyPublished: Array.isArray(recentlyPublished) ? recentlyPublished : [],
    actionableFailed,
    totalFailedCount,
    ignoredFailedCount,
    upcomingQueue: Array.isArray(upcomingQueue) ? upcomingQueue : [],
    upcomingPublishSlots: upcomingPublishSlots.map((d) => d.toISOString()),
    queueCount,
    queueRunsUntil: queueRunsUntilIso,
  };
}

// ── Formatting helpers ────────────────────────────────────────────────────────

function esc(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtDate(iso) {
  if (!iso) return 'unknown';
  return new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function fmtShortDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function tweetLink(xPostId) {
  if (!xPostId) return null;
  return `https://twitter.com/${X_HANDLE.replace('@', '')}/status/${xPostId}`;
}

function truncate(text, max = 120) {
  const t = String(text ?? '').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

function formatPostFormat(format) {
  const labels = {
    question_only: 'Question',
    question_insight: 'Insight',
    reflection: 'Reflection',
  };
  return labels[format] ?? format;
}

// ── HTML email ────────────────────────────────────────────────────────────────

function buildEmailHtml(data) {
  const statusColor = data.pipelineHealthy ? '#16a34a' : '#dc2626';
  const statusLabel = data.pipelineHealthy ? '✅ Healthy' : '⚠️ Needs attention';
  const statusBg = data.pipelineHealthy ? '#f0fdf4' : '#fef2f2';
  const borderColor = data.pipelineHealthy ? '#86efac' : '#fca5a5';

  const todayLabel = new Date().toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  // Recently published section
  const publishedRows = data.recentlyPublished.length === 0
    ? '<tr><td colspan="3" style="padding:10px 0;color:#6b7280;font-style:italic;">No posts published in the last 7 days.</td></tr>'
    : data.recentlyPublished.map((p) => {
        const link = tweetLink(p.x_post_id);
        const bodyText = esc(truncate(p.body, 100));
        return `<tr style="border-bottom:1px solid #f3f4f6;">
          <td style="padding:8px 12px 8px 0;color:#6b7280;white-space:nowrap;font-size:13px;">${esc(fmtShortDate(p.published_at))}</td>
          <td style="padding:8px 12px;font-size:13px;"><span style="background:#e0f2fe;color:#0369a1;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600;">${esc(formatPostFormat(p.format))}</span></td>
          <td style="padding:8px 0;font-size:13px;">${bodyText}${link ? ` <a href="${esc(link)}" style="color:#1d9bf0;font-size:11px;text-decoration:none;">[tweet]</a>` : ''}</td>
        </tr>`;
      }).join('');

  // Upcoming queue section (scheduled_for is queue ordering only, not publish clock time)
  const queueRows = data.upcomingQueue.length === 0
    ? '<tr><td colspan="4" style="padding:10px 0;color:#dc2626;font-style:italic;">No posts in queue — refill needed.</td></tr>'
    : data.upcomingQueue.map((p, index) => {
        const slotIso = data.upcomingPublishSlots?.[index] ?? null;
        const slotLabel = slotIso ? fmtShortDate(slotIso) : '—';
        return `<tr style="border-bottom:1px solid #f3f4f6;">
        <td style="padding:8px 12px 8px 0;color:#374151;white-space:nowrap;font-size:13px;font-weight:600;">#${index + 1}</td>
        <td style="padding:8px 12px;color:#6b7280;white-space:nowrap;font-size:13px;" title="Estimated from 4×/day publish cron (8a / 12p / 4p / 8p ET)">${esc(slotLabel)}</td>
        <td style="padding:8px 12px;font-size:13px;"><span style="background:#f3f4f6;color:#374151;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600;">${esc(formatPostFormat(p.format))}</span></td>
        <td style="padding:8px 0;font-size:13px;color:#374151;">${esc(truncate(p.body, 100))}</td>
      </tr>`;
      }).join('');

  const ignoredFailuresNote =
    data.ignoredFailedCount > 0
      ? `<p style="font-size:12px;color:#6b7280;margin:8px 0 0;">${data.ignoredFailedCount} older or superseded failed row${data.ignoredFailedCount === 1 ? '' : 's'} omitted (${data.totalFailedCount} total in database).</p>`
      : '';

  // Failures section
  const failureSection = data.actionableFailed.length === 0 ? '' : `
    <h2 style="font-size:16px;font-weight:600;color:#dc2626;margin:28px 0 10px;">⚠️ Failed posts needing review (${data.actionableFailed.length})</h2>
    <p style="font-size:13px;color:#6b7280;margin:0 0 12px;">Recent failures (last ${FAILED_ACTIONABLE_MAX_AGE_DAYS} days) with no successful publish for the same question since. Review or archive in Supabase.</p>
    <table style="width:100%;border-collapse:collapse;">
      ${data.actionableFailed.map((p) => `<tr style="border-bottom:1px solid #fee2e2;">
        <td style="padding:8px 12px 8px 0;color:#6b7280;white-space:nowrap;font-size:13px;">${esc(fmtShortDate(p.created_at))}</td>
        <td style="padding:8px 0;font-size:13px;color:#374151;">${esc(truncate(p.body, 120))}</td>
      </tr>`).join('')}
    </table>`;

  // Queue runway
  const queueRunsUntilFmt = data.queueRunsUntil
    ? new Date(data.queueRunsUntil).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' })
    : 'unknown';

  const queueWarning = data.queueCount < 7
    ? `<p style="background:#fef9c3;border:1px solid #fde047;border-radius:6px;padding:10px 14px;font-size:13px;margin:12px 0 0;"><strong>⚠️ Low queue:</strong> Only ${data.queueCount} post${data.queueCount === 1 ? '' : 's'} remaining. Run <code>generate-30day-batch.mjs --apply</code> and <code>approve-social-batch.mjs --apply</code> to refill.</p>`
    : '';

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>@deeperglobal Social Status</title></head>
<body style="font-family:Arial,sans-serif;color:#111827;line-height:1.5;max-width:680px;margin:0 auto;padding:24px 16px;">

  <p style="color:#6b7280;font-size:13px;margin:0 0 16px;">${esc(todayLabel)}</p>

  <h1 style="font-size:22px;font-weight:700;margin:0 0 4px;">
    <a href="${esc(X_PROFILE_URL)}" style="color:#111827;text-decoration:none;">${esc(X_HANDLE)}</a> — Social pipeline status
  </h1>
  <p style="font-size:14px;color:#6b7280;margin:0 0 20px;">Deeper Global · <a href="${esc(SITE_URL)}" style="color:#6b7280;">${esc(SITE_URL)}</a></p>

  <!-- Status banner -->
  <div style="background:${statusBg};border:1px solid ${borderColor};border-radius:8px;padding:14px 18px;margin-bottom:24px;">
    <span style="font-size:15px;font-weight:700;color:${statusColor};">${statusLabel}</span>
    <ul style="margin:8px 0 0;padding-left:18px;font-size:13px;color:#374151;">
      <li>Last published: ${data.lastPublishedAt ? `<strong>${esc(fmtDate(data.lastPublishedAt))}</strong> (${data.hoursSinceLast}h ago)` : '<strong style="color:#dc2626;">No recent posts found</strong>'}</li>
      <li>Approved posts in queue: <strong>${data.queueCount}</strong></li>
      <li>Queue runs until: <strong>${esc(queueRunsUntilFmt)}</strong></li>
      <li>Failed posts needing review: <strong style="color:${data.actionableFailed.length > 0 ? '#dc2626' : 'inherit'}">${data.actionableFailed.length}</strong>${data.totalFailedCount > data.actionableFailed.length ? ` <span style="color:#6b7280;">(${data.totalFailedCount} total failed rows in DB)</span>` : ''}</li>
    </ul>
    ${ignoredFailuresNote}
  </div>

  <!-- Published section -->
  <h2 style="font-size:16px;font-weight:600;margin:0 0 10px;">Posts published — last 7 days (${data.recentlyPublished.length})</h2>
  <table style="width:100%;border-collapse:collapse;">
    ${publishedRows}
  </table>

  ${failureSection}

  <!-- Upcoming queue -->
  <h2 style="font-size:16px;font-weight:600;margin:0 0 6px;">Upcoming queue — next ${data.upcomingQueue.length} posts</h2>
  <p style="font-size:12px;color:#6b7280;margin:0 0 10px;">Queue order is FIFO. Estimated publish times assume one post per cron slot (8 AM / 12 PM / 4 PM / 8 PM ET). The <code>scheduled_for</code> column in Supabase is ordering only, not the wall-clock publish time.</p>
  <table style="width:100%;border-collapse:collapse;">
    <thead>
      <tr style="border-bottom:1px solid #e5e7eb;text-align:left;">
        <th style="padding:6px 12px 6px 0;font-size:11px;color:#6b7280;font-weight:600;">#</th>
        <th style="padding:6px 12px;font-size:11px;color:#6b7280;font-weight:600;">Est. publish (ET)</th>
        <th style="padding:6px 12px;font-size:11px;color:#6b7280;font-weight:600;">Format</th>
        <th style="padding:6px 0;font-size:11px;color:#6b7280;font-weight:600;">Preview</th>
      </tr>
    </thead>
    <tbody>
    ${queueRows}
    </tbody>
  </table>
  ${queueWarning}

  <!-- Footer -->
  <hr style="border:none;border-top:1px solid #e5e7eb;margin:28px 0 16px;">
  <p style="font-size:12px;color:#9ca3af;margin:0;">
    Automated status report · Deeper Global social pipeline ·
    <a href="${esc(SITE_URL)}" style="color:#9ca3af;">deeper.global</a>
  </p>

</body>
</html>`;
}

// ── Plain text fallback ───────────────────────────────────────────────────────

function buildEmailText(data) {
  const lines = [
    `@deeperglobal social pipeline status — ${new Date().toISOString().slice(0, 10)}`,
    '',
    `Status: ${data.pipelineHealthy ? 'HEALTHY' : 'NEEDS ATTENTION'}`,
    `Last published: ${data.lastPublishedAt ? `${fmtDate(data.lastPublishedAt)} (${data.hoursSinceLast}h ago)` : 'No recent posts found'}`,
    `Queue remaining: ${data.queueCount} posts`,
    `Queue runs until: ${data.queueRunsUntil ? data.queueRunsUntil.slice(0, 10) : 'unknown'}`,
    `Failed posts needing review: ${data.actionableFailed.length} (${data.totalFailedCount} total failed in DB)`,
    '',
    `--- Posts published (last 7 days: ${data.recentlyPublished.length}) ---`,
    ...(data.recentlyPublished.length === 0
      ? ['No posts published in the last 7 days.']
      : data.recentlyPublished.map((p) => {
          const link = tweetLink(p.x_post_id);
          return `[${formatPostFormat(p.format)}] ${fmtShortDate(p.published_at)}: ${truncate(p.body, 80)}${link ? `  ${link}` : ''}`;
        })),
    '',
    `--- Upcoming queue (next ${data.upcomingQueue.length}; est. publish ET, one post per cron slot) ---`,
    ...(data.upcomingQueue.length === 0
      ? ['No posts in queue.']
      : data.upcomingQueue.map((p, index) => {
          const slotIso = data.upcomingPublishSlots?.[index] ?? null;
          const slotLabel = slotIso ? fmtShortDate(slotIso) : '—';
          return `#${index + 1} est. ${slotLabel} [${formatPostFormat(p.format)}]: ${truncate(p.body, 80)}`;
        })),
    ...(data.actionableFailed.length > 0
      ? [
          '',
          `--- Failed posts needing review (${data.actionableFailed.length}) ---`,
          ...data.actionableFailed.map((p) => `${fmtShortDate(p.created_at)}: ${truncate(p.body, 80)}`),
        ]
      : []),
    '',
    `Deeper Global · ${SITE_URL}`,
  ];
  return lines.join('\n');
}

// ── Resend email send ─────────────────────────────────────────────────────────
// Env vars required:
//   RESEND_API_KEY  — from resend.com dashboard
// Optional overrides:
//   REPORT_EMAIL_FROM  — defaults to alerts@therapistgps.com (verified sender)
//   REPORT_EMAIL_TO    — defaults to rjulian@qvbrands.com

async function sendNotification(data) {
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
  if (!apiKey) throw new Error('Missing RESEND_API_KEY.');

  // Unified Resend sender: default to verified domain if not configured
  const from = (process.env.REPORT_EMAIL_FROM ?? 'Deeper Global <reports@mail.deeperwebsites.com>').trim();
  const to = (process.env.REPORT_EMAIL_TO ?? DEFAULT_REPORT_TO).trim();

  const dayLabel = new Date().toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const statusWord = data.pipelineHealthy ? '✅ Healthy' : '⚠️ Needs attention';
  const subject = `@deeperglobal ${statusWord} · ${dayLabel}`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to,
      subject,
      html: buildEmailHtml(data),
      text: buildEmailText(data),
    }),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Resend email failed: ${result?.message ?? response.statusText}`);
  }
  return result;
}

// ── Handler ───────────────────────────────────────────────────────────────────

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  if (!isAuthorized(req)) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  try {
    const data = await fetchPipelineData();

    if (req.query?.dryRun === '1') {
      return res.status(200).json({ mode: 'dry-run', data });
    }

    const email = await sendNotification(data);
    return res.status(202).json({
      ok: true,
      pipelineHealthy: data.pipelineHealthy,
      queueCount: data.queueCount,
      publishedLast7Days: data.recentlyPublished.length,
      failedCount: data.actionableFailed.length,
      totalFailedInDb: data.totalFailedCount,
      email_id: email?.id ?? null,
    });
  } catch (error) {
    console.error('social_status_report_failed', error);
    return res.status(500).json({ error: 'report_failed', message: error instanceof Error ? error.message : String(error) });
  }
}
