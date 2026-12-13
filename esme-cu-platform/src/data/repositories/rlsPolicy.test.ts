import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ALL_ROLES,
  canActOn,
  canReadProfile,
  hasCapability,
  scopeFor,
  type Capability,
  type Role,
} from '../../domain/roles';

const migrationsDir = fileURLToPath(new URL('../../../supabase/migrations/', import.meta.url));
const sql0002 = readFileSync(join(migrationsDir, '0002_functions_rls.sql'), 'utf8');
const sql0014 = readFileSync(join(migrationsDir, '0014_task_management.sql'), 'utf8');
const sql0022 = readFileSync(join(migrationsDir, '0022_storage_buckets.sql'), 'utf8');

const COMM_A = '11111111-1111-4111-8111-111111111111';
const COMM_B = '22222222-2222-4222-8222-222222222222';

const actor = (role: Role, id: string, committeeId?: string) => ({ role, id, committeeId });

describe('positive and negative RLS & capability scope checks per role', () => {
  it('member: positive self/own-committee access and negative cross-committee isolation', () => {
    const memberA = actor('member', 'usr_a1', COMM_A);

    // Positive: own committee tasks, own submissions, own scores; members have no directory `users.read` grant
    expect(canActOn(memberA, 'tasks.read', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(memberA, 'tasks.write', { id: 'usr_a1', committeeId: COMM_A })).toBe(true);
    expect(canActOn(memberA, 'submissions.create', { id: 'usr_a1' })).toBe(true);
    expect(canActOn(memberA, 'submissions.read', { id: 'usr_a1' })).toBe(true);
    expect(canActOn(memberA, 'scores.read', { id: 'usr_a1' })).toBe(true);
    expect(canReadProfile(memberA, { id: 'usr_a1', committeeId: COMM_A })).toBe(false);

    // Negative: cannot read another committee's rows or another member's profile/submissions/scores
    expect(canActOn(memberA, 'tasks.read', { committeeId: COMM_B })).toBe(false);
    expect(canActOn(memberA, 'tasks.write', { id: 'usr_b1', committeeId: COMM_B })).toBe(false);
    expect(canActOn(memberA, 'submissions.read', { id: 'usr_b1', committeeId: COMM_B })).toBe(false);
    expect(canActOn(memberA, 'submissions.review', { id: 'usr_b1', committeeId: COMM_B })).toBe(false);
    expect(canActOn(memberA, 'scores.read', { id: 'usr_b1', committeeId: COMM_B })).toBe(false);
    expect(canReadProfile(memberA, { id: 'usr_b1', committeeId: COMM_B })).toBe(false);
    expect(canReadProfile(memberA, { id: 'usr_a2', committeeId: COMM_A })).toBe(false);
    expect(hasCapability('member', 'registrations.read')).toBe(false);
    expect(hasCapability('member', 'cms.media.manage')).toBe(false);
  });

  it('head: positive own-committee leadership and negative cross-committee / admin escalation', () => {
    const headA = actor('head', 'usr_head_a', COMM_A);

    // Positive
    expect(canReadProfile(headA, { id: 'usr_a1', committeeId: COMM_A })).toBe(true);
    expect(canActOn(headA, 'tasks.write', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(headA, 'tasks.assign', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(headA, 'submissions.read', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(headA, 'submissions.review', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(headA, 'rewards.write', { committeeId: COMM_A })).toBe(true);

    // Negative: cannot read/write another committee's rows or delete tasks or assign roles
    expect(canReadProfile(headA, { id: 'usr_b1', committeeId: COMM_B })).toBe(false);
    expect(canActOn(headA, 'tasks.write', { committeeId: COMM_B })).toBe(false);
    expect(canActOn(headA, 'submissions.read', { committeeId: COMM_B })).toBe(false);
    expect(canActOn(headA, 'submissions.review', { committeeId: COMM_B })).toBe(false);
    expect(canActOn(headA, 'scores.read', { committeeId: COMM_B })).toBe(false);
    expect(hasCapability('head', 'tasks.delete')).toBe(false);
    expect(hasCapability('head', 'users.role.assign')).toBe(false);
  });

  it('director: positive own-committee governance and negative cross-committee writes', () => {
    const directorA = actor('director', 'usr_dir_a', COMM_A);

    // Positive
    expect(canReadProfile(directorA, { id: 'usr_a1', committeeId: COMM_A })).toBe(true);
    expect(canActOn(directorA, 'committees.write', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(directorA, 'tasks.write', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(directorA, 'submissions.read', { committeeId: COMM_A })).toBe(true);
    expect(canActOn(directorA, 'registrations.read', { committeeId: COMM_A })).toBe(true);

    // Negative: cannot touch Committee B rows or global admin settings
    expect(canReadProfile(directorA, { id: 'usr_b1', committeeId: COMM_B })).toBe(false);
    expect(canActOn(directorA, 'committees.write', { committeeId: COMM_B })).toBe(false);
    expect(canActOn(directorA, 'tasks.write', { committeeId: COMM_B })).toBe(false);
    expect(canActOn(directorA, 'submissions.read', { committeeId: COMM_B })).toBe(false);
    expect(canActOn(directorA, 'registrations.read', { committeeId: COMM_B })).toBe(false);
    expect(hasCapability('director', 'registrations.decide')).toBe(false);
    expect(hasCapability('director', 'users.role.assign')).toBe(false);
  });

  it('hr_manager: positive chapter-wide people ops and negative task/submission/CMS/role writes', () => {
    const hr = actor('hr_manager', 'usr_hr');

    // Positive
    expect(canReadProfile(hr, { id: 'usr_b1', committeeId: COMM_B })).toBe(true);
    expect(canActOn(hr, 'registrations.read', { committeeId: COMM_B })).toBe(true);
    expect(canActOn(hr, 'registrations.decide', { committeeId: COMM_B })).toBe(true);
    expect(canActOn(hr, 'users.suspend', { committeeId: COMM_B })).toBe(true);

    // Negative
    expect(hasCapability('hr_manager', 'tasks.write')).toBe(false);
    expect(hasCapability('hr_manager', 'submissions.review')).toBe(false);
    expect(hasCapability('hr_manager', 'users.role.assign')).toBe(false);
    expect(hasCapability('hr_manager', 'users.delete')).toBe(false);
    expect(hasCapability('hr_manager', 'cms.media.manage')).toBe(false);
    expect(hasCapability('hr_manager', 'audit.read')).toBe(false);
  });

  it('moderator: positive registrations/CMS/audit and negative role/user-mutation/rewards writes', () => {
    const mod = actor('moderator', 'usr_mod');

    expect(canReadProfile(mod, { id: 'usr_b1', committeeId: COMM_B })).toBe(true);
    expect(hasCapability('moderator', 'registrations.decide')).toBe(true);
    expect(hasCapability('moderator', 'cms.media.manage')).toBe(true);
    expect(hasCapability('moderator', 'audit.read')).toBe(true);

    expect(hasCapability('moderator', 'users.role.assign')).toBe(false);
    expect(hasCapability('moderator', 'users.delete')).toBe(false);
    expect(hasCapability('moderator', 'tasks.write')).toBe(false);
    expect(hasCapability('moderator', 'rewards.write')).toBe(false);
  });

  it('high_board: positive read-all/CMS/events/rewards and negative user-role/settings/task writes', () => {
    const hb = actor('high_board', 'usr_hb');

    expect(canReadProfile(hb, { id: 'usr_b1', committeeId: COMM_B })).toBe(true);
    expect(hasCapability('high_board', 'cms.media.manage')).toBe(true);
    expect(hasCapability('high_board', 'events.write')).toBe(true);
    expect(hasCapability('high_board', 'rewards.write')).toBe(true);

    expect(hasCapability('high_board', 'users.role.assign')).toBe(false);
    expect(hasCapability('high_board', 'users.suspend')).toBe(false);
    expect(hasCapability('high_board', 'tasks.write')).toBe(false);
    expect(hasCapability('high_board', 'settings.manage')).toBe(false);
  });

  it('super_admin: holds all governance and operational capabilities', () => {
    const admin = actor('super_admin', 'usr_admin');
    const required: Capability[] = [
      'users.role.assign',
      'users.delete',
      'committees.archive',
      'tasks.delete',
      'scores.adjust',
      'rewards.configure',
      'backups.manage',
      'cms.media.manage',
    ];
    for (const cap of required) {
      expect(canActOn(admin, cap, { committeeId: COMM_B })).toBe(true);
    }
    expect(ALL_ROLES.every((r) => scopeFor(r, 'committees.read') === 'all')).toBe(true);
  });

  it('SQL RLS policies in 0002, 0014, and 0022 enforce committee & self boundaries', () => {
    expect(sql0002).toContain("id = esme_current_profile_id() or esme_reaches_profile(id, 'users.read')");
    expect(sql0002).toContain("esme_reaches_committee(committee_id, 'tasks.read')");
    expect(sql0002).toContain("esme_reaches_profile(profile_id, 'submissions.read')");
    expect(sql0014).toContain("esme_reaches_committee(committee_id, 'tasks.delete')");

    // 0022 Storage bucket policies isolate task-attachments by committee & uploader and recruitment-cv by applicant/HR
    expect(sql0022).toContain("esme_reaches_committee(\n        esme_storage_uuid_segment((storage.foldername(name))[1]),\n        'submissions.read'\n      )");
    expect(sql0022).toContain("(storage.foldername(name))[3] = esme_current_profile_id()::text");
    expect(sql0022).toContain("(storage.foldername(name))[1] = esme_current_profile_id()::text");
    expect(sql0022).toContain("esme_has_capability('registrations.read')");
    expect(sql0022).toContain("esme_has_capability('cms.media.manage')");
  });
});
