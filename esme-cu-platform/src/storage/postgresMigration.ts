import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Committee,
  SeasonEvent,
  Task,
  TaskSubmission,
  User,
} from '../types';

export type LocalSnapshotPayload = {
  schemaVersion?: string;
  exportedAt?: string;
  committees?: unknown[];
  userProfiles?: unknown[];
  tasks?: unknown[];
  submissions?: unknown[];
  seasonEvents?: unknown[];
  websiteContent?: unknown;
  publishedContent?: unknown;
  mediaAssets?: unknown[];
};

export type MigrationTablePlan = {
  table: string;
  candidateCount: number;
  readyCount: number;
  skippedCount: number;
  rows: Record<string, unknown>[];
};

export type LocalToPostgresDryRunReport = {
  mode: 'dry-run' | 'applied';
  generatedAt: string;
  tables: MigrationTablePlan[];
  warnings: string[];
  errors: string[];
  totalReadyRows: number;
  totalSkippedRows: number;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Reads a `localStorage` snapshot from all known `ESME_CU_STATE_V2_*` operational keys.
 */
export function collectLocalStorageSnapshot(storage: Pick<Storage, 'getItem'> = localStorage): LocalSnapshotPayload {
  const readJson = <T,>(key: string): T | undefined => {
    try {
      const raw = storage.getItem(`ESME_CU_STATE_V2_${key}`);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  };

  return {
    schemaVersion: storage.getItem('ESME_CU_SCHEMA_VERSION') ?? 'unversioned',
    exportedAt: new Date().toISOString(),
    committees: readJson<unknown[]>('committees') ?? [],
    userProfiles: readJson<unknown[]>('userProfiles') ?? [],
    tasks: readJson<unknown[]>('tasks') ?? [],
    submissions: readJson<unknown[]>('submissions') ?? [],
    seasonEvents: readJson<unknown[]>('seasonEvents') ?? [],
    websiteContent: readJson<unknown>('websiteContent'),
    publishedContent: readJson<unknown>('publishedContent'),
    mediaAssets: readJson<unknown[]>('mediaAssets') ?? [],
  };
}

/**
 * Builds a deterministic, non-destructive dry-run migration plan mapping `localStorage` V2
 * collections into Postgres table payloads (`esme_committees`, `esme_tasks`,
 * `esme_task_assignments`, `esme_submissions`, `esme_season_events`).
 */
export function planLocalToPostgresMigration(snapshot: LocalSnapshotPayload): LocalToPostgresDryRunReport {
  const warnings: string[] = [];
  const errors: string[] = [];

  const committeesRaw = Array.isArray(snapshot.committees) ? (snapshot.committees as Committee[]) : [];
  const tasksRaw = Array.isArray(snapshot.tasks) ? (snapshot.tasks as Task[]) : [];
  const subsRaw = Array.isArray(snapshot.submissions) ? (snapshot.submissions as TaskSubmission[]) : [];
  const eventsRaw = Array.isArray(snapshot.seasonEvents) ? (snapshot.seasonEvents as SeasonEvent[]) : [];
  const profilesRaw = Array.isArray(snapshot.userProfiles) ? (snapshot.userProfiles as User[]) : [];

  if (profilesRaw.length > 0) {
    warnings.push(
      `${profilesRaw.length} local user profile(s) detected: esme_profiles.id references auth.users(id), so accounts must register or be provisioned via service_role before linking.`
    );
  }

  const committeeRows: Record<string, unknown>[] = [];
  let committeeSkipped = 0;
  for (const c of committeesRaw) {
    if (!c?.id || !c?.name || !c?.shortCode) {
      committeeSkipped += 1;
      warnings.push(`Skipped committee missing id/name/shortCode.`);
      continue;
    }
    if (!isUuid(c.id)) {
      warnings.push(`Committee "${c.name}" uses non-UUID id "${c.id}"; resolve by short_code "${c.shortCode}" during SQL import.`);
    }
    committeeRows.push({
      ...(isUuid(c.id) ? { id: c.id } : {}),
      name: c.name,
      short_code: c.shortCode,
      description: c.description ?? '',
      category: c.category ?? 'technical',
      objectives: Array.isArray(c.objectives) ? c.objectives : [],
      sub_teams: Array.isArray(c.subTeams) ? c.subTeams : [],
      is_public: c.isPublic !== false,
      status: c.status === 'archived' ? 'archived' : 'active',
    });
  }

  const taskRows: Record<string, unknown>[] = [];
  const assignmentRows: Record<string, unknown>[] = [];
  let taskSkipped = 0;
  for (const t of tasksRaw) {
    if (!t?.id || !t?.title || !t?.committeeId) {
      taskSkipped += 1;
      warnings.push(`Skipped task missing id/title/committeeId.`);
      continue;
    }
    if (!isUuid(t.id) || !isUuid(t.committeeId)) {
      taskSkipped += 1;
      warnings.push(`Task "${t.title}" (${t.id}) skipped for direct Postgres upsert: id/committeeId must be UUIDs.`);
      continue;
    }
    taskRows.push({
      id: t.id,
      title: t.title,
      description: t.description ?? '',
      committee_id: t.committeeId,
      created_by: isUuid(t.createdById) ? t.createdById : null,
      priority: t.priority ?? 'medium',
      points: Number.isInteger(t.points) ? t.points : 0,
      starts_on: t.startDate || null,
      deadline: t.deadline || null,
      status: t.status ?? 'draft',
      acceptance_criteria: Array.isArray(t.acceptanceCriteria) ? t.acceptanceCriteria : [],
      reference_links: Array.isArray(t.referenceLinks) ? t.referenceLinks : [],
      category: t.category ?? 'general',
      archived_at: t.archivedAt ?? null,
    });
    for (const assigneeId of t.assigneeIds ?? []) {
      if (isUuid(assigneeId)) {
        assignmentRows.push({
          task_id: t.id,
          profile_id: assigneeId,
        });
      }
    }
  }

  const subRows: Record<string, unknown>[] = [];
  let subSkipped = 0;
  for (const s of subsRaw) {
    if (!isUuid(s?.id) || !isUuid(s?.taskId) || !isUuid(s?.memberId)) {
      subSkipped += 1;
      warnings.push(`Submission ${s?.id ?? 'unknown'} skipped: id, taskId, and memberId must be UUIDs.`);
      continue;
    }
    subRows.push({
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
    });
  }

  const eventRows: Record<string, unknown>[] = [];
  let eventSkipped = 0;
  for (const evt of eventsRaw) {
    if (!evt?.title || !evt?.dateOrQuarter) {
      eventSkipped += 1;
      continue;
    }
    eventRows.push({
      ...(isUuid(evt.id) ? { id: evt.id } : {}),
      title: evt.title,
      acronym: evt.acronym ?? null,
      category: evt.category,
      theme: evt.theme ?? null,
      date_or_quarter: evt.dateOrQuarter,
      status: evt.status ?? 'Planned',
      target_metric: evt.targetMetric ?? '',
      actual_metric: evt.actualMetric ?? null,
      responsible_committee: evt.responsibleCommittee ?? '',
      description: evt.description ?? '',
      venue: evt.venue ?? null,
      is_public: evt.isPublic !== false,
    });
  }

  const tables: MigrationTablePlan[] = [
    {
      table: 'esme_committees',
      candidateCount: committeesRaw.length,
      readyCount: committeeRows.length,
      skippedCount: committeeSkipped,
      rows: committeeRows,
    },
    {
      table: 'esme_tasks',
      candidateCount: tasksRaw.length,
      readyCount: taskRows.length,
      skippedCount: taskSkipped,
      rows: taskRows,
    },
    {
      table: 'esme_task_assignments',
      candidateCount: assignmentRows.length,
      readyCount: assignmentRows.length,
      skippedCount: 0,
      rows: assignmentRows,
    },
    {
      table: 'esme_submissions',
      candidateCount: subsRaw.length,
      readyCount: subRows.length,
      skippedCount: subSkipped,
      rows: subRows,
    },
    {
      table: 'esme_season_events',
      candidateCount: eventsRaw.length,
      readyCount: eventRows.length,
      skippedCount: eventSkipped,
      rows: eventRows,
    },
  ];

  return {
    mode: 'dry-run',
    generatedAt: new Date().toISOString(),
    tables,
    warnings,
    errors,
    totalReadyRows: tables.reduce((sum, t) => sum + t.readyCount, 0),
    totalSkippedRows: tables.reduce((sum, t) => sum + t.skippedCount, 0),
  };
}

/**
 * Executes the migration against Postgres when `dryRun: false` is explicitly passed.
 * Defaults to `dryRun: true` so no rows are modified until an operator reviews the plan.
 */
export async function runLocalToPostgresMigration(options: {
  snapshot: LocalSnapshotPayload;
  supabase?: SupabaseClient | null;
  dryRun?: boolean;
}): Promise<LocalToPostgresDryRunReport> {
  const dryRun = options.dryRun !== false;
  const plan = planLocalToPostgresMigration(options.snapshot);

  if (dryRun) {
    return plan;
  }

  if (!options.supabase) {
    return {
      ...plan,
      errors: [...plan.errors, 'Cannot apply migration: no Supabase client was provided.'],
    };
  }

  const errors: string[] = [];
  for (const tablePlan of plan.tables) {
    if (tablePlan.rows.length === 0) continue;

    if (tablePlan.table === 'esme_committees') {
      const withIds = tablePlan.rows.filter((r) => typeof r.id === 'string');
      if (withIds.length > 0) {
        const { error } = await options.supabase.from('esme_committees').upsert(withIds, { onConflict: 'id' });
        if (error) errors.push(`esme_committees: ${error.message}`);
      }
      const withoutIds = tablePlan.rows.filter((r) => typeof r.id !== 'string');
      if (withoutIds.length > 0) {
        const { error } = await options.supabase
          .from('esme_committees')
          .upsert(withoutIds, { onConflict: 'short_code' });
        if (error) errors.push(`esme_committees(short_code): ${error.message}`);
      }
      continue;
    }

    if (tablePlan.table === 'esme_task_assignments') {
      const { error } = await options.supabase
        .from('esme_task_assignments')
        .upsert(tablePlan.rows, { onConflict: 'task_id,profile_id' });
      if (error) errors.push(`esme_task_assignments: ${error.message}`);
      continue;
    }

    const { error } = await options.supabase.from(tablePlan.table).upsert(tablePlan.rows, { onConflict: 'id' });
    if (error) errors.push(`${tablePlan.table}: ${error.message}`);
  }

  return {
    ...plan,
    mode: errors.length === 0 ? 'applied' : 'dry-run',
    errors,
  };
}
