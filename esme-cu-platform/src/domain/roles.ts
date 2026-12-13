import type { Role } from '../types';

export type { Role };

export type Capability =
  | 'users.read'
  | 'users.create'
  | 'users.update'
  | 'users.delete'
  | 'users.role.assign'
  | 'users.suspend'
  | 'registrations.read'
  | 'registrations.decide'
  | 'committees.read'
  | 'committees.write'
  | 'committees.archive'
  | 'tasks.read'
  | 'tasks.write'
  | 'tasks.assign'
  | 'tasks.delete'
  | 'submissions.read'
  | 'submissions.review'
  | 'submissions.create'
  | 'scores.read'
  | 'scores.adjust'
  | 'events.read'
  | 'events.write'
  | 'skills.read'
  | 'skills.manage'
  | 'analytics.configure'
  | 'cms.settings.global'
  | 'cms.content.write'
  | 'cms.content.publish'
  | 'cms.media.manage'
  | 'notifications.manage'
  | 'audit.read'
  | 'settings.manage'
  | 'integrations.manage'
  | 'backups.manage'
  | 'rewards.read'
  | 'rewards.write'
  | 'rewards.configure';

/**
 * `all` — every record.
 * `committee` — records belonging to the actor's committee.
 * `self` — only the actor's own records.
 */
export type Scope = 'all' | 'committee' | 'self';

/** Ordered strongest-first; used for display and for the "never target a superior" rule. */
export const ALL_ROLES: Role[] = [
  'super_admin',
  'high_board',
  'moderator',
  'hr_manager',
  'director',
  'head',
  'member',
];

/** Display names only — never an authority. */
export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super Administrator',
  high_board: 'High Board',
  moderator: 'IT Moderator',
  hr_manager: 'HR Manager',
  director: 'Committee Director',
  head: 'Team Head',
  member: 'Member',
};

/** Roles that hold privileged power. Only a Super Admin may grant or revoke them. */
export const PRIVILEGED_ROLES: Role[] = ['super_admin', 'high_board', 'director', 'head', 'moderator', 'hr_manager'];

/**
 * Seniority, for the rule that nobody may direct an action at someone above themselves.
 * Committee leadership is deliberately absent: a Head seat is not a rank.
 */
export const ROLE_RANK: Record<Role, number> = {
  super_admin: 100,
  high_board: 80,
  moderator: 70,
  hr_manager: 60,
  director: 50,
  head: 40,
  member: 10,
};

/** The single pre-provisioned administrator. Email/username identify it; the provider authenticates it. */
export const PRIMARY_ADMIN = {
  email: 'kareemeltemsah7@gmail.com',
  username: 'temsah1',
} as const;

type Matrix = Partial<Record<Role, Partial<Record<Capability, Scope>>>>;

