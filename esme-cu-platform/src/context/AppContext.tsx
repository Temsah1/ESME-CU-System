import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  User,
  Committee,
  Task,
  TaskSubmission,
  ScoreLedgerEntry,
  RegistrationApplication,
  RegistrationFieldConfig,
  SeasonEvent,
  SkillMatrixEntry,
  SkillRequirement,
  TrainingCourse,
  CourseCompletion,
  DevelopmentGoal,
  DevelopmentFeedback,
  AuditLogItem,
  NotificationItem,
  WebsiteContentConfig,
  MediaAsset,
  KpiTarget,
} from '../types';
import { EnsureQueryClientProvider, QUERY_KEYS } from '../data/queryClient';
import { createRepositories, subscribeToOperationalRealtime } from '../data/repositories';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  REFERENCE_COMMITTEES,
  REFERENCE_FORM_FIELDS,
  REFERENCE_WEBSITE_CONTENT,
} from '../data/referenceContent';
import { readV2, runStorageMigrations, storageVersion, writeV2, type MigrationReport } from '../storage/migrations';
import { useAuth } from '../auth/AuthProvider';
import {
  CapabilityError,
  canActOn,
  hasCapability,
  isPrimaryAdmin,
  scopeFor,
  type Capability,
  type Role,
} from '../domain/roles';
import type { AccountStatus } from '../domain/accountState';
import { repairStoredStatus } from '../domain/accountState';
import { applicationFromRecord, decisionTargetOf } from '../domain/registrationQueue';
import { assertTaskMove, canMoveSubmission, checkRevisionFeedback, checkReview, rubricFor, scoreRubric } from '../domain/workflow';
import { useTasksFeature } from '../features/tasks/hooks/useTasksFeature';
import { useMembersFeature, type MembersActionCallbacks } from '../features/members/hooks/useMembersFeature';
import { normalizeStoredUsers } from '../features/members/domain/memberHelpers';
import { useSeasonPlannerFeature } from '../features/season-planner/hooks/useSeasonPlannerFeature';
import { useCmsFeature } from '../features/cms/hooks/useCmsFeature';
import { useSkillsFeature } from '../features/skills/hooks/useSkillsFeature';
import { useKpiFeature } from '../features/kpi/hooks/useKpiFeature';
import { useAuditFeature } from '../features/audit/hooks/useAuditFeature';
import { useNotificationsFeature } from '../features/notifications/hooks/useNotificationsFeature';
import {
  METRIC_DEFINITIONS,
  decideAppeal,
  validateAppeal,
  type AppealStatus,
  type MetricId,
  type ScoreAppeal,
} from '../domain/metrics';
import {
  DEFAULT_ACTION_PREFS,
  type ActionItem,
  type ActionPrefs,
  type EmittedKey,
} from '../domain/actions';
import { useEmailPipeline, type EmailPipeline } from '../email/useEmailPipeline';
import { shouldSendLoginAlert, type EmailPayload } from '../domain/email';
import {
  DEFAULT_REWARD_POLICY,
  applyReversal,
  entriesInPeriod,
  escalationRecipients,
  findByIdempotencyKey,
  validatePolicyEdit,
  validateRewardAction,
  RewardRefusedError,
  type RewardEntry,
  type RewardPolicy,
  type WarningSeverity,
} from '../domain/rewards';
import { type TestAccountReport } from '../domain/testAccounts';
import { upgradeContentDocument } from '../domain/cms';
import {
  normalizeRevisionList,
  type ContentRevision,
} from '../domain/publishing';
import {
  normalizeAssetList,
  type UploadInput,
} from '../domain/media';
import {
  CommitteeOperationProblem,
  CommitteeValidationProblem,
  LEADERSHIP_AUDIT_PREFIX,
  POSITION_LABELS,
  isStaleWrite,
  leaderAccounts,
  normalizeCommitteeRow,
  normalizeDraft,
  validateCommitteeDraft,
  validateLeadershipAssignment,
  type CommitteeActor,
  type CommitteeInput,
  type LeadershipPosition,
} from '../domain/committees';
import {
  buildSeasonSnapshot,
  rollupObjective,
  type ChapterSeason,
  type KeyResult,
  type Objective,
  type ObjectiveRollup,
  type OkrData,
} from '../domain/seasons';

/**
 * Operational collections start EMPTY.
 *
 * There is no fallback array of fictional members, tasks, submissions, scores,
 * applications, skill assessments, notifications or audit events in this file.
 * A fresh install renders empty states; real records arrive through the
 * authenticated backend once it is configured.
 */
const EMPTY_USERS: User[] = [];
const EMPTY_TASKS: Task[] = [];
const EMPTY_SUBMISSIONS: TaskSubmission[] = [];
const EMPTY_LEDGER: ScoreLedgerEntry[] = [];
const EMPTY_REWARDS: RewardEntry[] = [];
const EMPTY_APPLICATIONS: RegistrationApplication[] = [];
const EMPTY_SEASONS: ChapterSeason[] = [];
const EMPTY_OBJECTIVES: Objective[] = [];
const EMPTY_KEY_RESULTS: KeyResult[] = [];
const EMPTY_SEASON_EVENTS: SeasonEvent[] = [];
const EMPTY_NOTIFICATIONS: NotificationItem[] = [];
const EMPTY_AUDIT: AuditLogItem[] = [];
const EMPTY_KPI_TARGETS: KpiTarget[] = [];
const EMPTY_SKILLS: SkillMatrixEntry[] = [];
const EMPTY_REQUIREMENTS: SkillRequirement[] = [];
const EMPTY_COURSES: TrainingCourse[] = [];
const EMPTY_COMPLETIONS: CourseCompletion[] = [];
const EMPTY_GOALS: DevelopmentGoal[] = [];
const EMPTY_FEEDBACK: DevelopmentFeedback[] = [];

export { CapabilityError };

/**
 * A stored reward row is dropped unless it carries the parts that make it accountable — who did
 * it, to whom, and the key that keeps a retry from writing a second copy. Repairing a partial row
 * with defaults would invent an actor, which is exactly what a ledger must never do.
 */
function asRewardEntries(rows: unknown): RewardEntry[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (row): row is RewardEntry =>
      !!row &&
      typeof (row as RewardEntry).id === 'string' &&
      typeof (row as RewardEntry).idempotencyKey === 'string' &&
      typeof (row as RewardEntry).actorId === 'string' &&
      typeof (row as RewardEntry).targetId === 'string' &&
      ((row as RewardEntry).kind === 'bonus' || (row as RewardEntry).kind === 'warning') &&
      ((row as RewardEntry).status === 'active' || (row as RewardEntry).status === 'reversed')
  );
}

/** An older or partial policy row keeps the defaults it does not override. */
function asRewardPolicy(stored: unknown): RewardPolicy {
  const row = (stored && typeof stored === 'object' ? stored : {}) as Partial<RewardPolicy>;
  return {
    ...DEFAULT_REWARD_POLICY,
    ...row,
    canAwardBonus: Array.isArray(row.canAwardBonus) ? row.canAwardBonus : DEFAULT_REWARD_POLICY.canAwardBonus,
    canIssueWarning: Array.isArray(row.canIssueWarning) ? row.canIssueWarning : DEFAULT_REWARD_POLICY.canIssueWarning,
    notifyRolesOnEscalation: Array.isArray(row.notifyRolesOnEscalation)
      ? row.notifyRolesOnEscalation
      : DEFAULT_REWARD_POLICY.notifyRolesOnEscalation,
  };
}

interface AppContextType {
  /** Signed-in actor, derived from the provider session. Null while signed out. */
  currentUser: User | null;
  authStatus: ReturnType<typeof useAuth>['status'];
  can: (capability: Capability, target?: { id?: string; committeeId?: string }) => boolean;

  users: User[];
  /** Where the directory came from, so a screen can say so out loud instead of implying a server. */
  directory: { from: 'provider' | 'local'; error: string | null; accounts: number };
  refreshDirectory: () => Promise<void>;
  addUser: (
    user: Omit<User, 'id' | 'totalPoints' | 'approvedTasksCount' | 'joinedDate' | 'lastActive' | 'status'>
  ) => Promise<void>;
  updateUser: (id: string, updates: Partial<User>) => void;
  setAccountStatus: (id: string, status: AccountStatus) => Promise<void>;
  assignRole: (id: string, role: Role) => Promise<void>;
  deleteUser: (id: string) => void;
  /**
   * The three seeded testers. Seeding needs `users.create`, removal needs `users.delete`, and the
   * adapter refuses both outside a development environment whatever this screen says.
   */
  seedTestAccounts: () => Promise<TestAccountReport>;
  removeTestAccounts: () => Promise<TestAccountReport>;

  committees: Committee[];
  /** Reads the committee rows and every leadership assignment back from the database. */
  refreshCommittees: () => Promise<void>;
  /** Where the committee list came from, so a screen can say so instead of implying a server. */
  committeeSource: { from: 'provider' | 'local'; error: string | null };
  /** Every committee write returns the stored row so the caller keeps the current stamp. */
  addCommittee: (committee: CommitteeInput) => Promise<Committee>;
  updateCommittee: (id: string, updates: Partial<Committee>, expected?: { updatedAt?: string }) => Promise<Committee>;
  archiveCommittee: (id: string) => Promise<void>;
  /**
   * Appoints any number of people to one position in one write. Each person becomes a row, so
   * an existing assignment is never rewritten by adding another.
   */
  addCommitteeAssignments: (input: {
    committeeId: string;
    position: LeadershipPosition;
    profileIds: string[];
    expectedUpdatedAt?: string;
  }) => Promise<Committee>;
  /** Removes one person from one position and leaves every other assignment untouched. */
  removeCommitteeAssignment: (input: {
    committeeId: string;
    position: LeadershipPosition;
    profileId: string;
    expectedUpdatedAt?: string;
  }) => Promise<Committee>;

  tasks: Task[];
  addTask: (task: Omit<Task, 'id' | 'createdAt'>) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  /**
   * Soft delete. Deletion is preferred over a hard delete because a task row is the parent of
   * submissions (cascaded) and the reference a ledger row keeps for its points; archiving hides
   * the task from the board and keeps all of it.
   */
  archiveTask: (id: string) => void;
  restoreTask: (id: string) => void;
  /** Hard delete, refused once the task has submissions or score history. */
  deleteTask: (id: string) => void;
  /** Assignee-driven lifecycle moves; everything else comes from filing or reviewing. */
  moveTask: (id: string, to: Task['status']) => void;
  /** Board-side review moves. Approval is not one of them — see the review centre. */
  reviewTask: (id: string, to: 'under_review' | 'revision_requested' | 'rejected', feedback?: string) => void;

  submissions: TaskSubmission[];
  addSubmission: (submission: Omit<TaskSubmission, 'id' | 'submittedAt' | 'version' | 'status'>) => void;
  reviewSubmission: (
    submissionId: string,
    decision: 'approved' | 'rejected' | 'revision_requested',
    feedback: string,
    awardedPoints?: number,
    rubricMarks?: Record<string, 0 | 1 | 2 | null | undefined>
  ) => void;
  /** The UNDER_REVIEW step of the delivery lifecycle: claims the row without deciding it. */
  startSubmissionReview: (submissionId: string) => void;

  scoreLedger: ScoreLedgerEntry[];
  addManualPointAdjustment: (memberId: string, points: number, reason: string) => void;

  /**
   * Spec G part 5. Bonuses and warnings are one append-only ledger: an entry is never edited and
   * never deleted, a correction is a second entry that points at the first, and the same action
   * submitted twice lands on one record through its idempotency key.
   */
  rewardEntries: RewardEntry[];
  rewardPolicy: RewardPolicy;
  /** `idempotencyKey` is minted when the form opens, so a retried submit cannot write twice. */
  awardBonus: (input: { targetId: string; points: number; reason: string; evidenceUrl?: string; idempotencyKey: string }) => Promise<RewardEntry>;
  issueWarning: (input: { targetId: string; severity: WarningSeverity; reason: string; evidenceUrl?: string; idempotencyKey: string }) => Promise<RewardEntry>;
  reverseRewardEntry: (entryId: string, reason: string) => Promise<RewardEntry>;
  /** Reading a warning back, by its own target. Marks receipt; changes nothing about the entry. */
  acknowledgeWarning: (entryId: string) => Promise<void>;
  updateRewardPolicy: (patch: Partial<RewardPolicy>) => RewardPolicy;

