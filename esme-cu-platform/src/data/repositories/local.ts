import type { AuthAdapter } from '../../auth/types';
import { repairStoredStatus } from '../../domain/accountState';
import { normalizeCommitteeRow } from '../../domain/committees';
import { upgradeContentDocument } from '../../domain/cms';
import { mergeDirectory } from '../../domain/directory';
import { normalizeAssetList } from '../../domain/media';
import { normalizeRevisionList } from '../../domain/publishing';
import { applicationFromRecord } from '../../domain/registrationQueue';
import { readV2, writeV2 } from '../../storage/migrations';
import { REFERENCE_COMMITTEES, REFERENCE_WEBSITE_CONTENT } from '../referenceContent';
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
import type {
  AuditLogItem,
  Committee,
  KpiTarget,
  NotificationItem,
  RegistrationApplication,
  SeasonEvent,
  SkillMatrixEntry,
  Task,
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

const nowStamp = () => new Date().toISOString().replace('T', ' ').slice(0, 16);

function readStoredTasks(): Task[] {
  return readV2<Task[]>('tasks', []);
}

function readStoredSubmissions(): TaskSubmission[] {
  return readV2<TaskSubmission[]>('submissions', []);
}

function readStoredUsers(): User[] {
  return readV2<unknown[]>('userProfiles', [])
    .map((row) =>
      row && typeof row === 'object'
        ? ({ ...(row as User), status: repairStoredStatus((row as User).status) } as User)
        : null
    )
    .filter((u): u is User => Boolean(u && typeof u.id === 'string' && typeof u.email === 'string'));
}

function readStoredCommittees(): Committee[] {
  return readV2<unknown[]>('committees', REFERENCE_COMMITTEES)
    .map(normalizeCommitteeRow)
    .filter((row): row is Committee => row !== null);
}

function readStoredApplications(): RegistrationApplication[] {
  return readV2<unknown[]>('applications', []).map((row) => {
    const app = row as RegistrationApplication;
    return typeof app?.accountStatus === 'string'
      ? { ...app, accountStatus: repairStoredStatus(app.accountStatus) }
      : app;
  });
}

export function createLocalRepositories(adapter: AuthAdapter | null): RepositoryBundle {
  const tasks: TasksRepository = {
    source: 'local',
    async list() {
      return readStoredTasks();
    },
    async create(input) {
      await Promise.resolve();
      const created: Task = {
        ...input,
        id: `task_${Date.now()}`,
        createdAt: new Date().toISOString().split('T')[0],
      };
      const prev = readStoredTasks();
      writeV2('tasks', [created, ...prev]);
      return created;
    },
    async update(id, next) {
      await Promise.resolve();
      const prev = readStoredTasks();
      writeV2(
        'tasks',
        prev.map((t) => (t.id === id ? next : t))
      );
      return next;
    },
    async moveStatus(id, status) {
      await Promise.resolve();
      const prev = readStoredTasks();
      writeV2(
        'tasks',
        prev.map((t) => (t.id === id ? { ...t, status } : t))
      );
    },
    async archive(id, actorId, archivedAt, actorName) {
      await Promise.resolve();
      const prev = readStoredTasks();
      writeV2(
        'tasks',
        prev.map((t) => (t.id === id ? { ...t, archivedAt, archivedBy: actorName ?? actorId } : t))
      );
    },
    async restore(id) {
      await Promise.resolve();
      const prev = readStoredTasks();
      writeV2(
        'tasks',
        prev.map((t) => (t.id === id ? { ...t, archivedAt: undefined, archivedBy: undefined } : t))
      );
    },
    async remove(id) {
      await Promise.resolve();
      const prev = readStoredTasks();
      writeV2(
        'tasks',
        prev.filter((t) => t.id !== id)
      );
    },
  };

  const submissions: SubmissionsRepository = {
    source: 'local',
    async list() {
      return readStoredSubmissions();
    },
    async create(input) {
      await Promise.resolve();
      const prev = readStoredSubmissions();
      writeV2('submissions', [input, ...prev]);
      const prevTasks = readStoredTasks();
      writeV2(
        'tasks',
        prevTasks.map((t) => (t.id === input.taskId ? { ...t, status: 'submitted' } : t))
      );
      return input;
    },
    async startReview(submissionId, taskId) {
      await Promise.resolve();
      writeV2(
        'submissions',
        readStoredSubmissions().map((s) => (s.id === submissionId ? { ...s, status: 'under_review' } : s))
      );
      writeV2(
        'tasks',
        readStoredTasks().map((t) => (t.id === taskId ? { ...t, status: 'under_review' } : t))
      );
    },
    async review(input) {
      await Promise.resolve();
      writeV2(
        'submissions',
        readStoredSubmissions().map((s) =>
          s.id === input.submissionId
            ? {
                ...s,
                status: input.decision,
                reviewerFeedback: input.feedback,
                reviewedBy: input.reviewerName,
                reviewedAt: input.reviewedAt,
                awardedPoints: input.awardedPoints,
                reviewRubric: input.reviewRubric ?? s.reviewRubric,
                rubricPercent: input.rubricPercent ?? s.rubricPercent,
              }
            : s
        )
      );
      writeV2(
        'tasks',
        readStoredTasks().map((t) => (t.id === input.taskId ? { ...t, status: input.decision } : t))
      );
    },
  };

  const members: MembersRepository = {
    source: 'local',
    async list() {
      const cached = readStoredUsers();
      if (!adapter) return cached;
      const accounts = await adapter.listAccounts();
      const merged = mergeDirectory(cached, accounts).merged;
      writeV2('userProfiles', merged);
      return merged;
    },
    async updateProfile(id, updates) {
      const prev = readStoredUsers();
      writeV2(
        'userProfiles',
        prev.map((u) => (u.id === id ? { ...u, ...updates } : u))
      );
    },
    async setStatus(id, status) {
      if (adapter) {
        const result = await adapter.setAccountStatus(id, status);
        if (!result.ok) throw new Error(result.error.message);
      }
      writeV2(
        'userProfiles',
        readStoredUsers().map((u) => (u.id === id ? { ...u, status } : u))
      );
    },
    async assignRole(id, role) {
      if (adapter) {
        const result = await adapter.assignRole(id, role);
        if (!result.ok) throw new Error(result.error.message);
      }
      writeV2(
        'userProfiles',
        readStoredUsers().map((u) => (u.id === id ? { ...u, role } : u))
      );
    },
  };

  const committees: CommitteesRepository = {
    source: 'local',
    async list() {
      if (adapter?.listCommittees) {
        const rows = await adapter.listCommittees();
        writeV2('committees', rows);
        return rows;
      }
      return readStoredCommittees();
    },
    async create(input) {
      if (adapter?.createCommittee) {
        return adapter.createCommittee(input);
      }
      const created: Committee = {
        ...input,
        id: `comm_${Date.now()}`,
        assignments: [],
        updatedAt: nowStamp(),
      };
      const next = [...readStoredCommittees(), created].sort((a, b) => a.name.localeCompare(b.name));
      writeV2('committees', next);
      return created;
    },
    async update(id, updates, expectedUpdatedAt) {
      if (adapter?.updateCommittee) {
        return adapter.updateCommittee(id, updates, expectedUpdatedAt);
      }
      const current = readStoredCommittees();
      const target = current.find((c) => c.id === id);
      if (!target) throw new Error('That committee does not exist.');
      const updated: Committee = { ...target, ...updates, updatedAt: nowStamp() };
      writeV2(
        'committees',
        current.map((c) => (c.id === id ? updated : c))
      );
      return updated;
    },
    async archive(id) {
      if (adapter?.archiveCommittee) {
        return adapter.archiveCommittee(id);
      }
      const current = readStoredCommittees();
      const target = current.find((c) => c.id === id);
      if (!target) throw new Error('That committee does not exist.');
      const archived: Committee = { ...target, status: 'archived', updatedAt: nowStamp() };
      writeV2(
        'committees',
        current.map((c) => (c.id === id ? archived : c))
      );
      return archived;
    },
    async addAssignments(input) {
      if (adapter?.addCommitteeAssignments) {
        return adapter.addCommitteeAssignments(input);
      }
      const current = readStoredCommittees();
      const target = current.find((c) => c.id === input.committeeId);
      if (!target) throw new Error('That committee does not exist.');
      const stamp = nowStamp();
      const updated: Committee = {
        ...target,
        assignments: [
          ...target.assignments,
          ...input.profileIds.map((profileId) => ({ profileId, position: input.position, assignedAt: stamp })),
        ],
        updatedAt: stamp,
      };
      writeV2(
        'committees',
        current.map((c) => (c.id === input.committeeId ? updated : c))
      );
      return updated;
    },
    async removeAssignment(input) {
      if (adapter?.removeCommitteeAssignment) {
        return adapter.removeCommitteeAssignment(input);
      }
      const current = readStoredCommittees();
      const target = current.find((c) => c.id === input.committeeId);
      if (!target) throw new Error('That committee does not exist.');
      const updated: Committee = {
        ...target,
        assignments: target.assignments.filter(
          (a) => !(a.position === input.position && a.profileId === input.profileId)
        ),
        updatedAt: nowStamp(),
      };
      writeV2(
        'committees',
        current.map((c) => (c.id === input.committeeId ? updated : c))
      );
      return updated;
    },
  };

  const registrations: RegistrationsRepository = {
    source: 'local',
    async list(existingLocal) {
      const prev = existingLocal ?? readStoredApplications();
      if (!adapter) return prev;
      const records = await adapter.listRegistrations();
      const byRef = new Map(prev.filter((a) => a.authUserId).map((a) => [a.authUserId, a] as const));
      const visible = records.map((r) => applicationFromRecord(r, byRef.get(r.profileId ?? r.id)));
      const fromProvider = new Set(
        records.flatMap((r) => [r.profileId, r.id].filter((v): v is string => Boolean(v)))
      );
      return [...visible, ...prev.filter((a) => !a.authUserId || !fromProvider.has(a.authUserId))];
    },
    async listRecords() {
      if (!adapter) return [];
      return adapter.listRegistrations();
    },
    async submitLocal(application) {
      await Promise.resolve();
      const prev = readStoredApplications();
      writeV2('applications', [application, ...prev]);
      return application;
    },
    async decide(targetId, decision, options) {
      if (!adapter) return { ok: true };
      const result = await adapter.decideRegistration(targetId, decision, options);
      if (!result.ok) {
        return { ok: false, code: result.error.code, message: result.error.message };
      }
      return { ok: true };
    },
  };

  const messages: MessagesRepository = {
    source: 'local',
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

  const seasonEvents: SeasonEventsRepository = {
    source: 'local',
    async list() {
      return readV2<SeasonEvent[]>('seasonEvents', []);
    },
    async create(input) {
      await Promise.resolve();
      const created: SeasonEvent = { ...input, id: `evt_${Date.now()}` };
      const prev = readV2<SeasonEvent[]>('seasonEvents', []);
      writeV2('seasonEvents', [...prev, created]);
      return created;
    },
    async update(id, updates) {
      await Promise.resolve();
      const prev = readV2<SeasonEvent[]>('seasonEvents', []);
      let updatedRow: SeasonEvent | null = null;
      const nextList = prev.map((e) => {
        if (e.id === id) {
          updatedRow = { ...e, ...updates };
          return updatedRow;
        }
        return e;
      });
      writeV2('seasonEvents', nextList);
      return updatedRow ?? ({ id, ...updates } as SeasonEvent);
    },
    async remove(id) {
      await Promise.resolve();
      const prev = readV2<SeasonEvent[]>('seasonEvents', []);
      writeV2(
        'seasonEvents',
        prev.filter((e) => e.id !== id),
      );
    },
    async bulkCreate(inputs) {
      await Promise.resolve();
      const suffix = Date.now();
      const created = inputs.map((item, i) => ({ ...item, id: `evt_${suffix}_${i}` }));
      const prev = readV2<SeasonEvent[]>('seasonEvents', []);
      writeV2('seasonEvents', [...prev, ...created]);
      return created;
    },
  };

  const cms: CmsRepository = {
    source: 'local',
    async loadState() {
      const draftRaw = readV2<unknown>('websiteContent', null);
      const pubRaw = readV2<unknown>('publishedContent', null);
      const draftUpgraded = draftRaw ? upgradeContentDocument(draftRaw, REFERENCE_WEBSITE_CONTENT) : null;
      const pubUpgraded = pubRaw ? upgradeContentDocument(pubRaw, REFERENCE_WEBSITE_CONTENT) : null;
      return {
        draft: draftUpgraded?.recognized ? draftUpgraded.doc : REFERENCE_WEBSITE_CONTENT,
        published: pubUpgraded?.recognized ? pubUpgraded.doc : REFERENCE_WEBSITE_CONTENT,
        revisions: normalizeRevisionList(readV2<unknown>('contentRevisions', [])),
        media: normalizeAssetList(readV2<unknown>('mediaAssets', [])),
      };
    },
    async loadPublished() {
      const pubRaw = readV2<unknown>('publishedContent', null);
      if (!pubRaw) return REFERENCE_WEBSITE_CONTENT;
      const upgraded = upgradeContentDocument(pubRaw, REFERENCE_WEBSITE_CONTENT);
      return upgraded.recognized ? upgraded.doc : REFERENCE_WEBSITE_CONTENT;
    },
    async saveDraft(doc) {
      await Promise.resolve();
      writeV2('websiteContent', doc);
    },
    async publish(published, revision) {
      await Promise.resolve();
      writeV2('publishedContent', published);
      const prevRevs = normalizeRevisionList(readV2<unknown>('contentRevisions', []));
      writeV2('contentRevisions', [revision, ...prevRevs]);
      return revision;
    },
    async saveMediaAsset(asset) {
      await Promise.resolve();
      const prev = normalizeAssetList(readV2<unknown>('mediaAssets', []));
      writeV2('mediaAssets', [asset, ...prev]);
      return asset;
    },
    async replaceMediaAsset(assetId, next) {
      await Promise.resolve();
      const prev = normalizeAssetList(readV2<unknown>('mediaAssets', []));
      writeV2(
        'mediaAssets',
        prev.map((a) => (a.id === assetId ? next : a)),
      );
      return next;
    },
    async removeMediaAsset(assetId) {
      await Promise.resolve();
      const prev = normalizeAssetList(readV2<unknown>('mediaAssets', []));
      writeV2(
        'mediaAssets',
        prev.filter((a) => a.id !== assetId),
      );
    },
  };

  const skills: SkillsRepository = {
    source: 'local',
    async list() {
      return readV2<SkillMatrixEntry[]>('skillMatrix', []);
    },
    async create(input) {
      await Promise.resolve();
      const created: SkillMatrixEntry = { ...input, id: `sk_${Date.now()}` };
      const prev = readV2<SkillMatrixEntry[]>('skillMatrix', []);
      writeV2('skillMatrix', [...prev, created]);
      return created;
    },
    async update(id, updates) {
      await Promise.resolve();
      const prev = readV2<SkillMatrixEntry[]>('skillMatrix', []);
      let updatedRow: SkillMatrixEntry | null = null;
      const nextList = prev.map((entry) => {
        if (entry.id === id) {
          updatedRow = { ...entry, ...updates };
          return updatedRow;
        }
        return entry;
      });
      writeV2('skillMatrix', nextList);
      return updatedRow ?? ({ id, ...updates } as SkillMatrixEntry);
    },
  };

  const kpiTargets: KpiTargetsRepository = {
    source: 'local',
    async list() {
      return readV2<KpiTarget[]>('kpiTargets', []);
    },
    async upsert(input) {
      await Promise.resolve();
      const prev = readV2<KpiTarget[]>('kpiTargets', []);
      const existing = prev.find((k) => k.season === input.season && k.metric === input.metric);
      const nextRow: KpiTarget = existing
        ? {
            ...existing,
            target: input.target,
            actual: input.actual !== undefined ? input.actual : existing.actual,
            source: input.source ?? existing.source,
            measuredAt: input.actual !== undefined ? new Date().toISOString() : existing.measuredAt,
          }
        : {
            id: `kpi_${Date.now()}`,
            season: input.season,
            metric: input.metric,
            target: input.target,
            actual: input.actual ?? null,
            source: input.source ?? null,
            measuredAt: input.actual !== undefined && input.actual !== null ? new Date().toISOString() : null,
          };
      const nextList = existing ? prev.map((k) => (k.id === existing.id ? nextRow : k)) : [...prev, nextRow];
      writeV2('kpiTargets', nextList);
      return nextRow;
    },
  };

  const notifications: NotificationsRepository = {
    source: 'local',
    async list() {
      return readV2<NotificationItem[]>('notifications', []);
    },
    async create(item) {
      await Promise.resolve();
      const prev = readV2<NotificationItem[]>('notifications', []);
      writeV2('notifications', [item, ...prev].slice(0, 200));
    },
    async markRead(id) {
      await Promise.resolve();
      const prev = readV2<NotificationItem[]>('notifications', []);
      writeV2(
        'notifications',
        prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
      );
    },
    async clearForProfile() {
      await Promise.resolve();
      writeV2('notifications', []);
    },
  };

  const audit: AuditRepository = {
    source: 'local',
    async list() {
      return readV2<AuditLogItem[]>('auditLogs', []);
    },
  };

  return {
    mode: 'local',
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
