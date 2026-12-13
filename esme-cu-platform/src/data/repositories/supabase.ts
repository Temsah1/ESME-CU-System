import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthAdapter } from '../../auth/types';
import { repairStoredStatus } from '../../domain/accountState';
import { upgradeContentDocument } from '../../domain/cms';
import { mergeDirectory } from '../../domain/directory';
import { normalizeAssetList } from '../../domain/media';
import { normalizeRevisionList, type ContentRevision } from '../../domain/publishing';
import { applicationFromRecord } from '../../domain/registrationQueue';
import {
  CHAT_PAGE_SIZE,
  chatSourceFromEnv,
  loadContacts,
  loadMessagePage,
  markConversationRead,
  openChat,
  readConversations,
  sendChatMessage,
  startDirectConversation,
  subscribeToChat,
} from '../../chat/chatClient';
import { REFERENCE_WEBSITE_CONTENT } from '../referenceContent';
import type {
  AuditLogItem,
  Committee,
  MediaKind,
  NotificationItem,
  RegistrationApplication,
  SeasonEvent,
  SkillMatrixEntry,
  Task,
  TaskStatus,
  TaskSubmission,
  User,
} from '../../types';
import type {
  AuditRepository,
  CmsRepository,
  CommitteesRepository,
  KpiTargetsRepository,
  MembersRepository,
  MessagesRepository,
  NotificationsRepository,
  RegistrationsRepository,
  RepositoryBundle,
  SeasonEventsRepository,
  SkillsRepository,
  SubmissionsRepository,
  TasksRepository,
} from './types';

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return fallback;
}

const TASK_COLUMNS =
  'id, title, description, committee_id, created_by, priority, points, starts_on, deadline, status, acceptance_criteria, reference_links, category, created_at, archived_at, archived_by';

const SUBMISSION_COLUMNS =
  'id, task_id, profile_id, version, description, external_links, attachments, proposed_points, status, reviewer_feedback, reviewed_by, reviewed_at, awarded_points, submitted_at';

/**
 * Supabase Postgres + RLS repository implementation.
 *
 * Every table, column, view, and RPC name matches migrations 0001–0021:
 * - `esme_tasks`, `esme_task_assignments` (0001, 0014)
 * - `esme_submissions`, `esme_record_review` (0001, 0002)
 * - `esme_profiles`, `esme_member_scores`, `esme_set_account_committee`, `esme_set_account_status`, `esme_assign_role` (0001, 0002, 0009, 0010, 0020)
 * - `esme_committees`, `esme_leadership_seats`, `esme_committee_rosters` (0001, 0004, 0020)
 * - `esme_registration_requests`, `esme_decide_registration` (0001, 0007, 0011, 0012)
 * - `esme_chat_*` RPCs + Realtime (0018)
 */