  scoreAppeals: ScoreAppeal[];
  /** A member disputes a figure. Nothing here changes a score — it opens a record for an officer. */
  fileScoreAppeal: (input: { metric: MetricId; periodLabel: string; reason: string }) => void;
  decideScoreAppeal: (id: string, status: Exclude<AppealStatus, 'open'>, note: string) => void;

  applications: RegistrationApplication[];
  /** Where the queue was read from, so the board can say so out loud. */
  registrationQueue: { from: 'provider' | 'local'; error: string | null };
  refreshRegistrationQueue: () => Promise<void>;
  submitApplication: (application: Omit<RegistrationApplication, 'id' | 'appliedDate' | 'status'>) => void;
  updateApplicationStatus: (
    id: string,
    status: RegistrationApplication['status'],
    notes?: string,
    committeeId?: string
  ) => Promise<void>;

  formFields: RegistrationFieldConfig[];
  updateFormFields: (fields: RegistrationFieldConfig[]) => void;

  seasonEvents: SeasonEvent[];
  addSeasonEvent: (event: Omit<SeasonEvent, 'id'>) => void;
  updateSeasonEvent: (id: string, updates: Partial<SeasonEvent>) => void;
  deleteSeasonEvent: (id: string) => void;
  /** Copies the transcribed vision-document milestones in as drafts. Returns how many were new. */
  loadReferenceSeasonPlan: () => number;

  skillMatrix: SkillMatrixEntry[];
  updateMemberSkill: (id: string, updates: Partial<SkillMatrixEntry>) => void;
  addMemberSkill: (entry: Omit<SkillMatrixEntry, 'id'>) => void;

  /** Spec B: development records. Levels come from evidence, never from activity. */
  skillRequirements: SkillRequirement[];
  addSkillRequirement: (entry: Omit<SkillRequirement, 'id'>) => void;
  courses: TrainingCourse[];
  addCourse: (entry: Omit<TrainingCourse, 'id'>) => void;
  courseCompletions: CourseCompletion[];
  recordCourseCompletion: (entry: Omit<CourseCompletion, 'id' | 'recordedBy'>) => void;
  developmentGoals: DevelopmentGoal[];
  addDevelopmentGoal: (entry: Omit<DevelopmentGoal, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'ownerName'>) => void;
  updateDevelopmentGoal: (id: string, updates: Partial<Pick<DevelopmentGoal, 'status' | 'note' | 'dueDate' | 'toLevel'>>) => void;
  developmentFeedback: DevelopmentFeedback[];
  addDevelopmentFeedback: (
    entry: Omit<DevelopmentFeedback, 'id' | 'at' | 'authorId' | 'authorName' | 'authorRole'>
  ) => void;

  /** Spec E/F: dated seasons, and objectives measured against records inside one. */
  seasons: ChapterSeason[];
  addSeason: (entry: Omit<ChapterSeason, 'id' | 'createdAt' | 'snapshot' | 'closedAt'>) => void;
  updateSeason: (id: string, updates: Partial<Pick<ChapterSeason, 'label' | 'theme' | 'handover' | 'startDate' | 'endDate' | 'status'>>) => void;
  /** Freezes the season's own figures. Nothing is recalculated or invented afterwards. */
  closeSeason: (id: string) => void;
  objectives: Objective[];
  addObjective: (entry: Omit<Objective, 'id' | 'createdAt' | 'updatedAt' | 'ownerName'>) => void;
  deleteObjective: (id: string) => void;
  keyResults: KeyResult[];
  addKeyResult: (entry: Omit<KeyResult, 'id'>) => void;
  deleteKeyResult: (id: string) => void;
  /** Deterministic rollups for one season, straight from the records as they stand now. */
  objectiveRollups: (seasonId: string) => ObjectiveRollup[];

  kpiTargets: KpiTarget[];
  upsertKpiTarget: (input: { season: string; metric: string; target: number; actual?: number | null; source?: string | null }) => void;

  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
  clearAllNotifications: () => void;

  /** Outbound mail for this device: the sender actually configured, the queue and its real receipts. */
  email: EmailPipeline;

  /** Reminder settings this account owns: which kinds to hear about and how early. */
  actionPrefs: ActionPrefs;
  setActionPrefs: (prefs: ActionPrefs) => void;
  /** The pending work this account can see, rebuilt from records on every call. */
  actionQueue: () => ActionItem[];
  /** Raises one notification per queue item never raised before. Never sends anything. */
  runActionSweep: () => { emitted: number; suppressed: string[] };

  auditLogs: AuditLogItem[];
  logAction: (action: string, targetType: AuditLogItem['targetType'], targetId: string, details: string) => void;

  websiteContent: WebsiteContentConfig;
  updateWebsiteContent: (updates: Partial<WebsiteContentConfig>) => void;
  /** The document the public page renders, kept apart from the draft an operator is editing. */
  publishedContent: WebsiteContentConfig;
  contentRevisions: ContentRevision[];
  /** Field paths the draft changed against the live page; empty means nothing is waiting to publish. */
  unpublishedChanges: string[];
  publishWebsiteContent: (label?: string) => { revision: ContentRevision; notes: string[]; unresolvedSlots: string[] };
  discardWebsiteDraft: () => { discarded: number };
  restoreContentRevision: (revisionId: string) => { revision: ContentRevision; notes: string[]; unresolvedSlots: string[] };
  /** Bundled pictures plus this device's uploads, in the order a picker lists them. */
  mediaLibrary: MediaAsset[];
  addMediaAsset: (input: UploadInput, details: { id: string; src: string; addedAt?: string }) => MediaAsset;
  replaceMediaAsset: (assetId: string, input: UploadInput, src: string) => MediaAsset;
  deleteMediaAsset: (assetId: string) => void;
  setImageSlot: (slotId: string, assetId: string | null) => void;

  theme: 'light' | 'dark' | 'system';
  resolvedTheme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;

  resetLocalCache: () => void;
  exportDataJSON: () => string;
  importDataJSON: (jsonStr: string) => boolean;
  storageVersion: string;
  storageMigration: MigrationReport;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 16);

/**
 * A per-browser id and the last sign-in alert sent to this account from it. "Known device" here
 * means this machine, which is what the person can actually judge when they read the alert.
 */
const DEVICE_TOKEN_KEY = 'ESME_CU_DEVICE_TOKEN_V1';
const LOGIN_ALERT_PREFIX = 'ESME_CU_LOGIN_ALERT_V1:';
const LOGIN_ALERT_WINDOW_HOURS = 12;

