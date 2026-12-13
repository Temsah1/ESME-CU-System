import type {
  AuditLogItem,
  Committee,
  KpiTarget,
  MediaAsset,
  NotificationItem,
  RegistrationApplication,
  Role,
  SeasonEvent,
  SkillMatrixEntry,
  Task,
  TaskSubmission,
  User,
  WebsiteContentConfig,
} from '../../types';
import type { AccountStatus } from '../../domain/accountState';
import type { CommitteeInput, LeadershipPosition } from '../../domain/committees';
import type { ContentRevision } from '../../domain/publishing';
import type {
  ChatLoad,
  ChatPage,
  ChatSend,
  ContactLoad,
  DirectStart,
} from '../../chat/chatClient';
import type { RegistrationRecord } from '../../auth/types';

export type RepositorySource = 'provider' | 'local';

export interface TasksRepository {
  readonly source: RepositorySource;
  list(): Promise<Task[]>;
  create(input: Omit<Task, 'id' | 'createdAt'>, actorId: string): Promise<Task>;
  update(id: string, next: Task, actorId: string): Promise<Task>;
  moveStatus(id: string, status: Task['status']): Promise<void>;
  archive(id: string, actorId: string, archivedAt: string, actorName?: string): Promise<void>;
  restore(id: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface SubmissionsRepository {
  readonly source: RepositorySource;
  list(): Promise<TaskSubmission[]>;
  create(input: TaskSubmission): Promise<TaskSubmission>;
  startReview(submissionId: string, taskId: string): Promise<void>;
  review(input: {
    submissionId: string;
    taskId: string;
    decision: 'approved' | 'rejected' | 'revision_requested';
    feedback: string;
    awardedPoints: number;
    reviewerName: string;
    reviewedAt: string;
    reviewRubric?: TaskSubmission['reviewRubric'];
    rubricPercent?: number | null;
    idempotencyKey: string;
  }): Promise<void>;
}

export interface MembersRepository {
  readonly source: RepositorySource;
  list(): Promise<User[]>;
  updateProfile(
    id: string,
    updates: Partial<User>,
    options?: { committeeChanged?: boolean; committeeId?: string | null; subTeam?: string | null }
  ): Promise<void>;
  setStatus(id: string, status: AccountStatus): Promise<void>;
  assignRole(id: string, role: Role): Promise<void>;
}

export interface CommitteesRepository {
  readonly source: RepositorySource;
  list(): Promise<Committee[]>;
  create(input: CommitteeInput): Promise<Committee>;
  update(id: string, updates: Partial<CommitteeInput>, expectedUpdatedAt?: string): Promise<Committee>;
  archive(id: string): Promise<Committee>;
  addAssignments(input: {
    committeeId: string;
    position: LeadershipPosition;
    profileIds: string[];
    expectedUpdatedAt?: string;
  }): Promise<Committee>;
  removeAssignment(input: {
    committeeId: string;
    position: LeadershipPosition;
    profileId: string;
    expectedUpdatedAt?: string;
  }): Promise<Committee>;
}

export interface RegistrationsRepository {
  readonly source: RepositorySource;
  list(existingLocal?: RegistrationApplication[]): Promise<RegistrationApplication[]>;
  listRecords(): Promise<RegistrationRecord[]>;
  submitLocal(application: RegistrationApplication): Promise<RegistrationApplication>;
  decide(
    targetId: string,
    decision: 'approve' | 'reject',
    options?: { reason?: string; committeeId?: string }
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }>;
}

export interface MessagesRepository {
  readonly source: RepositorySource;
  open(): Promise<ChatLoad>;
  listConversations(): Promise<ChatLoad>;
  listContacts(): Promise<ContactLoad>;
  startDirect(profileId: string): Promise<DirectStart>;
  loadPage(conversationId: string, before: string | null, limit?: number): Promise<ChatPage>;
  send(conversationId: string, body: string): Promise<ChatSend>;
  markRead(conversationId: string): Promise<string | null>;
  subscribe(onInsert: () => void): () => void;
}

export interface SeasonEventsRepository {
  readonly source: RepositorySource;
  list(): Promise<SeasonEvent[]>;
  create(input: Omit<SeasonEvent, 'id'>): Promise<SeasonEvent>;
  update(id: string, updates: Partial<SeasonEvent>): Promise<SeasonEvent>;
  remove(id: string): Promise<void>;
  bulkCreate(inputs: Omit<SeasonEvent, 'id'>[]): Promise<SeasonEvent[]>;
}

export interface CmsPersistedState {
  draft: WebsiteContentConfig | null;
  published: WebsiteContentConfig | null;
  revisions: ContentRevision[];
  media: MediaAsset[];
}

export interface CmsRepository {
  readonly source: RepositorySource;
  loadState(): Promise<CmsPersistedState>;
  loadPublished(): Promise<WebsiteContentConfig | null>;
  saveDraft(doc: WebsiteContentConfig, actorId?: string): Promise<void>;
  publish(published: WebsiteContentConfig, revision: ContentRevision, actorId: string): Promise<ContentRevision>;
  saveMediaAsset(asset: MediaAsset, actorId?: string): Promise<MediaAsset>;
  replaceMediaAsset(assetId: string, next: MediaAsset): Promise<MediaAsset>;
  removeMediaAsset(assetId: string): Promise<void>;
}

export interface SkillsRepository {
  readonly source: RepositorySource;
  list(): Promise<SkillMatrixEntry[]>;
  create(input: Omit<SkillMatrixEntry, 'id'>, assessorId?: string): Promise<SkillMatrixEntry>;
  update(id: string, updates: Partial<SkillMatrixEntry>, assessorId?: string): Promise<SkillMatrixEntry>;
}

export interface KpiTargetsRepository {
  readonly source: RepositorySource;
  list(): Promise<KpiTarget[]>;
  upsert(
    input: { season: string; metric: string; target: number; actual?: number | null; source?: string | null },
    actorId?: string,
  ): Promise<KpiTarget>;
}

export interface NotificationsRepository {
  readonly source: RepositorySource;
  list(profileId?: string): Promise<NotificationItem[]>;
  create(item: NotificationItem, profileId: string): Promise<void>;
  markRead(id: string): Promise<void>;
  clearForProfile(profileId: string): Promise<void>;
}

export interface AuditRepository {
  readonly source: RepositorySource;
  list(limit?: number): Promise<AuditLogItem[]>;
}

export interface RepositoryBundle {
  readonly mode: RepositorySource;
  tasks: TasksRepository;
  submissions: SubmissionsRepository;
  members: MembersRepository;
  committees: CommitteesRepository;
  registrations: RegistrationsRepository;
  messages: MessagesRepository;
  seasonEvents: SeasonEventsRepository;
  cms: CmsRepository;
  skills: SkillsRepository;
  kpiTargets: KpiTargetsRepository;
  notifications: NotificationsRepository;
  audit: AuditRepository;
}