export function createSupabaseRepositories(
  supabase: SupabaseClient,
  adapter: AuthAdapter
): RepositoryBundle {
  async function lookupNames(): Promise<{
    committeesById: Map<string, string>;
    profilesById: Map<string, string>;
  }> {
    const [committeesRes, profilesRes] = await Promise.all([
      supabase.from('esme_committees').select('id, name'),
      supabase.from('esme_profiles').select('id, display_name'),
    ]);
    const committeesById = new Map<string, string>(
      ((committeesRes.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name])
    );
    const profilesById = new Map<string, string>(
      ((profilesRes.data ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name])
    );
    return { committeesById, profilesById };
  }

  function mapTaskRow(
    row: Record<string, unknown>,
    assigneeIds: string[],
    committeesById: Map<string, string>,
    profilesById: Map<string, string>
  ): Task {
    const committeeId = String(row.committee_id);
    const createdById = row.created_by ? String(row.created_by) : '';
    const archivedById = row.archived_by ? String(row.archived_by) : undefined;
    return {
      id: String(row.id),
      title: String(row.title ?? ''),
      description: String(row.description ?? ''),
      committeeId,
      committeeName: committeesById.get(committeeId) ?? '',
      assigneeIds,
      assigneeNames: assigneeIds.map((pid) => profilesById.get(pid) ?? '').filter(Boolean),
      createdById,
      createdByName: profilesById.get(createdById) ?? 'Chapter Officer',
      priority: (row.priority as Task['priority']) ?? 'medium',
      points: Number(row.points ?? 0),
      startDate: row.starts_on ? String(row.starts_on) : '',
      deadline: row.deadline ? String(row.deadline) : '',
      status: (row.status as TaskStatus) ?? 'draft',
      acceptanceCriteria: Array.isArray(row.acceptance_criteria) ? row.acceptance_criteria.map(String) : [],
      referenceLinks: Array.isArray(row.reference_links) ? row.reference_links.map(String) : [],
      category: String(row.category ?? 'general'),
      createdAt: String(row.created_at ?? '').slice(0, 10),
      archivedAt: row.archived_at ? String(row.archived_at) : undefined,
      archivedBy: archivedById ? (profilesById.get(archivedById) ?? archivedById) : undefined,
    };
  }

  const tasks: TasksRepository = {
    source: 'provider',
    async list() {
      const [tasksRes, assignmentsRes, names] = await Promise.all([
        supabase.from('esme_tasks').select(TASK_COLUMNS).order('created_at', { ascending: false }),
        supabase.from('esme_task_assignments').select('task_id, profile_id'),
        lookupNames(),
      ]);
      if (tasksRes.error) throw new Error(errorMessage(tasksRes.error, 'Tasks could not be loaded.'));
      if (assignmentsRes.error) {
        throw new Error(errorMessage(assignmentsRes.error, 'Task assignments could not be loaded.'));
      }

      const assigneesByTask = new Map<string, string[]>();
      for (const a of (assignmentsRes.data ?? []) as { task_id: string; profile_id: string }[]) {
        const list = assigneesByTask.get(a.task_id) ?? [];
        list.push(a.profile_id);
        assigneesByTask.set(a.task_id, list);
      }

      return ((tasksRes.data ?? []) as Record<string, unknown>[]).map((row) =>
        mapTaskRow(
          row,
          assigneesByTask.get(String(row.id)) ?? [],
          names.committeesById,
          names.profilesById
        )
      );
    },
    async create(input, actorId) {
      const { data, error } = await supabase
        .from('esme_tasks')
        .insert({
          title: input.title,
          description: input.description,
          committee_id: input.committeeId,
          created_by: actorId,
          priority: input.priority,
          points: input.points,
          starts_on: input.startDate || null,
          deadline: input.deadline || null,
          status: input.status,
          acceptance_criteria: input.acceptanceCriteria,
          reference_links: input.referenceLinks ?? [],
          category: input.category,
        })
        .select(TASK_COLUMNS)
        .single();
      if (error || !data) {
        throw new Error(errorMessage(error, 'Task could not be created.'));
      }

      const taskId = String((data as Record<string, unknown>).id);
      if (input.assigneeIds.length > 0) {
        const { error: assignError } = await supabase.from('esme_task_assignments').insert(
          input.assigneeIds.map((profileId) => ({
            task_id: taskId,
            profile_id: profileId,
            assigned_by: actorId,
          }))
        );
        if (assignError) {
          throw new Error(errorMessage(assignError, 'Task was created, but assignments failed.'));
        }
      }

      const names = await lookupNames();
      return mapTaskRow(
        data as Record<string, unknown>,
        input.assigneeIds,
        names.committeesById,
        names.profilesById
      );
    },
    async update(id, next, actorId) {
      const { data, error } = await supabase
        .from('esme_tasks')
        .update({
          title: next.title,
          description: next.description,
          committee_id: next.committeeId,
          priority: next.priority,
          points: next.points,
          starts_on: next.startDate || null,
          deadline: next.deadline || null,
          status: next.status,
          acceptance_criteria: next.acceptanceCriteria,
          reference_links: next.referenceLinks ?? [],
          category: next.category,
        })
        .eq('id', id)
        .select(TASK_COLUMNS)
        .single();
      if (error || !data) {
        throw new Error(errorMessage(error, 'Task could not be updated.'));
      }

      const { error: delError } = await supabase.from('esme_task_assignments').delete().eq('task_id', id);
      if (delError) throw new Error(errorMessage(delError, 'Task assignments could not be updated.'));
      if (next.assigneeIds.length > 0) {
        const { error: insError } = await supabase.from('esme_task_assignments').insert(
          next.assigneeIds.map((profileId) => ({
            task_id: id,
            profile_id: profileId,
            assigned_by: actorId,
          }))
        );
        if (insError) throw new Error(errorMessage(insError, 'Task assignments could not be saved.'));
      }

      const names = await lookupNames();
      return mapTaskRow(
        data as Record<string, unknown>,
        next.assigneeIds,
        names.committeesById,
        names.profilesById
      );
    },
    async moveStatus(id, status) {
      const { error } = await supabase.from('esme_tasks').update({ status }).eq('id', id);
      if (error) throw new Error(errorMessage(error, 'Task status could not be updated.'));
    },
    async archive(id, actorId, archivedAt) {
      const { error } = await supabase
        .from('esme_tasks')
        .update({ archived_at: archivedAt, archived_by: actorId })
        .eq('id', id);
      if (error) throw new Error(errorMessage(error, 'Task could not be archived.'));
    },
    async restore(id) {
      const { error } = await supabase
        .from('esme_tasks')
        .update({ archived_at: null, archived_by: null })
        .eq('id', id);
      if (error) throw new Error(errorMessage(error, 'Task could not be restored.'));
    },
    async remove(id) {
      const { error } = await supabase.from('esme_tasks').delete().eq('id', id);
      if (error) throw new Error(errorMessage(error, 'Task could not be deleted.'));
    },
  };

  const submissions: SubmissionsRepository = {
    source: 'provider',
    async list() {
      const [subsRes, tasksRes, names] = await Promise.all([
        supabase.from('esme_submissions').select(SUBMISSION_COLUMNS).order('submitted_at', { ascending: false }),
        supabase.from('esme_tasks').select('id, title, committee_id'),
        lookupNames(),
      ]);
      if (subsRes.error) throw new Error(errorMessage(subsRes.error, 'Submissions could not be loaded.'));
      if (tasksRes.error) throw new Error(errorMessage(tasksRes.error, 'Task references could not be loaded.'));

      const taskMap = new Map<string, { title: string; committeeId: string }>(
        ((tasksRes.data ?? []) as { id: string; title: string; committee_id: string }[]).map((t) => [
          t.id,
          { title: t.title, committeeId: t.committee_id },
        ])
      );

      return ((subsRes.data ?? []) as Record<string, unknown>[]).map((row) => {
        const taskId = String(row.task_id);
        const taskInfo = taskMap.get(taskId);
        const committeeId = taskInfo?.committeeId ?? '';
        const memberId = String(row.profile_id);
        const reviewedById = row.reviewed_by ? String(row.reviewed_by) : undefined;
        return {
          id: String(row.id),
          taskId,
          taskTitle: taskInfo?.title ?? '',
          committeeId,
          committeeName: names.committeesById.get(committeeId) ?? '',
          memberId,
          memberName: names.profilesById.get(memberId) ?? '',
          submittedAt: String(row.submitted_at ?? ''),
          description: String(row.description ?? ''),
          attachments: Array.isArray(row.attachments)
            ? (row.attachments as TaskSubmission['attachments'])
            : [],
          externalLinks: Array.isArray(row.external_links) ? row.external_links.map(String) : [],
          status: (row.status as TaskSubmission['status']) ?? 'submitted',
          reviewerFeedback: row.reviewer_feedback ? String(row.reviewer_feedback) : undefined,
          reviewedBy: reviewedById ? (names.profilesById.get(reviewedById) ?? reviewedById) : undefined,
          reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
          proposedPoints: Number(row.proposed_points ?? 0),
          awardedPoints: typeof row.awarded_points === 'number' ? row.awarded_points : undefined,
          version: Number(row.version ?? 1),
        };
      });
    },
    async create(input) {
      const { data, error } = await supabase
        .from('esme_submissions')
        .insert({
          task_id: input.taskId,
          profile_id: input.memberId,
          version: input.version,
          description: input.description,
          external_links: input.externalLinks ?? [],
          attachments: input.attachments ?? [],
          proposed_points: input.proposedPoints,
          status: 'submitted',
        })
        .select(SUBMISSION_COLUMNS)
        .single();
      if (error || !data) {
        throw new Error(errorMessage(error, 'Submission could not be saved.'));
      }
      await supabase.from('esme_tasks').update({ status: 'submitted' }).eq('id', input.taskId);
      return {
        ...input,
        id: String((data as Record<string, unknown>).id),
        submittedAt: String((data as Record<string, unknown>).submitted_at ?? input.submittedAt),
      };
    },
    async startReview(submissionId, taskId) {
      const { error: subErr } = await supabase
        .from('esme_submissions')
        .update({ status: 'under_review' })
        .eq('id', submissionId);
      if (subErr) throw new Error(errorMessage(subErr, 'Could not claim submission for review.'));
      const { error: taskErr } = await supabase
        .from('esme_tasks')
        .update({ status: 'under_review' })
        .eq('id', taskId);
      if (taskErr) throw new Error(errorMessage(taskErr, 'Could not update task review status.'));
    },
    async review(input) {
      const { error } = await supabase.rpc('esme_record_review', {
        p_submission_id: input.submissionId,
        p_decision: input.decision,
        p_feedback: input.feedback,
        p_awarded_points: input.decision === 'approved' ? input.awardedPoints : 0,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw new Error(errorMessage(error, 'Submission review could not be recorded.'));
    },
  };

  const members: MembersRepository = {
    source: 'provider',
    async list() {
      const [accounts, profilesRes, scoresRes] = await Promise.all([
        adapter.listAccounts(),
        supabase
          .from('esme_profiles')
          .select('id, sub_team, academic_year, department, student_id, phone, avatar_url, last_active_at'),
        supabase.from('esme_member_scores').select('profile_id, total_points, approved_tasks_count'),
      ]);

      const scoreById = new Map<string, { totalPoints: number; approvedTasksCount: number }>(
        ((scoresRes.data ?? []) as { profile_id: string; total_points: number; approved_tasks_count: number }[]).map(
          (s) => [s.profile_id, { totalPoints: s.total_points, approvedTasksCount: s.approved_tasks_count }]
        )
      );

      const extras: User[] = ((profilesRes.data ?? []) as Record<string, unknown>[]).map((row) => {
        const id = String(row.id);
        const scores = scoreById.get(id);
        return {
          id,
          name: '',
          email: '',
          username: '',
          role: 'member',
          status: repairStoredStatus('active'),
          subTeam: row.sub_team ? String(row.sub_team) : undefined,
          academicYear: row.academic_year ? String(row.academic_year) : undefined,
          department: row.department ? String(row.department) : undefined,
          studentId: row.student_id ? String(row.student_id) : undefined,
          phone: row.phone ? String(row.phone) : undefined,
          avatar: row.avatar_url ? String(row.avatar_url) : undefined,
          totalPoints: scores?.totalPoints ?? 0,
          approvedTasksCount: scores?.approvedTasksCount ?? 0,
          joinedDate: '',
          lastActive: row.last_active_at ? String(row.last_active_at) : '—',
        };
      });

      return mergeDirectory(extras, accounts).merged.map((user) => {
        const scores = scoreById.get(user.id);
        return scores ? { ...user, ...scores } : user;
      });
    },
    async updateProfile(id, updates, options) {
      if (options?.committeeChanged) {
        const { error: rosterErr } = await supabase.rpc('esme_set_account_committee', {
          p_profile_id: id,
          p_committee_id: options.committeeId ?? null,
          p_sub_team: options.subTeam ?? null,
        });
        if (rosterErr) throw new Error(errorMessage(rosterErr, 'Committee placement could not be updated.'));
      }

      const payload: Record<string, unknown> = {};
      if (updates.name !== undefined) payload.display_name = updates.name;
      if (updates.subTeam !== undefined && !options?.committeeChanged) payload.sub_team = updates.subTeam;
      if (updates.academicYear !== undefined) payload.academic_year = updates.academicYear;
      if (updates.department !== undefined) payload.department = updates.department;
      if (updates.studentId !== undefined) payload.student_id = updates.studentId;
      if (updates.phone !== undefined) payload.phone = updates.phone;
      if (updates.avatar !== undefined) payload.avatar_url = updates.avatar;

      if (Object.keys(payload).length > 0) {
        const { error } = await supabase.from('esme_profiles').update(payload).eq('id', id);
        if (error) throw new Error(errorMessage(error, 'Profile changes could not be saved.'));
      }
    },
    async setStatus(id, status) {
      const result = await adapter.setAccountStatus(id, status);
      if (!result.ok) throw new Error(result.error.message);
    },
    async assignRole(id, role) {
      const result = await adapter.assignRole(id, role);
      if (!result.ok) throw new Error(result.error.message);
    },
  };

  const committees: CommitteesRepository = {
    source: 'provider',
    async list() {
      if (!adapter.listCommittees) return [];
      const [rows, rosterRes] = await Promise.all([
        adapter.listCommittees(),
        supabase.from('esme_committee_rosters').select('committee_id, member_count'),
      ]);
      const counts = new Map<string, number>(
        ((rosterRes.data ?? []) as { committee_id: string; member_count: number }[]).map((r) => [
          r.committee_id,
          r.member_count,
        ])
      );
      return rows.map((c: Committee) => ({
        ...c,
        memberCount: counts.get(c.id) ?? c.memberCount,
      }));
    },
    async create(input) {
      if (!adapter.createCommittee) throw new Error('Committee creation is unavailable.');
      return adapter.createCommittee(input);
    },
    async update(id, updates, expectedUpdatedAt) {
      if (!adapter.updateCommittee) throw new Error('Committee update is unavailable.');
      return adapter.updateCommittee(id, updates, expectedUpdatedAt);
    },
    async archive(id) {
      if (!adapter.archiveCommittee) throw new Error('Committee archive is unavailable.');
      return adapter.archiveCommittee(id);
    },
    async addAssignments(input) {
      if (!adapter.addCommitteeAssignments) throw new Error('Committee assignment is unavailable.');
      return adapter.addCommitteeAssignments(input);
    },
    async removeAssignment(input) {
      if (!adapter.removeCommitteeAssignment) throw new Error('Committee removal is unavailable.');
      return adapter.removeCommitteeAssignment(input);
    },
  };

  const registrations: RegistrationsRepository = {
    source: 'provider',
    async list(existingLocal = []) {
      const records = await adapter.listRegistrations();
      const byRef = new Map(existingLocal.filter((a) => a.authUserId).map((a) => [a.authUserId, a] as const));
      const visible = records.map((r) => applicationFromRecord(r, byRef.get(r.profileId ?? r.id)));
      const fromProvider = new Set(
        records.flatMap((r) => [r.profileId, r.id].filter((v): v is string => Boolean(v)))
      );
      return [...visible, ...existingLocal.filter((a) => !a.authUserId || !fromProvider.has(a.authUserId))];
    },
    async listRecords() {
      return adapter.listRegistrations();
    },
    async submitLocal(application: RegistrationApplication) {
      return application;
    },
    async decide(targetId, decision, options) {
      const result = await adapter.decideRegistration(targetId, decision, options);
      if (!result.ok) {
        return { ok: false, code: result.error.code, message: result.error.message };
      }
      return { ok: true };
    },
  };

  const messages: MessagesRepository = {
    source: 'provider',
    async open() {
      const source = await chatSourceFromEnv();
      return openChat(source);
    },
    async listConversations() {
      const source = await chatSourceFromEnv();
      return readConversations(source);
    },
    async listContacts() {
      const source = await chatSourceFromEnv();
      return loadContacts(source);
    },
    async startDirect(profileId) {
      const source = await chatSourceFromEnv();
      return startDirectConversation(source, profileId);
    },
    async loadPage(conversationId, before, limit = CHAT_PAGE_SIZE) {
      const source = await chatSourceFromEnv();
      return loadMessagePage(source, conversationId, before, limit);
    },
    async send(conversationId, body) {
      const source = await chatSourceFromEnv();
      return sendChatMessage(source, conversationId, body);
    },
    async markRead(conversationId) {
      const source = await chatSourceFromEnv();
      return markConversationRead(source, conversationId);
    },
    subscribe(onInsert) {
      let unsub = () => {};
      let active = true;
      void chatSourceFromEnv().then((source) => {
        if (!active) return;
        unsub = subscribeToChat(source, onInsert);
      });
      return () => {
        active = false;
        unsub();
      };
    },
  };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asUuidOrNull = (id?: string | null): string | null => (id && UUID_RE.test(id) ? id : null);

function mediaKindFromMime(mime: string, fileName: string): MediaKind {
  if (mime === 'image/png' || fileName.toLowerCase().endsWith('.png')) return 'png';
  if (mime === 'image/webp' || fileName.toLowerCase().endsWith('.webp')) return 'webp';
  if (mime === 'image/gif' || fileName.toLowerCase().endsWith('.gif')) return 'gif';
  return 'jpeg';
}

function mapAuditTargetType(dbTargetType: string): AuditLogItem['targetType'] {
  switch (dbTargetType) {
    case 'profile':
      return 'user';
    case 'registration':
      return 'application';
    case 'content':
    case 'media':
    case 'setting':
      return 'cms';
    case 'committee':
    case 'task':
    case 'submission':
    case 'score':
    case 'system':
      return dbTargetType;
    default:
      return 'system';
  }
}

  const seasonEvents: SeasonEventsRepository = {
    source: 'provider',
    async list() {
      const { data, error } = await supabase
        .from('esme_season_events')
        .select(
          'id, title, acronym, category, theme, date_or_quarter, status, target_metric, actual_metric, responsible_committee, description, venue, is_public',
        )
        .order('created_at', { ascending: true });
      if (error) throw new Error(errorMessage(error, 'Failed to load season events.'));
      return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ''),
        acronym: row.acronym ? String(row.acronym) : undefined,
        category: row.category as SeasonEvent['category'],
        theme: row.theme ? String(row.theme) : undefined,
        dateOrQuarter: String(row.date_or_quarter ?? ''),
        status: (row.status as SeasonEvent['status']) ?? 'Planned',
        targetMetric: String(row.target_metric ?? ''),
        actualMetric: row.actual_metric ? String(row.actual_metric) : undefined,
        responsibleCommittee: String(row.responsible_committee ?? ''),
        description: String(row.description ?? ''),
        venue: row.venue ? String(row.venue) : undefined,
        isPublic: Boolean(row.is_public ?? true),
      }));
    },
    async create(input) {
      const { data, error } = await supabase
        .from('esme_season_events')
        .insert({
          title: input.title,
          acronym: input.acronym ?? null,
          category: input.category,
          theme: input.theme ?? null,
          date_or_quarter: input.dateOrQuarter,
          status: input.status,
          target_metric: input.targetMetric,
          actual_metric: input.actualMetric ?? null,
          responsible_committee: input.responsibleCommittee,
          description: input.description,
          venue: input.venue ?? null,
          is_public: input.isPublic,
        })
        .select(
          'id, title, acronym, category, theme, date_or_quarter, status, target_metric, actual_metric, responsible_committee, description, venue, is_public',
        )
        .single();
      if (error) throw new Error(errorMessage(error, 'Failed to create season event.'));
      const row = data as Record<string, unknown>;
      return {
        id: String(row.id),
        title: String(row.title ?? ''),
        acronym: row.acronym ? String(row.acronym) : undefined,
        category: row.category as SeasonEvent['category'],
        theme: row.theme ? String(row.theme) : undefined,
        dateOrQuarter: String(row.date_or_quarter ?? ''),
        status: row.status as SeasonEvent['status'],
        targetMetric: String(row.target_metric ?? ''),
        actualMetric: row.actual_metric ? String(row.actual_metric) : undefined,
        responsibleCommittee: String(row.responsible_committee ?? ''),
        description: String(row.description ?? ''),
        venue: row.venue ? String(row.venue) : undefined,
        isPublic: Boolean(row.is_public ?? true),
      };
    },
    async update(id, updates) {
      const payload: Record<string, unknown> = {};
      if (updates.title !== undefined) payload.title = updates.title;
      if (updates.acronym !== undefined) payload.acronym = updates.acronym || null;
      if (updates.category !== undefined) payload.category = updates.category;
      if (updates.theme !== undefined) payload.theme = updates.theme || null;
      if (updates.dateOrQuarter !== undefined) payload.date_or_quarter = updates.dateOrQuarter;
      if (updates.status !== undefined) payload.status = updates.status;
      if (updates.targetMetric !== undefined) payload.target_metric = updates.targetMetric;
      if (updates.actualMetric !== undefined) payload.actual_metric = updates.actualMetric || null;
      if (updates.responsibleCommittee !== undefined) payload.responsible_committee = updates.responsibleCommittee;
      if (updates.description !== undefined) payload.description = updates.description;
      if (updates.venue !== undefined) payload.venue = updates.venue || null;
      if (updates.isPublic !== undefined) payload.is_public = updates.isPublic;
      const { data, error } = await supabase
        .from('esme_season_events')
        .update(payload)
        .eq('id', id)
        .select(
          'id, title, acronym, category, theme, date_or_quarter, status, target_metric, actual_metric, responsible_committee, description, venue, is_public',
        )
        .single();
      if (error) throw new Error(errorMessage(error, 'Failed to update season event.'));
      const row = data as Record<string, unknown>;
      return {
        id: String(row.id),
        title: String(row.title ?? ''),
        acronym: row.acronym ? String(row.acronym) : undefined,
        category: row.category as SeasonEvent['category'],
        theme: row.theme ? String(row.theme) : undefined,
        dateOrQuarter: String(row.date_or_quarter ?? ''),
        status: row.status as SeasonEvent['status'],
        targetMetric: String(row.target_metric ?? ''),
        actualMetric: row.actual_metric ? String(row.actual_metric) : undefined,
        responsibleCommittee: String(row.responsible_committee ?? ''),
        description: String(row.description ?? ''),
        venue: row.venue ? String(row.venue) : undefined,
        isPublic: Boolean(row.is_public ?? true),
      };
    },
    async remove(id) {
      const { error } = await supabase.from('esme_season_events').delete().eq('id', id);
      if (error) throw new Error(errorMessage(error, 'Failed to delete season event.'));
    },
    async bulkCreate(inputs) {
      if (inputs.length === 0) return [];
      const rows = inputs.map((input) => ({
        title: input.title,
        acronym: input.acronym ?? null,
        category: input.category,
        theme: input.theme ?? null,
        date_or_quarter: input.dateOrQuarter,
        status: input.status,
        target_metric: input.targetMetric,
        actual_metric: input.actualMetric ?? null,
        responsible_committee: input.responsibleCommittee,
        description: input.description,
        venue: input.venue ?? null,
        is_public: input.isPublic,
      }));
      const { data, error } = await supabase
        .from('esme_season_events')
        .insert(rows)
        .select(
          'id, title, acronym, category, theme, date_or_quarter, status, target_metric, actual_metric, responsible_committee, description, venue, is_public',
        );
      if (error) throw new Error(errorMessage(error, 'Failed to load reference season plan.'));
      return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ''),
        acronym: row.acronym ? String(row.acronym) : undefined,
        category: row.category as SeasonEvent['category'],
        theme: row.theme ? String(row.theme) : undefined,
        dateOrQuarter: String(row.date_or_quarter ?? ''),
        status: row.status as SeasonEvent['status'],
        targetMetric: String(row.target_metric ?? ''),
        actualMetric: row.actual_metric ? String(row.actual_metric) : undefined,
        responsibleCommittee: String(row.responsible_committee ?? ''),
        description: String(row.description ?? ''),
        venue: row.venue ? String(row.venue) : undefined,
        isPublic: Boolean(row.is_public ?? true),
      }));
    },
  };

  const cms: CmsRepository = {
    source: 'provider',
    async loadPublished() {
      const { data, error } = await supabase
        .from('esme_content_pages')
        .select('body')
        .eq('section_key', 'website_config')
        .eq('published', true)
        .maybeSingle();
      if (error) return null;
      const body = (data as { body?: unknown } | null)?.body;
      if (!body) return null;
      const upgraded = upgradeContentDocument(body, REFERENCE_WEBSITE_CONTENT);
      return upgraded.recognized ? upgraded.doc : null;
    },
    async loadState() {
      const [pageRes, settingRes, mediaRes] = await Promise.all([
        supabase
          .from('esme_content_pages')
          .select('id, body, published')
          .eq('section_key', 'website_config')
          .maybeSingle(),
        supabase.from('esme_settings').select('value').eq('key', 'website_draft').maybeSingle(),
        supabase
          .from('esme_media')
          .select('id, storage_path, file_name, content_type, byte_size, alt_text, created_at')
          .order('created_at', { ascending: false }),
      ]);

      const pageRow = pageRes.error ? null : (pageRes.data as { id: string; body: unknown; published: boolean } | null);
      const publishedRaw = pageRow?.published ? pageRow.body : null;
      const publishedUpgraded = publishedRaw ? upgradeContentDocument(publishedRaw, REFERENCE_WEBSITE_CONTENT) : null;
      const publishedDoc = publishedUpgraded?.recognized ? publishedUpgraded.doc : null;

      const draftRaw = settingRes.error ? null : (settingRes.data as { value?: unknown } | null)?.value;
      const draftUpgraded = draftRaw ? upgradeContentDocument(draftRaw, REFERENCE_WEBSITE_CONTENT) : null;
      const draftDoc = draftUpgraded?.recognized ? draftUpgraded.doc : publishedDoc;

      let revisions: ContentRevision[] = [];
      if (pageRow?.id) {
        const revRes = await supabase
          .from('esme_content_revisions')
          .select('id, body, saved_by, saved_at, note')
          .eq('page_id', pageRow.id)
          .order('saved_at', { ascending: false })
          .limit(30);
        if (!revRes.error) {
          revisions = normalizeRevisionList(
            ((revRes.data ?? []) as Record<string, unknown>[]).map((r) => {
              const upgraded = upgradeContentDocument(r.body, REFERENCE_WEBSITE_CONTENT);
              return {
                id: String(r.id),
                savedAt: String(r.saved_at ?? ''),
                actorId: r.saved_by ? String(r.saved_by) : 'system',
                actorName: r.saved_by ? String(r.saved_by) : 'Chapter CMS',
                label: r.note ? String(r.note) : '',
                document: upgraded.recognized ? upgraded.doc : REFERENCE_WEBSITE_CONTENT,
                changes: [],
              };
            }),
          );
        }
      }

      const mediaRows = mediaRes.error ? [] : ((mediaRes.data ?? []) as Record<string, unknown>[]);
      const media = normalizeAssetList(
        mediaRows.map((m) => ({
          id: String(m.id),
          name: String(m.file_name ?? 'media'),
          src: String(m.storage_path ?? ''),
          kind: mediaKindFromMime(String(m.content_type ?? ''), String(m.file_name ?? '')),
          mime: String(m.content_type ?? 'image/png'),
          bytes: Number(m.byte_size ?? 1),
          alt: String(m.alt_text ?? ''),
          origin: 'library' as const,
          addedAt: String(m.created_at ?? new Date().toISOString()),
        })),
      );

      return { draft: draftDoc, published: publishedDoc, revisions, media };
    },
    async saveDraft(doc, actorId) {
      const { error } = await supabase.from('esme_settings').upsert(
        {
          key: 'website_draft',
          value: doc,
          updated_at: new Date().toISOString(),
          updated_by: asUuidOrNull(actorId),
        },
        { onConflict: 'key' },
      );
      if (error) throw new Error(errorMessage(error, 'Failed to save website draft.'));
    },
    async publish(published, revision, actorId) {
      const now = revision.savedAt || new Date().toISOString();
      const actorUuid = asUuidOrNull(actorId);
      const { data: page, error: pageErr } = await supabase
        .from('esme_content_pages')
        .upsert(
          {
            slug: 'website-home',
            title: 'ESME CU Chapter Website',
            section_key: 'website_config',
            body: published,
            published: true,
            published_at: now,
            published_by: actorUuid,
            updated_at: now,
            updated_by: actorUuid,
          },
          { onConflict: 'section_key' },
        )
        .select('id')
        .single();
      if (pageErr) throw new Error(errorMessage(pageErr, 'Failed to publish website content.'));

      const pageId = String((page as { id: string }).id);
      const { data: revData, error: revErr } = await supabase
        .from('esme_content_revisions')
        .insert({
          page_id: pageId,
          body: published,
          saved_by: actorUuid,
          saved_at: now,
          note: revision.label || 'Published update',
        })
        .select('id, saved_at')
        .single();
      if (revErr) throw new Error(errorMessage(revErr, 'Website published, but revision log failed.'));

      await supabase.from('esme_settings').upsert(
        {
          key: 'website_draft',
          value: published,
          updated_at: now,
          updated_by: actorUuid,
        },
        { onConflict: 'key' },
      );

      return {
        ...revision,
        id: String((revData as { id: unknown }).id),
        savedAt: String((revData as { saved_at?: unknown }).saved_at ?? now),
      };
    },
    async saveMediaAsset(asset, actorId) {
      const { data, error } = await supabase
        .from('esme_media')
        .insert({
          ...(asUuidOrNull(asset.id) ? { id: asset.id } : {}),
          storage_path: asset.src,
          file_name: asset.name,
          content_type: asset.mime,
          byte_size: Math.max(1, Math.min(26_214_400, asset.bytes || 1)),
          alt_text: asset.alt,
          is_public: true,
          uploaded_by: asUuidOrNull(actorId),
        })
        .select('id, created_at')
        .single();
      if (error) throw new Error(errorMessage(error, 'Failed to record media asset.'));
      const row = data as { id: string; created_at: string };
      return {
        ...asset,
        id: row.id,
        addedAt: row.created_at ?? asset.addedAt,
      };
    },
    async replaceMediaAsset(assetId, next) {
      const { error } = await supabase
        .from('esme_media')
        .update({
          storage_path: next.src,
          file_name: next.name,
          content_type: next.mime,
          byte_size: Math.max(1, Math.min(26_214_400, next.bytes || 1)),
          alt_text: next.alt,
        })
        .eq('id', assetId);
      if (error) throw new Error(errorMessage(error, 'Failed to replace media asset.'));
      return next;
    },
    async removeMediaAsset(assetId) {
      const { error } = await supabase.from('esme_media').delete().eq('id', assetId);
      if (error) throw new Error(errorMessage(error, 'Failed to remove media asset.'));
    },
  };

  const skills: SkillsRepository = {
    source: 'provider',
    async list() {
      const { data, error } = await supabase
        .from('esme_skill_matrix')
        .select('id, profile_id, committee_id, skill_name, level, last_assessment, assessor_id, evidence, improvement_goal');
      if (error) throw new Error(errorMessage(error, 'Failed to load skill matrix.'));
      return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        memberId: String(row.profile_id ?? ''),
        memberName: String(row.profile_id ?? ''),
        committeeId: String(row.committee_id ?? ''),
        skillName: row.skill_name as SkillMatrixEntry['skillName'],
        level: (row.level as SkillMatrixEntry['level']) ?? 'L0',
        lastAssessment: row.last_assessment ? String(row.last_assessment) : new Date().toISOString().split('T')[0],
        assessorName: row.assessor_id ? String(row.assessor_id) : 'Assessor',
        evidence: String(row.evidence ?? ''),
        improvementGoal: String(row.improvement_goal ?? ''),
      }));
    },
    async create(input, assessorId) {
      const profileUuid = asUuidOrNull(input.memberId);
      if (!profileUuid) {
        return { ...input, id: `sk_${Date.now()}` };
      }
      const { data, error } = await supabase
        .from('esme_skill_matrix')
        .upsert(
          {
            profile_id: profileUuid,
            committee_id: asUuidOrNull(input.committeeId),
            skill_name: input.skillName,
            level: input.level,
            last_assessment: input.lastAssessment || new Date().toISOString().split('T')[0],
            assessor_id: asUuidOrNull(assessorId),
            evidence: input.evidence,
            improvement_goal: input.improvementGoal,
          },
          { onConflict: 'profile_id,skill_name' },
        )
        .select('id')
        .single();
      if (error) throw new Error(errorMessage(error, 'Failed to save skill assessment.'));
      return { ...input, id: String((data as { id: string }).id) };
    },
    async update(id, updates, assessorId) {
      const rowUuid = asUuidOrNull(id);
      if (!rowUuid) return { id, ...updates } as SkillMatrixEntry;
      const payload: Record<string, unknown> = {};
      if (updates.level !== undefined) payload.level = updates.level;
      if (updates.lastAssessment !== undefined) payload.last_assessment = updates.lastAssessment;
      if (updates.evidence !== undefined) payload.evidence = updates.evidence;
      if (updates.improvementGoal !== undefined) payload.improvement_goal = updates.improvementGoal;
      if (updates.committeeId !== undefined) payload.committee_id = asUuidOrNull(updates.committeeId);
      const assessorUuid = asUuidOrNull(assessorId);
      if (assessorUuid) payload.assessor_id = assessorUuid;
      const { error } = await supabase.from('esme_skill_matrix').update(payload).eq('id', rowUuid);
      if (error) throw new Error(errorMessage(error, 'Failed to update skill assessment.'));
      return { id: rowUuid, ...updates } as SkillMatrixEntry;
    },
  };

  const kpiTargets: KpiTargetsRepository = {
    source: 'provider',
    async list() {
      const { data, error } = await supabase
        .from('esme_kpi_targets')
        .select('id, season, metric, target, actual, measured_at, measured_by, source')
        .order('season', { ascending: false });
      if (error) throw new Error(errorMessage(error, 'Failed to load KPI targets.'));
      return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        season: String(row.season ?? ''),
        metric: String(row.metric ?? ''),
        target: Number(row.target ?? 0),
        actual: row.actual === null || row.actual === undefined ? null : Number(row.actual),
        measuredAt: row.measured_at ? String(row.measured_at) : null,
        measuredBy: row.measured_by ? String(row.measured_by) : null,
        source: row.source ? String(row.source) : null,
      }));
    },
    async upsert(input, actorId) {
      const now = new Date().toISOString();
      const payload: Record<string, unknown> = {
        season: input.season.trim(),
        metric: input.metric.trim(),
        target: input.target,
        source: input.source ?? 'dashboard',
      };
      if (input.actual !== undefined) {
        payload.actual = input.actual;
        payload.measured_at = input.actual !== null ? now : null;
        payload.measured_by = input.actual !== null ? asUuidOrNull(actorId) : null;
      }
      const { data, error } = await supabase
        .from('esme_kpi_targets')
        .upsert(payload, { onConflict: 'season,metric' })
        .select('id, season, metric, target, actual, measured_at, measured_by, source')
        .single();
      if (error) throw new Error(errorMessage(error, 'Failed to save KPI target.'));
      const row = data as Record<string, unknown>;
      return {
        id: String(row.id),
        season: String(row.season),
        metric: String(row.metric),
        target: Number(row.target),
        actual: row.actual === null || row.actual === undefined ? null : Number(row.actual),
        measuredAt: row.measured_at ? String(row.measured_at) : null,
        measuredBy: row.measured_by ? String(row.measured_by) : null,
        source: row.source ? String(row.source) : null,
      };
    },
  };

  const notifications: NotificationsRepository = {
    source: 'provider',
    async list(profileId) {
      let query = supabase
        .from('esme_notifications')
        .select('id, title, message, type, link, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(200);
      const uuid = asUuidOrNull(profileId);
      if (uuid) query = query.eq('profile_id', uuid);
      const { data, error } = await query;
      if (error) throw new Error(errorMessage(error, 'Failed to load notifications.'));
      return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ''),
        message: String(row.message ?? ''),
        type: (row.type as NotificationItem['type']) ?? 'info',
        timestamp: String(row.created_at ?? '').replace('T', ' ').slice(0, 16),
        read: Boolean(row.read_at),
        link: row.link ? String(row.link) : undefined,
        delivery: 'in_app' as const,
      }));
    },
    async create(item, profileId) {
      const profileUuid = asUuidOrNull(profileId);
      if (!profileUuid) return;
      const { error } = await supabase.from('esme_notifications').insert({
        profile_id: profileUuid,
        title: item.title,
        message: item.message,
        type: item.type,
        link: item.link ?? null,
      });
      if (error) throw new Error(errorMessage(error, 'Failed to persist notification.'));
    },
    async markRead(id) {
      const rowUuid = asUuidOrNull(id);
      if (!rowUuid) return;
      const { error } = await supabase
        .from('esme_notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('id', rowUuid);
      if (error) throw new Error(errorMessage(error, 'Failed to mark notification read.'));
    },
    async clearForProfile(profileId) {
      const profileUuid = asUuidOrNull(profileId);
      if (!profileUuid) return;
      const { error } = await supabase.from('esme_notifications').delete().eq('profile_id', profileUuid);
      if (error) throw new Error(errorMessage(error, 'Failed to clear notifications.'));
    },
  };

  const audit: AuditRepository = {
    source: 'provider',
    async list(limit = 200) {
      const { data, error } = await supabase
        .from('esme_audit_log')
        .select('id, actor_id, actor_name, actor_role, action, target_type, target_id, details, recorded_at')
        .order('recorded_at', { ascending: false })
        .limit(limit);
      if (error) return [];
      return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: `aud_srv_${String(row.id)}`,
        actorId: row.actor_id ? String(row.actor_id) : 'system',
        actorName: String(row.actor_name ?? 'System'),
        actorRole: String(row.actor_role ?? 'system'),
        action: String(row.action ?? ''),
        targetType: mapAuditTargetType(String(row.target_type ?? 'system')),
        targetId: String(row.target_id ?? ''),
        details: String(row.details ?? ''),
        timestamp: String(row.recorded_at ?? '').replace('T', ' ').slice(0, 16),
      }));
    },
  };

  return {
    mode: 'provider',
    tasks,
    submissions,
    members,
    committees,
    registrations,
    messages,
    seasonEvents,
    cms,
    skills,
    kpiTargets,
    notifications,
    audit,
  };
}