function deviceToken(): string {
  try {
    const existing = localStorage.getItem(DEVICE_TOKEN_KEY);
    if (existing) return existing;
    const created = `dev_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_TOKEN_KEY, created);
    return created;
  } catch {
    return 'dev_unknown';
  }
}

/**
 * Links an emailed recipient can open. The workspace is one screen that switches its own view,
 * so a deep link names the record in the query rather than pretending to be a route.
 */
const appRoot = () => `${window.location.origin}${window.location.pathname}`;
const recordUrl = (kind: 'task' | 'application', id: string) => `${appRoot()}?open=${kind}:${encodeURIComponent(id)}`;

// One-shot V1 -> V2 -> V3 cleanup, run while this module loads so it precedes the first
// collection read. Idempotent: it writes a version key and returns early once present.
const storageMigration = runStorageMigrations();

/**
 * Reads the cached committee list through the same normalizer the migration uses, so a row
 * written by an older build cannot hand the UI a leader name that the account no longer holds.
 */
function readStoredCommittees(): Committee[] {
  return readV2<unknown[]>('committees', REFERENCE_COMMITTEES)
    .map(normalizeCommitteeRow)
    .filter((row): row is Committee => row !== null);
}

/**
 * The queue keeps a copy of the provider's status beside the stage shown to the board, so a row
 * cached before the verification stage was removed is repaired the same way the directory does.
 */
function readStoredApplications(): RegistrationApplication[] {
  return readV2<unknown[]>('applications', EMPTY_APPLICATIONS).map((row) => {
    const app = row as RegistrationApplication;
    return typeof app?.accountStatus === 'string'
      ? { ...app, accountStatus: repairStoredStatus(app.accountStatus) }
      : app;
  });
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <EnsureQueryClientProvider>
    <AppProviderInner>{children}</AppProviderInner>
  </EnsureQueryClientProvider>
);

const AppProviderInner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const auth = useAuth();
  const identity = auth.identity;
  const queryClient = useQueryClient();
  const repositories = useMemo(() => createRepositories(auth.adapter), [auth.adapter]);

  const [theme, setThemeState] = useState<'light' | 'dark' | 'system'>(() =>
    readV2<'light' | 'dark' | 'system'>('theme', 'system')
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? (systemPrefersDark ? 'dark' : 'light') : theme;

  const [committees, setCommittees] = useState<Committee[]>(readStoredCommittees);
  const readInitialUsers = useCallback(() => normalizeStoredUsers(readV2<unknown[]>('userProfiles', [])), []);
  const persistLocalUsers = useCallback((nextUsers: User[]) => writeV2('userProfiles', nextUsers), []);
  const memberCallbacksRef = useRef<MembersActionCallbacks | null>(null);
  const {
    users,
    setUsers,
    directoryState,
    refreshDirectory,
    addUser,
    updateUser,
    setAccountStatus,
    assignRole,
    deleteUser,
    seedTestAccounts,
    removeTestAccounts,
  } = useMembersFeature({
    adapter: auth.adapter,
    identity,
    repositories,
    queryClient,
    committees,
    setCommittees,
    readInitial: readInitialUsers,
    persistLocal: persistLocalUsers,
    callbacksRef: memberCallbacksRef,
  });
  const [committeeSource, setCommitteeSource] = useState<{ from: 'provider' | 'local'; error: string | null }>({
    from: 'local',
    error: null,
  });
  const [submissions, setSubmissions] = useState<TaskSubmission[]>(() => readV2('submissions', EMPTY_SUBMISSIONS));
  const [scoreLedger, setScoreLedger] = useState<ScoreLedgerEntry[]>(() => readV2('scoreLedger', EMPTY_LEDGER));
  const [rewardEntries, setRewardEntries] = useState<RewardEntry[]>(() => asRewardEntries(readV2('rewardEntries', EMPTY_REWARDS)));
  const [rewardPolicy, setRewardPolicy] = useState<RewardPolicy>(() => asRewardPolicy(readV2('rewardPolicy', DEFAULT_REWARD_POLICY)));
  const [applications, setApplications] = useState<RegistrationApplication[]>(readStoredApplications);
  const [queueSource, setQueueSource] = useState<'provider' | 'local'>('local');
  const [queueError, setQueueError] = useState<string | null>(null);
  const [formFields, setFormFields] = useState<RegistrationFieldConfig[]>(() =>
    readV2('formFields', REFERENCE_FORM_FIELDS)
  );
  const [scoreAppeals, setScoreAppeals] = useState<ScoreAppeal[]>(() => readV2('scoreAppeals', []));
  const [seasons, setSeasons] = useState<ChapterSeason[]>(() => readV2('seasons', EMPTY_SEASONS));
  const [objectives, setObjectives] = useState<Objective[]>(() => readV2('objectives', EMPTY_OBJECTIVES));
  const [keyResults, setKeyResults] = useState<KeyResult[]>(() => readV2('keyResults', EMPTY_KEY_RESULTS));

  // Reference content is cached locally; the CMS publish path is what makes it authoritative.
  useEffect(() => {
    if (repositories.mode === 'local') writeV2('committees', committees);
  }, [committees, repositories.mode]);
  useEffect(() => writeV2('formFields', formFields), [formFields]);
  useEffect(() => writeV2('theme', theme), [theme]);
  // Operational records must survive a reload. Work assigned yesterday, a submission reviewed
  // yesterday and a score recorded yesterday are not drafts to be lost on refresh — and a
  // queue that empties itself looks exactly like work nobody did.
  useEffect(() => {
    if (repositories.mode === 'local') writeV2('submissions', submissions);
  }, [submissions, repositories.mode]);
  useEffect(() => writeV2('scoreLedger', scoreLedger), [scoreLedger]);
  // A recognition or a warning that vanishes on reload was never a record. The ledger and the
  // policy that limits it both have to outlive the tab.
  useEffect(() => writeV2('rewardEntries', rewardEntries), [rewardEntries]);
  useEffect(() => writeV2('rewardPolicy', rewardPolicy), [rewardPolicy]);
  useEffect(() => {
    if (repositories.mode === 'local') writeV2('applications', applications);
  }, [applications, repositories.mode]);
  // A dispute lodged yesterday must still be answerable tomorrow.
  useEffect(() => writeV2('scoreAppeals', scoreAppeals), [scoreAppeals]);
  // A season is a promise made on a date; the objectives written against it must outlive the tab.
  useEffect(() => writeV2('seasons', seasons), [seasons]);
  useEffect(() => writeV2('objectives', objectives), [objectives]);
  useEffect(() => writeV2('keyResults', keyResults), [keyResults]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Theme applies to <html>, so the public site, dashboard, dialogs and charts all follow it.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  // TanStack Query synchronization for repository-backed operational collections when Supabase is active.
  const providerActive = repositories.mode === 'provider' && Boolean(identity);
  const submissionsQuery = useQuery({
    queryKey: QUERY_KEYS.submissions,
    queryFn: () => repositories.submissions.list(),
    enabled: providerActive,
  });

  useEffect(() => {
    if (providerActive && submissionsQuery.data) {
      setSubmissions(submissionsQuery.data);
    }
  }, [providerActive, submissionsQuery.data]);

  useEffect(() => {
    if (!providerActive) return;
    return subscribeToOperationalRealtime(getSupabaseClient(), {
      onTasksChange: () => {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.tasks });
      },
      onSubmissionsChange: () => {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.submissions });
      },
      onRegistrationsChange: () => {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.registrations });
      },
      onChatInsert: () => {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.chatConversations });
      },
      onSeasonEventsChange: () => {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.seasonEvents });
      },
      onNotificationsChange: () => {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.notifications });
      },
    });
  }, [providerActive, queryClient]);

  const currentUser = useMemo<User | null>(() => {
    if (!identity) return null;
    const profile = users.find((u) => u.id === identity.id);
    return {
      id: identity.id,
      name: identity.displayName,
      email: identity.email,
      username: identity.username,
      role: identity.role,
      status: identity.status,
      committeeId: identity.committeeId,
      subTeam: profile?.subTeam,
      academicYear: profile?.academicYear,
      department: profile?.department,
      studentId: profile?.studentId,
      phone: profile?.phone,
      avatar: profile?.avatar,
      totalPoints: profile?.totalPoints ?? 0,
      approvedTasksCount: profile?.approvedTasksCount ?? 0,
      joinedDate: profile?.joinedDate ?? '—',
      lastActive: profile?.lastActive ?? 'Just now',
    } as User;
  }, [identity, users]);

  const can = (capability: Capability, target?: { id?: string; committeeId?: string }) => {
    if (!currentUser) return false;
    if (!hasCapability(currentUser.role, capability)) return false;
    return canActOn(currentUser, capability, target ?? {});
  };

  const guard = (capability: Capability, target?: { id?: string; committeeId?: string }) => {
    if (!can(capability, target)) throw new CapabilityError(capability);
  };

  const readInitialAuditLogs = useCallback(() => readV2('auditLogs', EMPTY_AUDIT), []);
  const persistLocalAuditLogs = useCallback((logs: AuditLogItem[]) => writeV2('auditLogs', logs), []);
  const { auditLogs, setAuditLogs, logAction, logRefusal } = useAuditFeature({
    repositories,
    providerActive,
    currentUser,
    readInitial: readInitialAuditLogs,
    persistLocal: persistLocalAuditLogs,
    stamp,
  });

  const email = useEmailPipeline(currentUser?.id, auth.adapter);
  const pushNotificationRef = useRef<
    ((input: { title: string; message: string; type: NotificationItem['type']; link?: string; recipientId?: string }) => void) | null
  >(null);

  /**
   * The three faces of one event: the in-app notice, the email request and the audit line. They
   * are written together so an event cannot show up in one and be missing from the others.
   *
   * With the Supabase adapter configured, the browser stops at the notice. The database trigger on
   * the authoritative write enqueues that message, and a browser request beside it would be a
   * second email to the same person for the same record.
   */
  const announce = (input: {
    payload: EmailPayload;
    recipientId: string;
    recipientName: string;
    recipientEmail?: string;
    /** The record this message reports on. Two calls with the same record are one email. */
    ref: string;
    title: string;
    message: string;
    type: NotificationItem['type'];
    link?: string;
  }): { emailed: boolean; outcome: string } => {
    pushNotificationRef.current?.({
      title: input.title,
      message: input.message,
      type: input.type,
      link: input.link,
      recipientId: input.recipientId,
    });

    if (auth.adapter?.kind === 'supabase') {
      logAction('Recorded Member Event', 'system', input.ref, `${input.payload.event} for ${input.recipientName} — queued by the server on the same write`);
      return { emailed: false, outcome: 'server' };
    }
    if (!input.recipientEmail) {
      logAction('Recorded Member Event', 'system', input.ref, `${input.payload.event} for ${input.recipientName} — no email address on the record, so nothing was queued`);
      return { emailed: false, outcome: 'no-address' };
    }

    const result = email.notify({
      payload: input.payload,
      recipientId: input.recipientId,
      to: input.recipientEmail,
      ref: input.ref,
    });
    const outcome = result.queued ? 'queued' : result.reason;
    logAction(
      'Queued Member Email',
      'system',
      input.ref,
      `${input.payload.event} for ${input.recipientName} — ${outcome}`
    );
    return { emailed: result.queued, outcome };
  };

  /** One notice per person added to a task, keyed by task and member so an edit cannot resend. */
  const announceTaskAssignment = (task: Task, memberIds: string[]) => {
    const assigned = memberIds
      .map((memberId) => users.find((u) => u.id === memberId))
      .filter((u): u is User => Boolean(u));
    const memberNames = assigned.map((u) => u.name).join(', ');
    for (const member of assigned) {
      announce({
        payload: {
          event: 'task_assigned',
          fullName: member.name,
          taskTitle: task.title,
          deadline: task.deadline,
          points: task.points,
          taskUrl: recordUrl('task', task.id),
          leaderName: currentUser?.name ?? 'the chapter',
        },
        recipientId: member.id,
        recipientName: member.name,
        recipientEmail: member.email,
        ref: `${task.id}:${member.id}`,
        title: 'Task assigned',
        message: `${member.name} was sent "${task.title}", due ${task.deadline}.`,
        type: 'info',
        link: 'tasks',
      });
    }

    // A Head's assignment is visible to every Director of the committee, however many hold the
    // position. Nobody is mailed about their own action, so the actor is skipped.
    if (currentUser?.role !== 'head') return;
    const committee = committees.find((c) => c.id === task.committeeId);
    if (!committee) return;
    for (const { account: director } of leaderAccounts(committee, 'director', users)) {
      if (!director || director.id === currentUser.id) continue;
      announce({
        payload: {
          event: 'task_assigned_to_team',
          supervisorName: director.name,
          assigneeName: memberNames,
          taskTitle: task.title,
          deadline: task.deadline,
          leaderName: currentUser.name,
          taskUrl: recordUrl('task', task.id),
        },
        recipientId: director.id,
        recipientName: director.name,
        recipientEmail: director.email,
        ref: `${task.id}:supervisor:${director.id}`,
        title: 'Task assigned in your committee',
        message: `${currentUser.name} assigned "${task.title}" to ${memberNames}, due ${task.deadline}.`,
        type: 'info',
        link: 'tasks',
      });
    }
  };

  // One sign-in alert per account per device per window. Reloading an existing session is not a
  // new sign-in, so the timestamp this writes is what keeps the alert honest.
  const announceRef = useRef(announce);
  const adapterRef = useRef(auth.adapter);
  useEffect(() => {
    announceRef.current = announce;
    adapterRef.current = auth.adapter;
  });

  useEffect(() => {
    if (!identity) return;
    const marker = `${identity.id}:${deviceToken()}`;
    const now = new Date().toISOString();
    const lastSentAt = (() => {
      try {
        return localStorage.getItem(LOGIN_ALERT_PREFIX + marker) ?? undefined;
      } catch {
        return undefined;
      }
    })();
    if (
      !shouldSendLoginAlert({
        knownDevice: Boolean(lastSentAt),
        lastSentAt,
        now,
        windowHours: LOGIN_ALERT_WINDOW_HOURS,
      })
    ) {
      return;
    }
    try {
      localStorage.setItem(LOGIN_ALERT_PREFIX + marker, now);
    } catch {
      // Storage refused: reporting anyway, since a silent sign-in alert is worse than a repeat one.
    }
    // With a real provider the database raises the email: it re-reads the address and applies
    // the same window from its own delivery log, so clearing a browser cache neither silences
    // an alert nor doubles it. The call below only reports that a session opened.
    if (adapterRef.current?.kind === 'supabase') {
      void adapterRef.current.reportSignIn({ device: navigator.userAgent.slice(0, 200), occurredAt: now });
    }
    announceRef.current({
      payload: {
        event: 'login_security_alert',
        fullName: identity.displayName,
        occurredAt: now,
        device: navigator.userAgent.slice(0, 120),
        wasNotYouUrl: appRoot(),
      },
      recipientId: identity.id,
      recipientName: identity.displayName,
      recipientEmail: identity.email,
      ref: `${marker}:${Math.floor(Date.now() / (LOGIN_ALERT_WINDOW_HOURS * 3_600_000))}`,
      title: 'New sign-in recorded',
      message: `${identity.displayName} was emailed the details of a sign-in from a new device.`,
      type: 'info',
    });
  }, [identity]);

  const readInitialSeasonEvents = useCallback(() => readV2('seasonEvents', EMPTY_SEASON_EVENTS), []);
  const persistLocalSeasonEvents = useCallback((events: SeasonEvent[]) => writeV2('seasonEvents', events), []);
  const {
    seasonEvents,
    setSeasonEvents,
    addSeasonEvent,
    updateSeasonEvent,
    deleteSeasonEvent,
    loadReferenceSeasonPlan,
  } = useSeasonPlannerFeature({
    repositories,
    queryClient,
    providerActive,
    readInitial: readInitialSeasonEvents,
    persistLocal: persistLocalSeasonEvents,
    guard,
    logAction,
  });

  const readInitialDraft = useCallback(() => {
    const cached = readV2<unknown>('websiteContent', null);
    if (cached === null) return REFERENCE_WEBSITE_CONTENT;
    const { doc, recognized } = upgradeContentDocument(cached, REFERENCE_WEBSITE_CONTENT);
    return recognized ? doc : REFERENCE_WEBSITE_CONTENT;
  }, []);
  const readInitialPublished = useCallback(() => {
    const cached = readV2<unknown>('publishedContent', null);
    if (cached === null) return REFERENCE_WEBSITE_CONTENT;
    const { doc, recognized } = upgradeContentDocument(cached, REFERENCE_WEBSITE_CONTENT);
    return recognized ? doc : REFERENCE_WEBSITE_CONTENT;
  }, []);
  const readInitialRevisions = useCallback(() => normalizeRevisionList(readV2<unknown>('contentRevisions', [])), []);
  const readInitialMedia = useCallback(() => normalizeAssetList(readV2<unknown>('mediaAssets', [])), []);
  const persistLocalDraft = useCallback((doc: WebsiteContentConfig) => writeV2('websiteContent', doc), []);
  const persistLocalPublished = useCallback((doc: WebsiteContentConfig) => writeV2('publishedContent', doc), []);
  const persistLocalRevisions = useCallback((revs: ContentRevision[]) => writeV2('contentRevisions', revs), []);
  const persistLocalMedia = useCallback((assets: MediaAsset[]) => writeV2('mediaAssets', assets), []);

  const {
    websiteContent,
    setWebsiteContent,
    publishedContent,
    setPublishedContent,
    contentRevisions,
    setContentRevisions,
    mediaAssets,
    setMediaAssets,
    mediaLibrary,
    unpublishedChanges,
    updateWebsiteContent,
    publishWebsiteContent,
    discardWebsiteDraft,
    restoreContentRevision,
    addMediaAsset,
    replaceMediaAsset,
    deleteMediaAsset,
    setImageSlot,
  } = useCmsFeature({
    repositories,
    queryClient,
    providerActive,
    currentUser,
    readInitialDraft,
    readInitialPublished,
    readInitialRevisions,
    readInitialMedia,
    persistLocalDraft,
    persistLocalPublished,
    persistLocalRevisions,
    persistLocalMedia,
    guard,
    logAction,
  });

  const readInitialTasks = useCallback(() => readV2('tasks', EMPTY_TASKS), []);
  const persistLocalTasks = useCallback((nextTasks: Task[]) => writeV2('tasks', nextTasks), []);
  const {
    tasks,
    setTasks,
    addTask,
    updateTask,
    archiveTask,
    restoreTask,
    moveTask,
    reviewTask,
    deleteTask,
  } = useTasksFeature({
    repositories,
    queryClient,
    providerActive,
    currentUser,
    committees,
    users,
    submissions,
    scoreLedger,
    readInitial: readInitialTasks,
    persistLocal: persistLocalTasks,
    guard,
    logAction,
    announceTaskAssignment,
    stamp,
  });

  const readInitialMatrix = useCallback(() => readV2('skillMatrix', EMPTY_SKILLS), []);
  const readInitialRequirements = useCallback(() => readV2('skillRequirements', EMPTY_REQUIREMENTS), []);
  const readInitialCourses = useCallback(() => readV2('courses', EMPTY_COURSES), []);
  const readInitialCompletions = useCallback(() => readV2('courseCompletions', EMPTY_COMPLETIONS), []);
  const readInitialGoals = useCallback(() => readV2('developmentGoals', EMPTY_GOALS), []);
  const readInitialFeedback = useCallback(() => readV2('developmentFeedback', EMPTY_FEEDBACK), []);
  const persistLocalMatrix = useCallback((entries: SkillMatrixEntry[]) => writeV2('skillMatrix', entries), []);
  const persistLocalRequirements = useCallback((entries: SkillRequirement[]) => writeV2('skillRequirements', entries), []);
  const persistLocalCourses = useCallback((entries: TrainingCourse[]) => writeV2('courses', entries), []);
  const persistLocalCompletions = useCallback((entries: CourseCompletion[]) => writeV2('courseCompletions', entries), []);
  const persistLocalGoals = useCallback((entries: DevelopmentGoal[]) => writeV2('developmentGoals', entries), []);
  const persistLocalFeedback = useCallback((entries: DevelopmentFeedback[]) => writeV2('developmentFeedback', entries), []);

  const {
    skillMatrix,
    setSkillMatrix,
    updateMemberSkill,
    addMemberSkill,
    skillRequirements,
    setSkillRequirements,
    addSkillRequirement,
    courses,
    setCourses,
    addCourse,
    courseCompletions,
    setCourseCompletions,
    recordCourseCompletion,
    developmentGoals,
    setDevelopmentGoals,
    addDevelopmentGoal,
    updateDevelopmentGoal,
    developmentFeedback,
    setDevelopmentFeedback,
    addDevelopmentFeedback,
  } = useSkillsFeature({
    repositories,
    queryClient,
    providerActive,
    currentUser,
    users,
    readInitialMatrix,
    readInitialRequirements,
    readInitialCourses,
    readInitialCompletions,
    readInitialGoals,
    readInitialFeedback,
    persistLocalMatrix,
    persistLocalRequirements,
    persistLocalCourses,
    persistLocalCompletions,
    persistLocalGoals,
    persistLocalFeedback,
    guard,
    logAction,
    stamp,
  });

  const readInitialKpiTargets = useCallback(() => readV2('kpiTargets', EMPTY_KPI_TARGETS), []);
  const persistLocalKpiTargets = useCallback((targets: KpiTarget[]) => writeV2('kpiTargets', targets), []);
  const { kpiTargets, setKpiTargets, upsertKpiTarget } = useKpiFeature({
    repositories,
    queryClient,
    providerActive,
    currentUser,
    readInitial: readInitialKpiTargets,
    persistLocal: persistLocalKpiTargets,
    guard,
    logAction,
  });

  const readInitialNotifications = useCallback(() => readV2('notifications', EMPTY_NOTIFICATIONS), []);
  const readInitialEmittedKeys = useCallback(() => readV2('notificationKeys', [] as EmittedKey[]), []);
  const readInitialActionPrefs = useCallback(() => readV2('actionPrefs', DEFAULT_ACTION_PREFS), []);
  const persistLocalNotifications = useCallback((items: NotificationItem[]) => writeV2('notifications', items), []);
  const persistLocalEmittedKeys = useCallback((keys: EmittedKey[]) => writeV2('notificationKeys', keys), []);
  const persistLocalActionPrefs = useCallback((prefs: ActionPrefs) => writeV2('actionPrefs', prefs), []);

  const {
    notifications,
    setNotifications,
    setEmittedKeys,
    actionPrefs,
    setActionPrefsState,
    pushNotification,
    markNotificationRead,
    clearAllNotifications,
    setActionPrefs,
    actionQueue,
    runActionSweep,
  } = useNotificationsFeature({
    repositories,
    queryClient,
    providerActive,
    currentUser,
    tasks,
    submissions,
    seasonEvents,
    users,
    readInitialNotifications,
    readInitialEmittedKeys,
    readInitialActionPrefs,
    persistLocalNotifications,
    persistLocalEmittedKeys,
    persistLocalActionPrefs,
    guard,
    logAction,
    announceOverdueMember: ({ member, task, daysRemaining, key }) => {
      announce({
        payload: {
          event: 'deadline_reminder',
          fullName: member.name,
          taskTitle: task.title,
          deadline: task.deadline,
          daysRemaining,
          taskUrl: recordUrl('task', task.id),
        },
        recipientId: member.id,
        recipientName: member.name,
        recipientEmail: member.email,
        ref: `${key}:${member.id}`,
        title: 'Deadline reminder',
        message: `${member.name} was reminded about "${task.title}", due ${task.deadline}.`,
        type: 'alert',
        link: 'tasks',
      });
    },
    stamp,
  });

  useEffect(() => {
    pushNotificationRef.current = pushNotification;
  });

  /** The account the committee rules act through. Never taken from a form field. */
  const committeeActor = (): CommitteeActor => {
    if (!currentUser) throw new CapabilityError('committees.write');
    return { role: currentUser.role, id: currentUser.id, committeeId: currentUser.committeeId };
  };

  useEffect(() => {
    memberCallbacksRef.current = {
      currentUser,
      guard,
      logAction,
      logRefusal,
      committeeActor,
    };
  });

  const staleMessage = (name: string) =>
    `${name} was changed elsewhere while this form was open, so this write was refused rather than applied over it. Reload the row and make the change again.`;

  const rememberCommittee = (stored: Committee) =>
    setCommittees((prev) => {
      const nextList = [...prev.filter((c) => c.id !== stored.id), stored].sort((a, b) => a.name.localeCompare(b.name));
      queryClient.setQueryData(QUERY_KEYS.committees, nextList);
      return nextList;
    });

  const addCommittee: AppContextType['addCommittee'] = async (committeeInput) => {
    committeeActor();
    guard('committees.write');
    const draft = normalizeDraft(committeeInput);
    const issues = validateCommitteeDraft(draft, committees);
    if (issues.length > 0) throw new CommitteeValidationProblem(issues);

    const stored = await repositories.committees.create(draft);
    if (repositories.committees.source === 'provider' || auth.adapter?.createCommittee) {
      setCommitteeSource({ from: 'provider', error: null });
    }

    rememberCommittee(stored);
    logAction(
      'Created Committee',
      'committee',
      stored.id,
      `${stored.name} (${stored.shortCode}) created with no leadership assignment; each office-holder is appointed separately`
    );
    return stored;
  };

  /**
   * Field content only. Leadership rows are deliberately not accepted here: a routine text
   * edit can never overwrite an appointment as a side effect, and each assignment is written
   * through its own add/remove operation.
   */
  const updateCommittee: AppContextType['updateCommittee'] = async (id, updates, expected) => {
    const current = committees.find((c) => c.id === id);
    if (!current) throw new CommitteeOperationProblem('no_committee', 'That committee does not exist.');
    guard('committees.write', { committeeId: id });
    if (isStaleWrite(current, expected?.updatedAt)) throw new CommitteeOperationProblem('stale', staleMessage(current.name));

    const { assignments: _assignments, memberCount: _memberCount, updatedAt: _updatedAt, id: _id, ...rest } = updates;
    const draft = normalizeDraft({ ...current, ...rest });
    const issues = validateCommitteeDraft(draft, committees, id);
    if (issues.length > 0) throw new CommitteeValidationProblem(issues);

    const stored = await repositories.committees.update(
      id,
      repositories.mode === 'provider' || auth.adapter?.updateCommittee ? rest : draft,
      expected?.updatedAt
    );
    if (repositories.mode === 'provider' || auth.adapter?.updateCommittee) {
      setCommitteeSource({ from: 'provider', error: null });
    }

    const changed = Object.keys(rest).filter(
      (key) => JSON.stringify(current[key as keyof Committee]) !== JSON.stringify(stored[key as keyof Committee])
    );
    rememberCommittee(stored);
    logAction(
      'Updated Committee',
      'committee',
      id,
      `${stored.name}: ${changed.length ? `changed ${changed.join(', ')}` : 'saved with no field change'}`
    );
    return stored;
  };

  const archiveCommittee: AppContextType['archiveCommittee'] = async (id) => {
    const current = committees.find((c) => c.id === id);
    if (!current) throw new CommitteeOperationProblem('no_committee', 'That committee does not exist.');
    guard('committees.archive', { committeeId: id });
    const stored = await repositories.committees.archive(id);
    if (repositories.mode === 'provider' || auth.adapter?.archiveCommittee) {
      setCommitteeSource({ from: 'provider', error: null });
    }
    rememberCommittee(stored);
    // Assignments are kept: an archived committee is history, and history names its officers.
    logAction('Archived Committee', 'committee', id, `${current.name} archived; its records and assignments are retained`);
  };

  /**
   * Every chosen account becomes its own row. The loop validates the whole batch before any
   * write, and the database function re-checks the same rules under a committee lock — so a
   * request that skips this screen cannot slip a duplicate or an inactive account in.
   */
  const addCommitteeAssignments: AppContextType['addCommitteeAssignments'] = async ({
    committeeId,
    position,
    profileIds,
    expectedUpdatedAt,
  }) => {
    const actor = committeeActor();
    const current = committees.find((c) => c.id === committeeId);
    if (!current) throw new CommitteeOperationProblem('no_committee', 'That committee does not exist.');
    if (isStaleWrite(current, expectedUpdatedAt)) throw new CommitteeOperationProblem('stale', staleMessage(current.name));

    const unique = [...new Set(profileIds.filter(Boolean))];
    if (unique.length === 0) throw new CommitteeOperationProblem('empty', 'Choose at least one account to appoint.');

    for (const profileId of unique) {
      const verdict = validateLeadershipAssignment({ committees, users, committeeId, position, profileId, actor });
      if (!verdict.allowed) throw new CommitteeOperationProblem(verdict.code, verdict.reason);
    }

    const stored = await repositories.committees.addAssignments({
      committeeId,
      position,
      profileIds: unique,
      expectedUpdatedAt,
    });
    if (repositories.mode === 'provider' || auth.adapter?.addCommitteeAssignments) {
      setCommitteeSource({ from: 'provider', error: null });
    }

    rememberCommittee(stored);
    const names = unique.map((id) => users.find((u) => u.id === id)?.name ?? id).join(', ');
    logAction(
      `${LEADERSHIP_AUDIT_PREFIX} Assigned`,
      'committee',
      committeeId,
      `${POSITION_LABELS[position]} of ${current.name}: appointed ${names} (${stored.assignments.filter((a) => a.position === position).length} now hold the position)`
    );
    return stored;
  };

  /** One row goes; the other people in the same position stay exactly where they were. */
  const removeCommitteeAssignment: AppContextType['removeCommitteeAssignment'] = async ({
    committeeId,
    position,
    profileId,
    expectedUpdatedAt,
  }) => {
    const current = committees.find((c) => c.id === committeeId);
    if (!current) throw new CommitteeOperationProblem('no_committee', 'That committee does not exist.');
    guard('committees.write', { committeeId });
    if (isStaleWrite(current, expectedUpdatedAt)) throw new CommitteeOperationProblem('stale', staleMessage(current.name));
    if (!current.assignments.some((a) => a.position === position && a.profileId === profileId)) {
      throw new CommitteeOperationProblem('not_found', 'That assignment is no longer on this committee. Refresh before trying again.');
    }

    const stored = await repositories.committees.removeAssignment({
      committeeId,
      position,
      profileId,
      expectedUpdatedAt,
    });
    if (repositories.mode === 'provider' || auth.adapter?.removeCommitteeAssignment) {
      setCommitteeSource({ from: 'provider', error: null });
    }

    rememberCommittee(stored);
    const name = users.find((u) => u.id === profileId)?.name ?? profileId;
    logAction(
      `${LEADERSHIP_AUDIT_PREFIX} Removed`,
      'committee',
      committeeId,
      `${POSITION_LABELS[position]} of ${current.name}: removed ${name} (${stored.assignments.filter((a) => a.position === position).length} remain)`
    );
    return stored;
  };

  const addSubmission: AppContextType['addSubmission'] = (subData) => {
    if (!currentUser) throw new CapabilityError('submissions.create');
    guard('submissions.create', { id: currentUser.id });
    const task = tasks.find((t) => t.id === subData.taskId);
    if (!task) throw new Error('That deliverable names a task this workspace does not hold.');
    assertTaskMove(task.status, 'submitted');
    const version = submissions.filter((s) => s.taskId === subData.taskId && s.memberId === currentUser.id).length + 1;
    const newSub: TaskSubmission = {
      ...subData,
      memberId: currentUser.id,
      memberName: currentUser.name,
      id: `sub_${Date.now()}`,
      submittedAt: stamp(),
      version,
      status: 'submitted',
    };
    setSubmissions((prev) => {
      const nextList = [newSub, ...prev];
      queryClient.setQueryData(QUERY_KEYS.submissions, nextList);
      return nextList;
    });
    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === subData.taskId ? { ...t, status: 'submitted' as const } : t));
      queryClient.setQueryData(QUERY_KEYS.tasks, nextList);
      return nextList;
    });
    void repositories.submissions
      .create(newSub)
      .then((saved) => {
        if (repositories.mode === 'provider') {
          setSubmissions((prev) => prev.map((s) => (s.id === newSub.id ? saved : s)));
          void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.submissions });
          void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.tasks });
        }
      })
      .catch(() => {
        if (repositories.mode === 'provider') {
          void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.submissions });
        }
      });
    logAction(
      'Submitted Task Deliverables',
      'submission',
      newSub.id,
      `${currentUser.name} submitted v${version} for ${task?.title ?? newSub.taskTitle}`
    );
  };

  const reviewSubmission: AppContextType['reviewSubmission'] = (submissionId, decision, feedback, awardedPoints, rubricMarks) => {
    const sub = submissions.find((s) => s.id === submissionId);
    if (!sub) return;
    guard('submissions.review', { id: sub.memberId, committeeId: sub.committeeId });

    if (!currentUser) throw new CapabilityError('submissions.review');
    const task = tasks.find((t) => t.id === sub.taskId);
    const rubric = scoreRubric(rubricFor(task?.category), rubricMarks ?? {});
    const verdict = checkReview(currentUser.id, sub, decision, rubric);
    if (!verdict.allowed) throw new Error(verdict.reason);
    if (decision === 'revision_requested') {
      const note = checkRevisionFeedback(feedback);
      if (!note.allowed) throw new Error(note.reason);
    }
    assertTaskMove(task?.status ?? 'submitted', decision === 'approved' ? 'approved' : decision === 'rejected' ? 'rejected' : 'revision_requested');
    const criteria = rubricFor(task?.category);
    const markedCriteria = criteria
      .filter((c) => rubricMarks?.[c.id] === 0 || rubricMarks?.[c.id] === 1 || rubricMarks?.[c.id] === 2)
      .map((c) => ({ label: c.label, mark: rubricMarks?.[c.id] as 0 | 1 | 2 }));

    // A decided submission cannot be reviewed again, so a retried request cannot
    // double-award. The backend holds the same rule with a partial unique index on
    // esme_score_ledger (submission_id) plus an explicit guard in esme_record_review().
    if (sub.status === 'approved' || sub.status === 'rejected') {
      throw new Error(`This submission was already ${sub.status.replace(/_/g, ' ')}.`);
    }

    const points = decision === 'approved' ? (awardedPoints ?? sub.proposedPoints) : 0;

    const reviewedAt = stamp();
    setSubmissions((prev) => {
      const nextList = prev.map((s) =>
        s.id === submissionId
          ? {
              ...s,
              status: decision,
              reviewerFeedback: feedback,
              reviewedBy: currentUser.name,
              reviewedAt,
              awardedPoints: points,
              reviewRubric: markedCriteria.length > 0 ? markedCriteria : s.reviewRubric,
              rubricPercent: rubric.percent ?? s.rubricPercent,
            }
          : s
      );
      queryClient.setQueryData(QUERY_KEYS.submissions, nextList);
      return nextList;
    });

    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === sub.taskId ? { ...t, status: decision } : t));
      queryClient.setQueryData(QUERY_KEYS.tasks, nextList);
      return nextList;
    });

    void repositories.submissions
      .review({
        submissionId,
        taskId: sub.taskId,
        decision,
        feedback,
        awardedPoints: points,
        reviewerName: currentUser.name,
        reviewedAt,
        reviewRubric: markedCriteria.length > 0 ? markedCriteria : sub.reviewRubric,
        rubricPercent: rubric.percent ?? sub.rubricPercent,
        idempotencyKey: `review_${submissionId}_${decision}`,
      })
      .catch(() => {
        if (repositories.mode === 'provider') {
          void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.submissions });
          void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.tasks });
        }
      });

    const alreadyAwarded = scoreLedger.some(
      (l) => l.taskId === sub.taskId && l.memberId === sub.memberId && l.actionType === 'task_completion'
    );

    if (decision === 'approved' && points > 0 && !alreadyAwarded) {
      const member = users.find((u) => u.id === sub.memberId);
      const previousTotal = member?.totalPoints ?? 0;
      const newTotal = previousTotal + points;
      setScoreLedger((prev) => [
        {
          id: `ledg_${Date.now()}`,
          memberId: sub.memberId,
          memberName: sub.memberName,
          committeeId: sub.committeeId,
          taskId: sub.taskId,
          taskTitle: sub.taskTitle,
          points,
          actionType: 'task_completion',
          reviewerId: currentUser?.id ?? 'system',
          reviewerName: currentUser?.name ?? 'system',
          timestamp: stamp(),
          reason: `Approved deliverables: ${sub.taskTitle}`,
          previousTotal,
          newTotal,
        },
        ...prev,
      ]);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === sub.memberId
            ? { ...u, totalPoints: newTotal, approvedTasksCount: u.approvedTasksCount + 1 }
            : u
        )
      );
    }

    const member = users.find((u) => u.id === sub.memberId);
    // The ledger state update has not flushed yet, so the total the email reports is the one the
    // entry above actually wrote — not whatever `users` holds at this instant.
    const decidedTotal = (member?.totalPoints ?? 0) + (decision === 'approved' && points > 0 && !alreadyAwarded ? points : 0);
    const decisionMessage =
      decision === 'approved'
        ? `"${sub.taskTitle}" was approved and ${points} point(s) recorded for ${sub.memberName}.`
        : decision === 'rejected'
          ? `"${sub.taskTitle}" by ${sub.memberName} was not approved.`
          : `${sub.memberName} was asked to revise "${sub.taskTitle}".`;
    announce({
      payload:
        decision === 'approved'
          ? { event: 'submission_approved', fullName: sub.memberName, taskTitle: sub.taskTitle, points, newTotal: decidedTotal }
          : decision === 'rejected'
            ? { event: 'submission_rejected', fullName: sub.memberName, taskTitle: sub.taskTitle, reason: feedback }
            : { event: 'submission_revision_requested', fullName: sub.memberName, taskTitle: sub.taskTitle, feedback, taskUrl: recordUrl('task', sub.taskId) },
      recipientId: sub.memberId,
      recipientName: sub.memberName,
      recipientEmail: member?.email,
      ref: `${sub.id}:${decision}`,
      title:
        decision === 'approved' ? 'Submission approved' : decision === 'rejected' ? 'Submission not approved' : 'Revision requested',
      message: decisionMessage,
      type: decision === 'approved' ? 'success' : decision === 'rejected' ? 'alert' : 'warning',
      link: 'submissions',
    });

    logAction(
      `Reviewed Submission: ${decision.toUpperCase()}`,
      'submission',
      submissionId,
      `${decision} for ${sub.taskTitle} (${points > 0 ? `+${points}` : '0'} pts, rubric ${
        rubric.percent === null ? 'left unassessed' : `${rubric.percent}% over ${rubric.assessed} criteria`
      })`
    );
  };

  const startSubmissionReview: AppContextType['startSubmissionReview'] = (submissionId) => {
    const sub = submissions.find((s) => s.id === submissionId);
    if (!sub) return;
    guard('submissions.review', { id: sub.memberId, committeeId: sub.committeeId });
    if (!currentUser) throw new CapabilityError('submissions.review');
    if (!canMoveSubmission(sub.status, 'under_review')) {
      throw new Error(`A submission that is ${sub.status.replace(/_/g, ' ')} is not waiting for a reviewer.`);
    }
    const task = tasks.find((t) => t.id === sub.taskId);
    assertTaskMove(task?.status ?? 'submitted', 'under_review');
    setSubmissions((prev) => {
      const nextList = prev.map((s) => (s.id === submissionId ? { ...s, status: 'under_review' as const } : s));
      queryClient.setQueryData(QUERY_KEYS.submissions, nextList);
      return nextList;
    });
    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === sub.taskId ? { ...t, status: 'under_review' as const } : t));
      queryClient.setQueryData(QUERY_KEYS.tasks, nextList);
      return nextList;
    });
    void repositories.submissions.startReview(submissionId, sub.taskId).catch(() => {
      if (repositories.mode === 'provider') {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.submissions });
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.tasks });
      }
    });
    logAction(
      'Started Review',
      'submission',
      submissionId,
      `${currentUser.name} took ${sub.taskTitle} from ${sub.memberName} into review`
    );
  };

  const addManualPointAdjustment: AppContextType['addManualPointAdjustment'] = (memberId, points, reason) => {
    const member = users.find((u) => u.id === memberId);
    guard('scores.adjust', { committeeId: member?.committeeId });
    if (!member) throw new Error('That member is not in the roster visible to your account.');
    if (!Number.isFinite(points) || points === 0) throw new Error('An adjustment needs a non-zero point value.');
    if (reason.trim().length < 3) throw new Error('A score adjustment needs a written reason.');
    const previousTotal = member.totalPoints;
    const newTotal = previousTotal + points;
    const adjustmentId = `ledg_${Date.now()}`;
    setScoreLedger((prev) => [
      {
        id: adjustmentId,
        memberId: member.id,
        memberName: member.name,
        committeeId: member.committeeId ?? '',
        points,
        actionType: 'manual_adjustment',
        reviewerId: currentUser?.id ?? 'system',
        reviewerName: currentUser?.name ?? 'system',
        timestamp: stamp(),
        reason,
        previousTotal,
        newTotal,
      },
      ...prev,
    ]);
    setUsers((prev) => prev.map((u) => (u.id === memberId ? { ...u, totalPoints: newTotal } : u)));
    logAction('Adjusted Member Score', 'score', memberId, `${points > 0 ? '+' : ''}${points} pts — ${reason}`);
    if (points > 0) {
      announce({
        payload: {
          event: 'bonus_awarded',
          fullName: member.name,
          points,
          reason,
          awarderName: currentUser?.name ?? 'the chapter',
          newTotal,
        },
        recipientId: member.id,
        recipientName: member.name,
        recipientEmail: member.email,
        ref: adjustmentId,
        title: 'Bonus points awarded',
        message: `${member.name} was told they received ${points} bonus points for ${reason}.`,
        type: 'success',
        link: 'scoring',
      });
    }
  };

  /**
   * The provider a reward record is filed with. No adapter means no session and therefore no actor,
   * so every check below refuses first — this exists so that a record is never kept locally on the
   * strength of a provider that never answered.
   */
  const rewardWriter = () => {
    if (!auth.adapter) {
      throw new RewardRefusedError('provider_unavailable', 'No authentication provider is configured, so this record cannot be filed.');
    }
    return auth.adapter;
  };

  /**
   * One bonus, two records that share an id: the reward entry (who gave it, why, under whose
   * authority, whether it still stands) and the points movement the leaderboard already reads.
   * Writing only one of them would leave a recognition nobody counts or a count nobody signed.
   *
   * `validateRewardAction()` answers before the provider is asked, so an officer gets the rule in the
   * wording the form already uses. The answer that decides is the one from `esme_award_bonus()`: a
   * refusal there writes no entry, no ledger row, no new total and no mail in this browser.
   */
  const awardBonus: AppContextType['awardBonus'] = async ({ targetId, points, reason, evidenceUrl, idempotencyKey }) => {
    const target = users.find((u) => u.id === targetId) ?? null;
    const decision = validateRewardAction({
      kind: 'bonus',
      actor: { id: currentUser?.id ?? '', role: currentUser?.role ?? 'member', committeeId: currentUser?.committeeId, subTeam: currentUser?.subTeam },
      target,
      points,
      reason,
      evidenceUrl,
      policy: rewardPolicy,
      entries: rewardEntries,
      now: new Date().toISOString(),
      targetIsPrimaryAdmin: target ? isPrimaryAdmin(target) : false,
    });
    if (!decision.allowed) throw new RewardRefusedError(decision.code, decision.reason);
    const existing = findByIdempotencyKey(rewardEntries, idempotencyKey);
    if (existing) return existing;

    const member = target!;
    const result = await rewardWriter().awardBonus({
      targetId: member.id,
      points,
      reason: reason.trim(),
      evidenceUrl: evidenceUrl?.trim() || undefined,
      idempotencyKey,
      targetRole: member.role,
      targetCommitteeId: member.committeeId,
    });
    if (!result.ok) throw new RewardRefusedError(result.error.code, result.error.message);
    const receipt = result.receipt;

    // The receipt is the record; these two strings are display, read from the directory this
    // workspace already holds rather than from anything the form supplied.
    const entry: RewardEntry = { ...receipt, actorName: currentUser!.name, targetName: member.name };
    const entryId = receipt.id;
    const previousTotal = member.totalPoints;
    const newTotal = previousTotal + entry.points;
    const ledgerRow: ScoreLedgerEntry = {
      id: `ledg_${entryId}`,
      memberId: member.id,
      memberName: member.name,
      committeeId: member.committeeId ?? '',
      points: entry.points,
      actionType: 'bonus',
      reviewerId: currentUser!.id,
      reviewerName: currentUser!.name,
      timestamp: entry.issuedAt,
      reason: entry.reason,
      previousTotal,
      newTotal,
    };

    setRewardEntries((prev) => [entry, ...prev]);
    setScoreLedger((prev) => [ledgerRow, ...prev]);
    setUsers((prev) => prev.map((u) => (u.id === member.id ? { ...u, totalPoints: newTotal } : u)));
    logAction('Bonus Awarded', 'score', member.id, `+${entry.points} pts — ${entry.reason} (entry ${entryId})`);
    announce({
      payload: {
        event: 'bonus_awarded',
        fullName: member.name,
        points: entry.points,
        reason: entry.reason,
        awarderName: currentUser!.name,
        newTotal,
      },
      recipientId: member.id,
      recipientName: member.name,
      recipientEmail: member.email,
      ref: entryId,
      title: 'Bonus points awarded',
      message: `${entry.points} bonus points were awarded to ${member.name} for ${entry.reason}.`,
      type: 'success',
      link: 'rewards',
    });
    return entry;
  };

  /**
   * A warning moves no points — severity is accountability, not currency — but it does raise the
   * member's count inside the policy window, and crossing that threshold tells the people the
   * matrix names. The escalation notice goes out once per triggering entry, keyed by that entry.
   */
  const issueWarning: AppContextType['issueWarning'] = async ({ targetId, severity, reason, evidenceUrl, idempotencyKey }) => {
    const target = users.find((u) => u.id === targetId) ?? null;
    const decision = validateRewardAction({
      kind: 'warning',
      actor: { id: currentUser?.id ?? '', role: currentUser?.role ?? 'member', committeeId: currentUser?.committeeId, subTeam: currentUser?.subTeam },
      target,
      points: 0,
      severity,
      reason,
      evidenceUrl,
      policy: rewardPolicy,
      entries: rewardEntries,
      now: new Date().toISOString(),
      targetIsPrimaryAdmin: target ? isPrimaryAdmin(target) : false,
    });
    if (!decision.allowed) throw new RewardRefusedError(decision.code, decision.reason);
    const existing = findByIdempotencyKey(rewardEntries, idempotencyKey);
    if (existing) return existing;

    const member = target!;
    const result = await rewardWriter().issueWarning({
      targetId: member.id,
      severity,
      reason: reason.trim(),
      evidenceUrl: evidenceUrl?.trim() || undefined,
      idempotencyKey,
      targetRole: member.role,
      targetCommitteeId: member.committeeId,
    });
    if (!result.ok) throw new RewardRefusedError(result.error.code, result.error.message);
    const receipt = result.receipt;

    const entry: RewardEntry = { ...receipt, actorName: currentUser!.name, targetName: member.name };
    const entryId = receipt.id;
    // The state write is functional: two officers acting in the same tick must not overwrite each
    // other. `after` is only used to decide who to tell, so a stale read there costs a notification,
    // never a record.
    setRewardEntries((prev) => [entry, ...prev]);
    const after = [entry, ...rewardEntries];
    logAction('Warning Issued', 'user', member.id, `${severity} warning — ${entry.reason} (entry ${entryId})`);
    announce({
      payload: {
        event: 'warning_issued',
        fullName: member.name,
        severity,
        reason: entry.reason,
        issuerName: currentUser!.name,
        evidenceUrl: entry.evidenceUrl,
      },
      recipientId: member.id,
      recipientName: member.name,
      recipientEmail: member.email,
      ref: entryId,
      title: `${severity === 'final' ? 'Final' : severity === 'formal' ? 'Formal' : 'Notice'} warning recorded`,
      message: `${member.name} was told a ${severity} warning was recorded for ${entry.reason}.`,
      type: severity === 'final' ? 'alert' : 'warning',
      link: 'rewards',
    });

    const count = entriesInPeriod(after, member.id, 'warning', rewardPolicy.periodDays, new Date().toISOString()).length;
    if (count >= rewardPolicy.escalateWarningsAfter) {
      const told = new Set<string>();
      for (const { role, committeeId } of escalationRecipients(after, rewardPolicy, member, new Date().toISOString())) {
        users
          .filter((u) => u.role === role && (committeeId ? u.committeeId === committeeId : true) && u.status === 'active')
          .forEach((officer) => {
            if (told.has(`${entryId}:${officer.id}`)) return;
            told.add(`${entryId}:${officer.id}`);
            announce({
              payload: {
                event: 'warning_escalated',
                recipientName: officer.name,
                memberName: member.name,
                count,
                windowDays: rewardPolicy.periodDays,
              },
              recipientId: officer.id,
              recipientName: officer.name,
              recipientEmail: officer.email,
              ref: entryId,
              title: `${member.name} has ${count} warnings in ${rewardPolicy.periodDays} days`,
              message: `The ${rewardPolicy.periodDays}-day threshold is reached, so this is in front of you rather than in a file.`,
              type: 'warning',
              link: 'rewards',
            });
          });
      }
    }
    return entry;
  };

  /**
   * A correction is a second entry that cancels the first, never an edit of it. The original keeps
   * its text and gains a pointer, so "who reversed what, and why" stays answerable years later.
   */
  const reverseRewardEntry: AppContextType['reverseRewardEntry'] = async (entryId, reason) => {
    const original = rewardEntries.find((e) => e.id === entryId);
    if (!original) throw new RewardRefusedError('not_found', 'That entry does not exist, so it cannot be reversed.');
    if (original.status === 'reversed') throw new RewardRefusedError('already_reversed', 'That entry has already been reversed.');
    guard('rewards.write', { committeeId: original.committeeId });
    if (!reason.trim()) throw new RewardRefusedError('no_reason', 'A reversal without a reason is a silent edit with extra steps.');

    const result = await rewardWriter().reverseRewardEntry({ entryId, reason: reason.trim(), original });
    if (!result.ok) throw new RewardRefusedError(result.error.code, result.error.message);

    const reversalId = result.receipt.id;
    const reversal: RewardEntry = {
      ...result.receipt,
      actorName: currentUser!.name,
      targetName: original.targetName,
      acknowledgedAt: undefined,
      acknowledgedBy: undefined,
    };
    setRewardEntries(applyReversal(rewardEntries, reversal));

    if (original.kind === 'bonus' && original.points !== 0) {
      const member = users.find((u) => u.id === original.targetId);
      const previousTotal = member?.totalPoints ?? 0;
      const newTotal = previousTotal + reversal.points;
      setScoreLedger((prev) => [
        {
          id: `ledg_${reversalId}`,
          memberId: original.targetId,
          memberName: original.targetName,
          committeeId: original.committeeId ?? '',
          points: reversal.points,
          actionType: 'penalty',
          reviewerId: currentUser!.id,
          reviewerName: currentUser!.name,
          timestamp: reversal.issuedAt,
          reason: `Reversal of ${entryId}: ${reason.trim()}`,
          previousTotal,
          newTotal,
        },
        ...prev,
      ]);
      if (member) setUsers((prev) => prev.map((u) => (u.id === member.id ? { ...u, totalPoints: newTotal } : u)));
    }
    logAction(
      'Reward Entry Reversed',
      'score',
      original.targetId,
      `${original.kind} ${entryId} reversed by ${reversalId} — ${reason.trim()}`
    );
    return reversal;
  };

  /** Receipt, not agreement with the content: the entry itself is untouched apart from the stamp. */
  const acknowledgeWarning: AppContextType['acknowledgeWarning'] = async (entryId) => {
    const entry = rewardEntries.find((e) => e.id === entryId);
    if (!entry || entry.kind !== 'warning') throw new RewardRefusedError('not_found', 'Only a recorded warning can be acknowledged.');
    if (!currentUser || entry.targetId !== currentUser.id) {
      throw new RewardRefusedError('forbidden', 'Only the member the warning is about can acknowledge it.');
    }
    if (entry.acknowledgedAt) return;
    const result = await rewardWriter().acknowledgeWarning(entry);
    if (!result.ok) throw new RewardRefusedError(result.error.code, result.error.message);
    const at = stamp();
    setRewardEntries((prev) =>
      prev.map((e) => (e.id === entryId ? { ...e, acknowledgedAt: at, acknowledgedBy: currentUser.id } : e))
    );
    logAction('Warning Acknowledged', 'user', entry.targetId, `${currentUser.name} read warning ${entryId} on ${at}`);
  };

  const updateRewardPolicy: AppContextType['updateRewardPolicy'] = (patch) => {
    guard('rewards.configure');
    const next: RewardPolicy = { ...rewardPolicy, ...patch, updatedAt: new Date().toISOString(), updatedBy: currentUser?.id ?? 'system' };
    const errors = validatePolicyEdit(next);
    if (errors.length > 0) throw new RewardRefusedError(errors[0].field, errors[0].message);
    setRewardPolicy(next);
    logAction(
      'Updated Reward Policy',
      'system',
      'reward_policy',
      `bonus cap ${next.maxBonusPointsPerAction}, period ${next.periodDays}d, escalate after ${next.escalateWarningsAfter}`
    );
    return next;
  };

  /**
   * Filing a review request writes a record, not a correction. The figure under dispute stays
   * exactly as the metrics module computed it until an officer decides, and a decision that
   * changes a score is made separately as a reasoned, audited adjustment.
   */
  const fileScoreAppeal: AppContextType['fileScoreAppeal'] = ({ metric, periodLabel, reason }) => {
    if (!currentUser) throw new CapabilityError('scores.read');
    guard('scores.read', { id: currentUser.id });
    const errors = validateAppeal({ metric, periodLabel, reason });
    if (errors.length) throw new Error(errors.join(' '));
    const appeal: ScoreAppeal = {
      id: `apl_${Date.now()}`,
      memberId: currentUser.id,
      memberName: currentUser.name,
      metric,
      periodLabel: periodLabel.trim(),
      reason: reason.trim(),
      filedAt: stamp(),
      status: 'open',
    };
    setScoreAppeals((prev) => [appeal, ...prev]);
    logAction(
      'Filed Score Review Request',
      'score',
      appeal.id,
      `${currentUser.name} disputed ${METRIC_DEFINITIONS[metric].label} for ${appeal.periodLabel}`
    );
  };

  const decideScoreAppeal: AppContextType['decideScoreAppeal'] = (id, status, note) => {
    const appeal = scoreAppeals.find((a) => a.id === id);
    if (!appeal) throw new Error('That review request is not in this workspace.');
    if (!currentUser) throw new CapabilityError('scores.adjust');
    const member = users.find((u) => u.id === appeal.memberId);
    guard('scores.adjust', { committeeId: member?.committeeId });
    if (appeal.memberId === currentUser.id) {
      throw new Error('You cannot decide your own review request; another officer must answer it.');
    }
    const decided = decideAppeal(appeal, status, note, currentUser.name, stamp());
    setScoreAppeals((prev) => prev.map((a) => (a.id === id ? decided : a)));
    logAction('Decided Score Review Request', 'score', id, `${decided.status}: ${decided.decisionNote}`);
  };

  /**
   * The recruitment queue is read from the provider, so an approver on any signed-in device
   * decides the same record the applicant created. Local rows only supply questionnaire
   * answers the provider does not carry and requests the provider cannot see.
   */
  const applicationsRef = useRef(applications);
  useEffect(() => {
    applicationsRef.current = applications;
  }, [applications]);

  const refreshRegistrationQueue = useCallback(async () => {
    if (!auth.adapter || !identity) return;
    if (!hasCapability(identity.role, 'registrations.read')) return;
    try {
      const records = await repositories.registrations.listRecords();
      setApplications((prev) => {
        const byRef = new Map(prev.filter((a) => a.authUserId).map((a) => [a.authUserId, a] as const));
        const visible = records.map((r) => applicationFromRecord(r, byRef.get(r.profileId ?? r.id)));
        const fromProvider = new Set(
          records.flatMap((r) => [r.profileId, r.id].filter((v): v is string => Boolean(v)))
        );
        const nextQueue = [...visible, ...prev.filter((a) => !a.authUserId || !fromProvider.has(a.authUserId))];
        queryClient.setQueryData(QUERY_KEYS.registrations, nextQueue);
        return nextQueue;
      });
      setQueueSource('provider');
      setQueueError(null);
    } catch (error) {
      setQueueSource('local');
      setQueueError(error instanceof Error ? error.message : 'The registration queue could not be loaded.');
    }
  }, [auth.adapter, identity, repositories, queryClient]);

  useEffect(() => {
    void refreshRegistrationQueue();
  }, [refreshRegistrationQueue]);

  const refreshCommittees = useCallback(async () => {
    if (!auth.adapter?.listCommittees || !identity) {
      setCommitteeSource({ from: 'local', error: null });
      return;
    }
    try {
      const rows = await repositories.committees.list();
      setCommittees(rows);
      queryClient.setQueryData(QUERY_KEYS.committees, rows);
      setCommitteeSource({ from: 'provider', error: null });
    } catch (error) {
      setCommitteeSource({
        from: 'local',
        error: error instanceof Error ? error.message : 'The committee list could not be loaded.',
      });
    }
  }, [auth.adapter, identity, repositories, queryClient]);

  useEffect(() => {
    void refreshCommittees();
  }, [refreshCommittees]);

  const submitApplication: AppContextType['submitApplication'] = (applicationData) => {
    const newApp: RegistrationApplication = {
      ...applicationData,
      id: `app_${Date.now()}`,
      appliedDate: stamp(),
      status: 'pending',
    };
    setApplications((prev) => {
      const nextList = [newApp, ...prev];
      applicationsRef.current = nextList;
      queryClient.setQueryData(QUERY_KEYS.registrations, nextList);
      return nextList;
    });
    void repositories.registrations.submitLocal(newApp);
    logAction('Application Submitted', 'application', newApp.id, `Application received from ${newApp.fullName}`);
    announce({
      payload: { event: 'account_created', fullName: newApp.fullName, reference: newApp.id },
      recipientId: newApp.authUserId ?? newApp.id,
      recipientName: newApp.fullName,
      recipientEmail: newApp.universityEmail,
      ref: newApp.id,
      title: 'Account created',
      message: `${newApp.fullName}'s account is active; committee placement is still open.`,
      type: 'info',
      link: 'members',
    });
  };

  const updateApplicationStatus: AppContextType['updateApplicationStatus'] = async (id, status, notes, committeeId) => {
    guard('registrations.decide');
    const app = applicationsRef.current.find((a) => a.id === id) ?? applications.find((a) => a.id === id);
    if (!app) {
      throw new Error('That application is no longer in the queue. Refresh to see the latest state.');
    }
    if (app.status === 'accepted' || app.status === 'rejected') {
      throw new Error('This application already has a decision.');
    }
    // A decision is the provider's record first and this browser's copy second, so the
    // account status, welcome mail and audit entry all move from the same transaction. A row
    // with neither identity was captured in this browser only; there is nothing to decide
    // remotely, and it is decided locally the way it always was.
    const linkedToProvider = Boolean(app.requestId || app.authUserId);
    if (auth.adapter && linkedToProvider && (status === 'accepted' || status === 'rejected')) {
      // The RPC locks `esme_registration_requests` by its own id. Passing the profile id here
      // is what used to raise `ESME_NOT_FOUND`; only the local vault, which has no separate
      // request table, may fall back to the account id.
      const targetId = decisionTargetOf(app, auth.adapter.kind);
      if (!targetId) {
        throw new Error(
          'This request has no queue record on the server yet. Refresh the queue before deciding it.'
        );
      }
      const result = await repositories.registrations.decide(
        targetId,
        status === 'accepted' ? 'approve' : 'reject',
        { reason: notes, committeeId }
      );
      if (!result.ok) {
        // The row was removed or another reviewer won the race. Pull the queue so the screen
        // shows the truth, and let the caller render the adapter's refresh-orientated message.
        if (result.code === 'not_found' || result.code === 'already_decided') {
          await refreshRegistrationQueue();
        }
        throw new Error(result.message);
      }
    }
    setApplications((prev) => {
      const nextList = prev.map((a) =>
        a.id === id
          ? {
              ...a,
              status,
              internalNotes: notes !== undefined ? notes : a.internalNotes,
              assignedCommitteeId: committeeId || a.assignedCommitteeId,
              reviewedBy: currentUser?.name ?? 'system',
              reviewedAt: stamp(),
            }
          : a
      );
      applicationsRef.current = nextList;
      queryClient.setQueryData(QUERY_KEYS.registrations, nextList);
      return nextList;
    });
    logAction('Updated Application Status', 'application', id, `Status changed to ${status}`);
    const committeeName = committees.find((c) => c.id === (committeeId || app.assignedCommitteeId))?.name;
    if (status === 'accepted') {
      announce({
        payload: { event: 'account_approved', fullName: app.fullName, loginUrl: appRoot(), committeeName },
        recipientId: app.authUserId ?? app.id,
        recipientName: app.fullName,
        recipientEmail: app.universityEmail,
        ref: app.id,
        title: 'Application approved',
        message: `${app.fullName} was told they can sign in${committeeName ? ` to the ${committeeName}` : ''}.`,
        type: 'success',
        link: 'applications',
      });
    } else if (status === 'rejected') {
      announce({
        payload: { event: 'account_rejected', fullName: app.fullName, reason: notes, reapplyUrl: appRoot() },
        recipientId: app.authUserId ?? app.id,
        recipientName: app.fullName,
        recipientEmail: app.universityEmail,
        ref: app.id,
        title: 'Application rejected',
        message: `${app.fullName} was told their request was not approved${notes ? ' with the reason attached' : ''}.`,
        type: 'warning',
        link: 'applications',
      });
    }
    await refreshRegistrationQueue();
  };

  const updateFormFields: AppContextType['updateFormFields'] = (fields) => {
    guard('cms.settings.global');
    setFormFields(fields);
    logAction('Updated Registration Form Builder', 'cms', 'form_builder', 'Saved registration form schema');
  };

  /**
   * Spec E/F writers. Seasons and objectives are chapter-level claims, so they sit behind
   * `analytics.configure`: super_admin everywhere, a director only inside their own committee.
   */
  const leadershipGuard = (committeeId?: string) => {
    if (!currentUser) throw new CapabilityError('analytics.configure');
    const scope = scopeFor(currentUser.role, 'analytics.configure');
    if (!scope) throw new CapabilityError('analytics.configure');
    if (scope === 'committee' && committeeId !== undefined && committeeId !== currentUser.committeeId) {
      throw new CapabilityError('analytics.configure');
    }
    return scope;
  };

  const okrData = (): OkrData => ({
    tasks,
    submissions,
    applications,
    ledger: scoreLedger,
    users,
    committees,
    events: seasonEvents,
    assessments: skillMatrix,
    audit: auditLogs,
    asOf: new Date().toISOString(),
  });

  const addSeason: AppContextType['addSeason'] = (entry) => {
    leadershipGuard();
    if (!entry.label.trim()) throw new Error('Give the season a label the chapter will recognise.');
    if (entry.startDate >= entry.endDate) throw new Error('A season has to end after it starts.');
    const overlaps = seasons.find((s) => s.startDate <= entry.endDate && entry.startDate <= s.endDate);
    if (overlaps) throw new Error(`This window overlaps ${overlaps.label}, already recorded from ${overlaps.startDate} to ${overlaps.endDate}.`);
    if (entry.status === 'active' && seasons.some((s) => s.status === 'active')) {
      throw new Error('Close the season now marked active before opening another one.');
    }
    const newEntry: ChapterSeason = { ...entry, id: `sea_${Date.now()}`, createdAt: new Date().toISOString() };
    setSeasons((prev) => [...prev, newEntry]);
    logAction('Added Season', 'system', newEntry.id, `${newEntry.label} (${newEntry.startDate} to ${newEntry.endDate}), ${newEntry.status}`);
  };

  const updateSeason: AppContextType['updateSeason'] = (id, updates) => {
    const season = seasons.find((s) => s.id === id);
    if (!season) throw new Error('That season is not in this workspace.');
    leadershipGuard();
    if (season.status === 'closed' && (updates.startDate || updates.endDate)) {
      throw new Error(`${season.label} is closed and keeps its frozen figures; its dates cannot be rewritten.`);
    }
    if (updates.status === 'active' && seasons.some((s) => s.id !== id && s.status === 'active')) {
      throw new Error('Close the season now marked active before opening another one.');
    }
    const nextStart = updates.startDate ?? season.startDate;
    const nextEnd = updates.endDate ?? season.endDate;
    if (nextStart >= nextEnd) throw new Error('A season has to end after it starts.');
    setSeasons((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));
    logAction('Updated Season', 'system', id, `${season.label}: ${Object.keys(updates).join(', ') || 'no field changed'}`);
  };

  /** Closing freezes what the records said that day, including the lines that were not measurable. */
  const closeSeason: AppContextType['closeSeason'] = (id) => {
    const season = seasons.find((s) => s.id === id);
    if (!season) throw new Error('That season is not in this workspace.');
    leadershipGuard();
    if (season.status === 'closed') throw new Error(`${season.label} is already closed.`);
    if (objectives.some((o) => o.seasonId === id) && !season.handover.trim()) {
      throw new Error('Write the handover note before closing: it is what the next season reads about this one.');
    }
    const snapshot = buildSeasonSnapshot(season, okrData());
    const at = new Date().toISOString();
    setSeasons((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'closed' as const, closedAt: at, snapshot } : s)));
    logAction(
      'Closed Season',
      'system',
      id,
      `${season.label} frozen with ${snapshot.lines.length} figure(s); ${snapshot.lines.filter((l) => l.value === 'not measurable').length} were not measurable at closing`
    );
  };

  const addObjective: AppContextType['addObjective'] = (entry) => {
    const season = seasons.find((s) => s.id === entry.seasonId);
    if (!season) throw new Error('Choose a recorded season. An objective without one has no window to be measured in.');
    leadershipGuard(entry.committeeId);
    if (!entry.title.trim()) throw new Error('Name the objective.');
    if (!entry.why.trim()) throw new Error('Say why this matters, not only what will be counted.');
    if (season.endDate < new Date().toISOString().slice(0, 10)) {
      throw new Error(`${season.label} has already ended; an objective written into it now would be measured against a closed window.`);
    }
    const at = new Date().toISOString();
    const newEntry: Objective = { ...entry, id: `obj_${Date.now()}`, ownerName: currentUser?.name ?? 'unknown', createdAt: at, updatedAt: at };
    setObjectives((prev) => [...prev, newEntry]);
    logAction('Added Objective', 'system', newEntry.id, `${newEntry.title} (${season.label})`);
  };

  const deleteObjective: AppContextType['deleteObjective'] = (id) => {
    const objective = objectives.find((o) => o.id === id);
    if (!objective) throw new Error('That objective is not in this workspace.');
    leadershipGuard(objective.committeeId);
    setObjectives((prev) => prev.filter((o) => o.id !== id));
    setKeyResults((prev) => prev.filter((k) => k.objectiveId !== id));
    logAction('Deleted Objective', 'system', id, `${objective.title} and its ${keyResults.filter((k) => k.objectiveId === id).length} key result(s)`);
  };

  const addKeyResult: AppContextType['addKeyResult'] = (entry) => {
    const objective = objectives.find((o) => o.id === entry.objectiveId);
    if (!objective) throw new Error('Choose an objective this key result belongs to.');
    leadershipGuard(entry.committeeId ?? objective.committeeId);
    if (!entry.label.trim()) throw new Error('Describe what will be counted.');
    if (!Number.isFinite(entry.target)) throw new Error('The target has to be a number to measure against.');
    if (entry.baseline !== null && !Number.isFinite(entry.baseline)) throw new Error('A baseline is either a recorded number or nothing at all.');
    const committeeId = entry.scope === 'committee' ? entry.committeeId ?? objective.committeeId : entry.committeeId;
    if (entry.scope === 'committee' && !committeeId) {
      throw new Error('A committee-scoped key result has to name the committee.');
    }
    if (entry.metric === 'committee_load' && entry.scope !== 'committee') {
      throw new Error('Spread is defined per committee, so this key result must be committee-scoped.');
    }
    if (entry.direction === 'decrease' && entry.baseline === null) {
      throw new Error(
        'A falling target needs the starting point it began from, or progress stays unmeasurable. Record the baseline, or leave this as an increase.'
      );
    }
    const newEntry: KeyResult = { ...entry, committeeId, id: `kr_${Date.now()}` };
    setKeyResults((prev) => [...prev, newEntry]);
    logAction('Added Key Result', 'system', newEntry.id, `${newEntry.label} → ${newEntry.target} under ${objective.title}`);
  };

  const deleteKeyResult: AppContextType['deleteKeyResult'] = (id) => {
    const kr = keyResults.find((k) => k.id === id);
    if (!kr) throw new Error('That key result is not in this workspace.');
    const objective = objectives.find((o) => o.id === kr.objectiveId);
    leadershipGuard(kr.committeeId ?? objective?.committeeId);
    setKeyResults((prev) => prev.filter((k) => k.id !== id));
    logAction('Deleted Key Result', 'system', id, kr.label);
  };

  /**
   * Read on demand, never stored: the rollup is the calculation run over the records as they
   * stand, so a closed task moves an objective the next time somebody looks.
   */
  const objectiveRollups: AppContextType['objectiveRollups'] = (seasonId) => {
    const season = seasons.find((s) => s.id === seasonId);
    if (!season) return [];
    const data = okrData();
    return objectives.filter((o) => o.seasonId === seasonId).map((o) => rollupObjective(o, keyResults, data, season));
  };

  const setTheme = (next: 'light' | 'dark' | 'system') => setThemeState(next);


  /**
   * Clears this app's own cache and restores reference content. Never touches a backend.
   * It throws away this browser's copy of every operational table, so it belongs to the same
   * capability as export and restore rather than to whoever can reach the settings screen.
   */
  const resetLocalCache = () => {
    guard('backups.manage');
    ['committees', 'formFields', 'seasonEvents', 'websiteContent', 'publishedContent', 'contentRevisions', 'mediaAssets', 'notifications', 'notificationKeys', 'actionPrefs', 'skillRequirements', 'courses', 'courseCompletions', 'developmentGoals', 'developmentFeedback', 'seasons', 'objectives', 'keyResults'].forEach((key) => {
      try {
        localStorage.removeItem(`ESME_CU_STATE_V2_${key}`);
      } catch {
        /* storage unavailable */
      }
    });
    setCommittees(REFERENCE_COMMITTEES);
    setFormFields(REFERENCE_FORM_FIELDS);
    setWebsiteContent(REFERENCE_WEBSITE_CONTENT);
    setPublishedContent(REFERENCE_WEBSITE_CONTENT);
    setContentRevisions([]);
    setMediaAssets([]);
    // Operational collections return to empty, not to a fictional dataset.
    setSeasonEvents(EMPTY_SEASON_EVENTS);
    setUsers(EMPTY_USERS);
    setTasks(EMPTY_TASKS);
    setSubmissions(EMPTY_SUBMISSIONS);
    setScoreLedger(EMPTY_LEDGER);
    setRewardEntries(EMPTY_REWARDS);
    setRewardPolicy(DEFAULT_REWARD_POLICY);
    setApplications(EMPTY_APPLICATIONS);
    setSkillMatrix(EMPTY_SKILLS);
    setNotifications(EMPTY_NOTIFICATIONS);
    setAuditLogs(EMPTY_AUDIT);
    setScoreAppeals([]);
    setEmittedKeys([]);
    setActionPrefsState(DEFAULT_ACTION_PREFS);
    setSkillRequirements(EMPTY_REQUIREMENTS);
    setCourses(EMPTY_COURSES);
    setCourseCompletions(EMPTY_COMPLETIONS);
    setDevelopmentGoals(EMPTY_GOALS);
    setDevelopmentFeedback(EMPTY_FEEDBACK);
    setSeasons(EMPTY_SEASONS);
    setObjectives(EMPTY_OBJECTIVES);
    setKeyResults(EMPTY_KEY_RESULTS);
    setKpiTargets(EMPTY_KPI_TARGETS);
  };

  /** A snapshot of what this browser holds — the backup capability owns it, and it is not a backend export. */
  const exportDataJSON = () => {
    guard('backups.manage');
    return JSON.stringify(
      {
        schemaVersion: storageVersion(),
        exportedAt: new Date().toISOString(),
        exportedBy: currentUser?.email ?? 'anonymous',
        committees,
        tasks,
        submissions,
        scoreLedger,
        rewardEntries,
        rewardPolicy,
        scoreAppeals,
        applications,
        formFields,
        seasonEvents,
        skillMatrix,
        skillRequirements,
        courses,
        courseCompletions,
        developmentGoals,
        developmentFeedback,
        seasons,
        objectives,
        keyResults,
        notifications,
        auditLogs,
        websiteContent,
        publishedContent,
        contentRevisions,
        mediaAssets,
      },
      null,
      2
    );
  };

  const importDataJSON = (jsonStr: string) => {
    guard('backups.manage');
    try {
      const parsed = JSON.parse(jsonStr) as Partial<Record<string, unknown>>;
      // Committee rows from a foreign or older snapshot can carry the retired cached-name
      // fields; they go through the same normalizer the storage migration uses.
      if (Array.isArray(parsed.committees)) {
        const rows = parsed.committees.map(normalizeCommitteeRow);
        const kept = rows.filter((row): row is Committee => row !== null);
        setCommittees(kept);
        if (kept.length !== rows.length) {
          logAction('Imported Data', 'system', 'import', `${rows.length - kept.length} unreadable committee row(s) skipped during import`);
        }
      }
      if (Array.isArray(parsed.tasks)) setTasks(parsed.tasks as Task[]);
      if (Array.isArray(parsed.submissions)) setSubmissions(parsed.submissions as TaskSubmission[]);
      if (Array.isArray(parsed.scoreLedger)) setScoreLedger(parsed.scoreLedger as ScoreLedgerEntry[]);
      if ('rewardEntries' in parsed) setRewardEntries(asRewardEntries(parsed.rewardEntries));
      if ('rewardPolicy' in parsed) setRewardPolicy(asRewardPolicy(parsed.rewardPolicy));
      if (Array.isArray(parsed.scoreAppeals)) setScoreAppeals(parsed.scoreAppeals as ScoreAppeal[]);
      if (Array.isArray(parsed.applications)) setApplications(parsed.applications as RegistrationApplication[]);
      if (Array.isArray(parsed.formFields)) setFormFields(parsed.formFields as RegistrationFieldConfig[]);
      if (Array.isArray(parsed.seasonEvents)) setSeasonEvents(parsed.seasonEvents as SeasonEvent[]);
      if (Array.isArray(parsed.skillMatrix)) setSkillMatrix(parsed.skillMatrix as SkillMatrixEntry[]);
      if (Array.isArray(parsed.skillRequirements)) setSkillRequirements(parsed.skillRequirements as SkillRequirement[]);
      if (Array.isArray(parsed.courses)) setCourses(parsed.courses as TrainingCourse[]);
      if (Array.isArray(parsed.courseCompletions)) setCourseCompletions(parsed.courseCompletions as CourseCompletion[]);
      if (Array.isArray(parsed.developmentGoals)) setDevelopmentGoals(parsed.developmentGoals as DevelopmentGoal[]);
      if (Array.isArray(parsed.developmentFeedback)) setDevelopmentFeedback(parsed.developmentFeedback as DevelopmentFeedback[]);
      if (Array.isArray(parsed.seasons)) setSeasons(parsed.seasons as ChapterSeason[]);
      if (Array.isArray(parsed.objectives)) setObjectives(parsed.objectives as Objective[]);
      if (Array.isArray(parsed.keyResults)) setKeyResults(parsed.keyResults as KeyResult[]);
      // A snapshot from another device can carry the older page shape; both the draft and the
      // live document are put through the same upgrade the storage migration uses, and a value
      // that is not a page document at all is skipped instead of blanking the site.
      if (parsed.websiteContent) {
        const upgrade = upgradeContentDocument(parsed.websiteContent, REFERENCE_WEBSITE_CONTENT);
        if (upgrade.recognized) setWebsiteContent(upgrade.doc);
      }
      if (parsed.publishedContent) {
        const upgrade = upgradeContentDocument(parsed.publishedContent, REFERENCE_WEBSITE_CONTENT);
        if (upgrade.recognized) setPublishedContent(upgrade.doc);
      }
      if (Array.isArray(parsed.contentRevisions)) setContentRevisions(normalizeRevisionList(parsed.contentRevisions));
      if (Array.isArray(parsed.mediaAssets)) setMediaAssets(normalizeAssetList(parsed.mediaAssets));
      logAction('Imported Data', 'system', 'import', 'Restored a data snapshot');
      return true;
    } catch {
      return false;
    }
  };

  const value: AppContextType = {
    currentUser,
    authStatus: auth.status,
    can,
    users,
    directory: directoryState,
    refreshDirectory,
    addUser,
    updateUser,
    setAccountStatus,
    assignRole,
    deleteUser,
    seedTestAccounts,
    removeTestAccounts,
    committees,
    refreshCommittees,
    committeeSource,
    addCommittee,
    updateCommittee,
    archiveCommittee,
    addCommitteeAssignments,
    removeCommitteeAssignment,
    tasks,
    addTask,
    updateTask,
    archiveTask,
    restoreTask,
    moveTask,
    reviewTask,
    deleteTask,
    submissions,
    addSubmission,
    reviewSubmission,
    startSubmissionReview,
    scoreLedger,
    addManualPointAdjustment,
    rewardEntries,
    rewardPolicy,
    awardBonus,
    issueWarning,
    reverseRewardEntry,
    acknowledgeWarning,
    updateRewardPolicy,
    scoreAppeals,
    fileScoreAppeal,
    decideScoreAppeal,
    applications,
    registrationQueue: { from: queueSource, error: queueError },
    refreshRegistrationQueue,
    submitApplication,
    updateApplicationStatus,
    formFields,
    updateFormFields,
    seasonEvents,
    addSeasonEvent,
    updateSeasonEvent,
    deleteSeasonEvent,
    loadReferenceSeasonPlan,
    skillMatrix,
    updateMemberSkill,
    addMemberSkill,
    skillRequirements,
    addSkillRequirement,
    courses,
    addCourse,
    courseCompletions,
    recordCourseCompletion,
    developmentGoals,
    addDevelopmentGoal,
    updateDevelopmentGoal,
    developmentFeedback,
    addDevelopmentFeedback,
    seasons,
    addSeason,
    updateSeason,
    closeSeason,
    objectives,
    addObjective,
    deleteObjective,
    keyResults,
    addKeyResult,
    deleteKeyResult,
    objectiveRollups,
    kpiTargets,
    upsertKpiTarget,
    notifications,
    markNotificationRead,
    clearAllNotifications,
    email,
    actionPrefs,
    setActionPrefs,
    actionQueue,
    runActionSweep,
    auditLogs,
    logAction,
    websiteContent,
    updateWebsiteContent,
    publishedContent,
    contentRevisions,
    unpublishedChanges,
    publishWebsiteContent,
    discardWebsiteDraft,
    restoreContentRevision,
    mediaLibrary,
    addMediaAsset,
    replaceMediaAsset,
    deleteMediaAsset,
    setImageSlot,
    theme,
    resolvedTheme,
    setTheme,
    resetLocalCache,
    exportDataJSON,
    importDataJSON,
    storageVersion: storageVersion(),
    storageMigration,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useApp = (): AppContextType => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>.');
  return ctx;
};

/**
 * The acting member, for surfaces that only ever render inside <RequireAuth>.
 * Throws instead of inventing a stand-in user, so a session that expired mid-view
 * fails loudly rather than writing rows under the wrong actor.
 */
export const useActor = (): User => {
  const { currentUser } = useApp();
  if (!currentUser) throw new CapabilityError('users.read');
  return currentUser;
};