const MATRIX: Matrix = {
  super_admin: {
    'users.read': 'all',
    'users.create': 'all',
    'users.update': 'all',
    'users.delete': 'all',
    'users.role.assign': 'all',
    'users.suspend': 'all',
    'registrations.read': 'all',
    'registrations.decide': 'all',
    'committees.read': 'all',
    'committees.write': 'all',
    'committees.archive': 'all',
    'tasks.read': 'all',
    'tasks.write': 'all',
    'tasks.assign': 'all',
    'tasks.delete': 'all',
    'submissions.read': 'all',
    'submissions.review': 'all',
    'submissions.create': 'self',
    'scores.read': 'all',
    'scores.adjust': 'all',
    'events.read': 'all',
    'events.write': 'all',
    'skills.read': 'all',
    'skills.manage': 'all',
    'analytics.configure': 'all',
    'cms.settings.global': 'all',
    'cms.content.write': 'all',
    'cms.content.publish': 'all',
    'cms.media.manage': 'all',
    'notifications.manage': 'all',
    'audit.read': 'all',
    'settings.manage': 'all',
    'integrations.manage': 'all',
    'backups.manage': 'all',
    'rewards.read': 'all',
    'rewards.write': 'all',
    'rewards.configure': 'all',
  },
  high_board: {
    'users.read': 'all',
    'registrations.read': 'all',
    'committees.read': 'all',
    'tasks.read': 'all',
    'submissions.read': 'all',
    'submissions.review': 'all',
    'scores.read': 'all',
    'events.read': 'all',
    // Season Planner management (0013). Scoped to the plan: it buys no users/settings capability.
    'events.write': 'all',
    // Content suite (0015): the website CMS, the media library and publishing. Still no
    // users.role.assign, users.suspend, settings.manage, integrations.manage or backups.manage.
    'cms.settings.global': 'all',
    'cms.content.write': 'all',
    'cms.content.publish': 'all',
    'cms.media.manage': 'all',
    'skills.read': 'all',
    'analytics.configure': 'all',
    'notifications.manage': 'all',
    'audit.read': 'all',
    'rewards.read': 'all',
    'rewards.write': 'all',
  },
  moderator: {
    'users.read': 'all',
    'registrations.read': 'all',
    'registrations.decide': 'all',
    'committees.read': 'all',
    'tasks.read': 'all',
    'submissions.read': 'all',
    'submissions.review': 'all',
    'scores.read': 'all',
    'events.read': 'all',
    // Season Planner management (0013), as high_board: the plan only, no other write capability.
    'events.write': 'all',
    'cms.settings.global': 'all',
    'cms.content.write': 'all',
    'cms.content.publish': 'all',
    'cms.media.manage': 'all',
    'notifications.manage': 'all',
    'audit.read': 'all',
  },
  /**
   * People operations for the whole chapter: recruiting, the directory, placement and attendance
   * of effort. Every grant below is a people module. The absences are the boundary — no finance,
   * no CMS, no audit, no settings, no `users.role.assign` (an HR Manager cannot create another HR
   * Manager), no `users.delete` (deactivation only) and no write into anyone's plan, tasks or
   * review queue: `tasks.read`, `submissions.read`, `events.read` and `scores.read` are the whole
   * of what they see of other committees' work.
   */
  hr_manager: {
    'users.read': 'all',
    'users.create': 'all',
    'users.update': 'all',
    'users.suspend': 'all',
    'registrations.read': 'all',
    'registrations.decide': 'all',
    'committees.read': 'all',
    'committees.write': 'all',
    'tasks.read': 'all',
    'submissions.read': 'all',
    'scores.read': 'all',
    'events.read': 'all',
    'skills.read': 'all',
    'analytics.configure': 'all',
    'notifications.manage': 'all',
    'rewards.read': 'all',
    'rewards.write': 'all',
  },
  director: {
    'users.read': 'committee',
    'users.update': 'committee',
    'registrations.read': 'committee',
    'committees.read': 'all',
    'committees.write': 'committee',
    'tasks.read': 'all',
    'tasks.write': 'committee',
    'tasks.assign': 'committee',
    'submissions.read': 'committee',
    'submissions.review': 'committee',
    'submissions.create': 'self',
    'scores.read': 'committee',
    'events.read': 'all',
    'events.write': 'committee',
    'skills.read': 'committee',
    'skills.manage': 'committee',
    'analytics.configure': 'committee',
    'cms.content.write': 'committee',
    'rewards.read': 'committee',
    'rewards.write': 'committee',
  },
  head: {
    'users.read': 'committee',
    'committees.read': 'all',
    'tasks.read': 'all',
    'tasks.write': 'committee',
    'tasks.assign': 'committee',
    'submissions.read': 'committee',
    'submissions.review': 'committee',
    'submissions.create': 'self',
    'scores.read': 'committee',
    'events.read': 'all',
    'skills.read': 'committee',
    'cms.content.write': 'committee',
    'rewards.read': 'committee',
    'rewards.write': 'committee',
  },
  member: {
    'committees.read': 'all',
    'tasks.read': 'committee',
    'tasks.write': 'self',
    'submissions.read': 'self',
    'submissions.create': 'self',
    'scores.read': 'self',
    'events.read': 'all',
    'skills.read': 'self',
    'rewards.read': 'self',
  },
};

