#!/usr/bin/env node
/**
 * One-time localStorage snapshot -> Postgres migration utility.
 *
 * Defaults to DRY-RUN mode (`--dry-run`). Nothing is written to Postgres unless `--apply`
 * is passed explicitly alongside `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (Node-only).
 *
 * Usage:
 *   node scripts/migrate-local-to-postgres.mjs --file path/to/ESME_CU_Chapter_Backup.json
 *   node scripts/migrate-local-to-postgres.mjs --file path/to/ESME_CU_Chapter_Backup.json --apply
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const fileFlagIndex = args.indexOf('--file');
const filePath = fileFlagIndex >= 0 ? args[fileFlagIndex + 1] : '';

if (!filePath) {
  console.error('Usage: node scripts/migrate-local-to-postgres.mjs --file <backup.json> [--apply]');
  process.exit(1);
}

const raw = JSON.parse(readFileSync(resolve(filePath), 'utf8'));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v.trim());

const committees = Array.isArray(raw.committees) ? raw.committees : [];
const tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
const submissions = Array.isArray(raw.submissions) ? raw.submissions : [];
const events = Array.isArray(raw.seasonEvents) ? raw.seasonEvents : [];

const plan = {
  mode: apply ? 'apply' : 'dry-run',
  committees: committees.filter((c) => c?.name && c?.shortCode).map((c) => ({
    ...(isUuid(c.id) ? { id: c.id } : {}),
    name: c.name,
    short_code: c.shortCode,
    description: c.description ?? '',
    category: c.category ?? 'technical',
    objectives: Array.isArray(c.objectives) ? c.objectives : [],
    sub_teams: Array.isArray(c.subTeams) ? c.subTeams : [],
    is_public: c.isPublic !== false,
    status: c.status === 'archived' ? 'archived' : 'active',
  })),
  tasks: tasks.filter((t) => isUuid(t?.id) && isUuid(t?.committeeId)).map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description ?? '',
    committee_id: t.committeeId,
    priority: t.priority ?? 'medium',
    points: Number.isInteger(t.points) ? t.points : 0,
    starts_on: t.startDate || null,
    deadline: t.deadline || null,
    status: t.status ?? 'draft',
    acceptance_criteria: Array.isArray(t.acceptanceCriteria) ? t.acceptanceCriteria : [],
    reference_links: Array.isArray(t.referenceLinks) ? t.referenceLinks : [],
    category: t.category ?? 'general',
    archived_at: t.archivedAt ?? null,
  })),
  submissions: submissions.filter((s) => isUuid(s?.id) && isUuid(s?.taskId) && isUuid(s?.memberId)).map((s) => ({
    id: s.id,
    task_id: s.taskId,
    profile_id: s.memberId,
    version: s.version ?? 1,
    description: s.description ?? '',
    external_links: Array.isArray(s.externalLinks) ? s.externalLinks : [],
    attachments: Array.isArray(s.attachments) ? s.attachments : [],
    proposed_points: s.proposedPoints ?? 0,
    status: s.status ?? 'submitted',
    reviewer_feedback: s.reviewerFeedback ?? null,
    awarded_points: typeof s.awardedPoints === 'number' ? s.awardedPoints : null,
  })),
  seasonEvents: events.filter((e) => e?.title && e?.dateOrQuarter).map((e) => ({
    ...(isUuid(e.id) ? { id: e.id } : {}),
    title: e.title,
    acronym: e.acronym ?? null,
    category: e.category,
    theme: e.theme ?? null,
    date_or_quarter: e.dateOrQuarter,
    status: e.status ?? 'Planned',
    target_metric: e.targetMetric ?? '',
    actual_metric: e.actualMetric ?? null,
    responsible_committee: e.responsibleCommittee ?? '',
    description: e.description ?? '',
    venue: e.venue ?? null,
    is_public: e.isPublic !== false,
  })),
};

console.log('=== ESME CU LocalStorage -> Postgres Migration Plan ===');
console.log(
  JSON.stringify(
    {
      mode: plan.mode,
      readyCounts: {
        esme_committees: plan.committees.length,
        esme_tasks: plan.tasks.length,
        esme_submissions: plan.submissions.length,
        esme_season_events: plan.seasonEvents.length,
      },
      skippedCounts: {
        esme_committees: committees.length - plan.committees.length,
        esme_tasks: tasks.length - plan.tasks.length,
        esme_submissions: submissions.length - plan.submissions.length,
        esme_season_events: events.length - plan.seasonEvents.length,
      },
    },
    null,
    2
  )
);

if (!apply) {
  console.log('Dry-run complete. Re-run with --apply to write rows to Postgres.');
  process.exit(0);
}

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!url || !serviceRoleKey) {
  console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in --apply mode.');
  process.exit(1);
}

const supabase = createClient(url, serviceRoleKey, { auth: { persistSession: false } });

const steps = [
  ['esme_committees', plan.committees.filter((c) => !c.id), 'short_code'],
  ['esme_committees', plan.committees.filter((c) => Boolean(c.id)), 'id'],
  ['esme_tasks', plan.tasks, 'id'],
  ['esme_submissions', plan.submissions, 'id'],
  ['esme_season_events', plan.seasonEvents.filter((e) => Boolean(e.id)), 'id'],
];

for (const [table, rows, onConflict] of steps) {
  if (!rows.length) continue;
  const { error } = await supabase.from(table).upsert(rows, { onConflict });
  if (error) {
    console.error(`Failed upserting ${table}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Upserted ${rows.length} row(s) into ${table}.`);
}

console.log('Migration apply complete.');