export function scopeFor(role: Role, capability: Capability): Scope | null {
  return MATRIX[role]?.[capability] ?? null;
}

export function hasCapability(role: Role, capability: Capability): boolean {
  return scopeFor(role, capability) !== null;
}

export function capabilitiesFor(role: Role): Capability[] {
  return Object.keys(MATRIX[role] ?? {}) as Capability[];
}

/**
 * Committee-scoped capabilities only apply when the actor actually belongs to the
 * target committee. `self`-scoped capabilities apply only to the actor's own records.
 */
export function canActOn(
  actor: { role: Role; id: string; committeeId?: string },
  capability: Capability,
  target: { id?: string; committeeId?: string } = {}
): boolean {
  const scope = scopeFor(actor.role, capability);
  if (scope === null) return false;
  if (scope === 'all') return true;
  if (scope === 'self') return target.id === undefined || target.id === actor.id;
  if (actor.committeeId === undefined) return false;
  return target.committeeId === undefined || target.committeeId === actor.committeeId;
}

/**
 * Whether this actor may read this profile in the directory.
 *
 * Mirrors `esme_reaches_profile(id, 'users.read')` (0002:180): `all` reads the chapter, a
 * committee-scoped role reads its own committee plus itself, and an account with no committee
 * does not acquire one by looking. A member holds no `users.read` grant at all.
 */
export function canReadProfile(
  actor: { role: Role; id: string; committeeId?: string },
  target: { id: string; committeeId?: string }
): boolean {
  const scope = scopeFor(actor.role, 'users.read');
  if (scope === 'all') return true;
  if (scope === 'self') return target.id === actor.id;
  if (scope === 'committee') {
    return target.id === actor.id || (actor.committeeId !== undefined && target.committeeId === actor.committeeId);
  }
  return false;
}

export function isPrimaryAdmin(account: { email?: string; username?: string }): boolean {
  const email = account.email?.trim().toLowerCase();
  const username = account.username?.trim().toLowerCase();
  return email === PRIMARY_ADMIN.email || username === PRIMARY_ADMIN.username.toLowerCase();
}

export type RoleChangeRejection =
  | { allowed: true }
  | { allowed: false; reason: string };

/** Server-side privilege-escalation rules. Mirrored by the RLS policies in supabase/migrations. */
export function validateRoleChange(
  actor: { role: Role; id: string },
  target: { id: string; role: Role },
  nextRole: Role,
  targetIsPrimaryAdmin = false
): RoleChangeRejection {
  if (!hasCapability(actor.role, 'users.role.assign')) {
    return { allowed: false, reason: 'Only a Super Admin may change roles.' };
  }
  // Holding the capability is not a licence to use it on yourself: a role change is decided by
  // someone else, so no account — including a Super Admin — can raise or drop its own privileges.
  if (target.id === actor.id) {
    return { allowed: false, reason: 'You cannot change your own role.' };
  }
  if (targetIsPrimaryAdmin && nextRole !== 'super_admin') {
    return { allowed: false, reason: 'The primary Super Admin account cannot be demoted.' };
  }
  if (targetIsPrimaryAdmin && target.id !== actor.id) {
    return { allowed: false, reason: 'The primary Super Admin account is protected.' };
  }
  const grantsPrivilege = PRIVILEGED_ROLES.includes(nextRole);
  if (grantsPrivilege && actor.role !== 'super_admin') {
    return { allowed: false, reason: 'Only a Super Admin may grant a privileged role.' };
  }
  if (nextRole === 'super_admin' && actor.role !== 'super_admin') {
    return { allowed: false, reason: 'Only a Super Admin may create another Super Admin.' };
  }
  return { allowed: true };
}

/** Roles an applicant may request through public registration — never a privileged role. */
export const PUBLIC_REGISTRATION_ROLE: Role = 'member';

export class CapabilityError extends Error {
  constructor(capability: Capability) {
    super(`Not permitted: your role does not grant "${capability}".`);
    this.name = 'CapabilityError';
  }
}
