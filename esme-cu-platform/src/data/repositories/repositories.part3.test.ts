// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createLocalRepositories } from './local';
import { createSupabaseRepositories } from './supabase';
import { subscribeToOperationalRealtime } from './realtime';
import type { AuthAdapter } from '../../auth/types';
import { REFERENCE_WEBSITE_CONTENT } from '../../data/referenceContent';

function mockAdapter(): AuthAdapter {
  return {
    kind: 'supabase',
    warningBanner: '',
    restore: vi.fn().mockResolvedValue(null),
    signIn: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockReturnValue(() => {}),
    register: vi.fn(),
    requestPasswordReset: vi.fn(),
    confirmPasswordReset: vi.fn(),
    listRegistrations: vi.fn().mockResolvedValue([]),
    listAccounts: vi.fn().mockResolvedValue([]),
    listCommittees: vi.fn().mockResolvedValue([]),
    decideRegistration: vi.fn().mockResolvedValue({ ok: true }),
    setAccountStatus: vi.fn().mockResolvedValue({ ok: true }),
    assignRole: vi.fn().mockResolvedValue({ ok: true }),
    seedTestAccounts: vi.fn(),
    removeTestAccounts: vi.fn(),
    requiresPrimaryAdminBootstrap: vi.fn().mockResolvedValue(false),
    bootstrapPrimaryAdmin: vi.fn(),
    readEmailPreferences: vi.fn().mockResolvedValue(null),
    saveEmailPreferences: vi.fn().mockResolvedValue({ ok: true }),
    reportSignIn: vi.fn().mockResolvedValue(undefined),
    awardBonus: vi.fn(),
    issueWarning: vi.fn(),
    reverseRewardEntry: vi.fn(),
    acknowledgeWarning: vi.fn(),
  };
}

describe('Part 3 repositories (local fallback & Supabase mappings)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('supports local fallback CRUD for seasonEvents, cms, skills, kpiTargets, notifications, and audit', async () => {
    const repos = createLocalRepositories(null);

    // Season Events
    const createdEvt = await repos.seasonEvents.create({
      title: 'EMSC Summit',
      category: 'Major Event',
      dateOrQuarter: 'Q2 2026',
      status: 'Planned',
      targetMetric: '300 attendees',
      responsibleCommittee: 'Technical & Engineering',
      description: 'Annual symposium',
      isPublic: true,
    });
    expect((await repos.seasonEvents.list()).map((e) => e.id)).toContain(createdEvt.id);
    const updatedEvt = await repos.seasonEvents.update(createdEvt.id, { status: 'Confirmed' });
    expect(updatedEvt.status).toBe('Confirmed');
    await repos.seasonEvents.remove(createdEvt.id);
    expect((await repos.seasonEvents.list()).map((e) => e.id)).not.toContain(createdEvt.id);

    // CMS & Media
    await repos.cms.saveDraft(REFERENCE_WEBSITE_CONTENT);
    const pubRev = await repos.cms.publish(
      REFERENCE_WEBSITE_CONTENT,
      {
        id: 'rev_1',
        savedAt: '2026-12-01T10:00:00Z',
        actorId: 'u_hb',
        actorName: 'Board Member',
        label: 'Initial publish',
        document: REFERENCE_WEBSITE_CONTENT,
        changes: ['hero.title'],
      },
      'u_hb',
    );
    expect(pubRev.id).toBe('rev_1');
    const savedMedia = await repos.cms.saveMediaAsset({
      id: 'med_1',
      name: 'banner.png',
      src: '/branding/banner.png',
      kind: 'png',
      mime: 'image/png',
      bytes: 1024,
      alt: 'Banner',
      origin: 'library',
      addedAt: '2026-12-01T10:00:00Z',
    });
    expect(savedMedia.name).toBe('banner.png');
    const cmsState = await repos.cms.loadState();
    expect(cmsState.published).not.toBeNull();
    expect(cmsState.media.map((m) => m.id)).toContain('med_1');

    // Skills & KPI Targets
    const sk = await repos.skills.create({
      memberId: 'u1',
      memberName: 'Member',
      committeeId: 'c1',
      skillName: 'Materials Science',
      level: 'L2',
      lastAssessment: '2026-12-01',
      assessorName: 'Head',
      evidence: 'Lab report verified',
      improvementGoal: 'Reach L3',
    });
    expect((await repos.skills.list()).map((s) => s.id)).toContain(sk.id);

    const kpi = await repos.kpiTargets.upsert({
      season: '2026-2027',
      metric: 'Technical Workshops',
      target: 12,
      actual: 6,
    });
    expect(kpi.target).toBe(12);
    expect((await repos.kpiTargets.list()).some((k) => k.metric === 'Technical Workshops')).toBe(true);

    // Notifications
    await repos.notifications.create(
      {
        id: 'notif_1',
        title: 'Task assigned',
        message: 'Check queue',
        type: 'info',
        timestamp: '2026-12-01 10:00',
        read: false,
      },
      'u1',
    );
    await repos.notifications.markRead('notif_1');
    expect((await repos.notifications.list()).find((n) => n.id === 'notif_1')?.read).toBe(true);
  });

  it('maps Supabase Part 3 repositories to exact Postgres tables and columns', async () => {
    const operations: { table: string; op: string; payload?: unknown }[] = [];

    const profileId = '11111111-1111-4111-8111-111111111111';
    const committeeId = '22222222-2222-4222-8222-222222222222';
    const pageId = '33333333-3333-4333-8333-333333333333';
    const eventId = '44444444-4444-4444-8444-444444444444';
    const mediaId = '55555555-5555-4555-8555-555555555555';
    const kpiId = '66666666-6666-4666-8666-666666666666';
    const skillId = '77777777-7777-4777-8777-777777777777';
    const notifId = '88888888-8888-4888-8888-888888888888';

    const makeChain = (table: string) => {
      const resultRows = (): Record<string, unknown>[] => {
        switch (table) {
          case 'esme_season_events':
            return [
              {
                id: eventId,
                title: 'Field Trip',
                category: 'Field Campaign',
                date_or_quarter: 'Q1 2027',
                status: 'Planned',
                target_metric: '50 students',
                responsible_committee: 'Technical',
                description: 'Plant tour',
                is_public: true,
              },
            ];
          case 'esme_content_pages':
            return [{ id: pageId, body: REFERENCE_WEBSITE_CONTENT, published: true }];
          case 'esme_settings':
            return [{ value: REFERENCE_WEBSITE_CONTENT }];
          case 'esme_content_revisions':
            return [{ id: 9, body: REFERENCE_WEBSITE_CONTENT, saved_by: profileId, saved_at: '2026-12-01T00:00:00Z', note: 'Live' }];
          case 'esme_media':
            return [
              {
                id: mediaId,
                storage_path: '/branding/banner.png',
                file_name: 'banner.png',
                content_type: 'image/png',
                byte_size: 2048,
                alt_text: 'Banner',
                created_at: '2026-12-01T00:00:00Z',
              },
            ];
          case 'esme_skill_matrix':
            return [
              {
                id: skillId,
                profile_id: profileId,
                committee_id: committeeId,
                skill_name: 'Materials Science',
                level: 'L3',
                last_assessment: '2026-12-01',
                assessor_id: profileId,
                evidence: 'Verified lab work',
                improvement_goal: 'Lead workshop',
              },
            ];
          case 'esme_kpi_targets':
            return [
              {
                id: kpiId,
                season: '2026-2027',
                metric: 'Active Members',
                target: 120,
                actual: 90,
                measured_at: '2026-12-01T00:00:00Z',
                measured_by: profileId,
                source: 'dashboard',
              },
            ];
          case 'esme_notifications':
            return [
              {
                id: notifId,
                title: 'Submission reviewed',
                message: 'Approved with comments',
                type: 'success',
                link: 'tasks',
                read_at: null,
                created_at: '2026-12-01T12:00:00Z',
              },
            ];
          case 'esme_audit_log':
            return [
              {
                id: 42,
                actor_id: profileId,
                actor_name: 'Kareem',
                actor_role: 'super_admin',
                action: 'ROLE_UPDATED',
                target_type: 'profile',
                target_id: profileId,
                details: 'Updated member role',
                recorded_at: '2026-12-01T12:00:00Z',
              },
            ];
          default:
            return [];
        }
      };

      const singleRow = (): Record<string, unknown> => resultRows()[0] ?? {};

      const chain: Record<string, unknown> = {
        select: () => chain,
        insert: (payload: unknown) => {
          operations.push({ table, op: 'insert', payload });
          return chain;
        },
        update: (payload: unknown) => {
          operations.push({ table, op: 'update', payload });
          return chain;
        },
        upsert: (payload: unknown) => {
          operations.push({ table, op: 'upsert', payload });
          return chain;
        },
        delete: () => {
          operations.push({ table, op: 'delete' });
          return chain;
        },
        eq: () => chain,
        order: () => chain,
        limit: () => chain,
        single: async () => ({ data: singleRow(), error: null }),
        maybeSingle: async () => ({ data: singleRow(), error: null }),
        then: (resolve: (val: { data: Record<string, unknown>[]; error: null }) => void) => {
          resolve({ data: resultRows(), error: null });
        },
      };
      return chain;
    };

    const fakeSupabase = {
      from: (table: string) => {
        operations.push({ table, op: 'from' });
        return makeChain(table);
      },
      rpc: async () => ({ data: null, error: null }),
    } as unknown as SupabaseClient;

    const repos = createSupabaseRepositories(fakeSupabase, mockAdapter());

    const events = await repos.seasonEvents.list();
    expect(events).toHaveLength(1);
    await repos.seasonEvents.create({
      title: 'Workshop',
      category: 'Workshop',
      dateOrQuarter: 'Q2 2027',
      status: 'Planned',
      targetMetric: '40',
      responsibleCommittee: 'IT',
      description: 'Desc',
      isPublic: true,
    });
    await repos.seasonEvents.remove(eventId);
    expect(operations.some((o) => o.table === 'esme_season_events' && o.op === 'insert')).toBe(true);
    expect(operations.some((o) => o.table === 'esme_season_events' && o.op === 'delete')).toBe(true);

    const cmsState = await repos.cms.loadState();
    expect(cmsState.published).not.toBeNull();
    expect(cmsState.revisions[0].id).toBe('9');
    expect(cmsState.media[0].id).toBe(mediaId);

    await repos.cms.publish(
      REFERENCE_WEBSITE_CONTENT,
      {
        id: 'local_rev',
        savedAt: '2026-12-01T00:00:00Z',
        actorId: profileId,
        actorName: 'Board',
        label: 'Publish note',
        document: REFERENCE_WEBSITE_CONTENT,
        changes: [],
      },
      profileId,
    );
    expect(operations.some((o) => o.table === 'esme_content_pages' && o.op === 'upsert')).toBe(true);
    expect(operations.some((o) => o.table === 'esme_content_revisions' && o.op === 'insert')).toBe(true);

    const skills = await repos.skills.list();
    expect(skills[0].level).toBe('L3');
    await repos.skills.create(
      {
        memberId: profileId,
        memberName: 'Kareem',
        committeeId,
        skillName: 'Materials Science',
        level: 'L3',
        lastAssessment: '2026-12-01',
        assessorName: 'Head',
        evidence: 'Done',
        improvementGoal: 'L4',
      },
      profileId,
    );
    expect(operations.some((o) => o.table === 'esme_skill_matrix' && o.op === 'upsert')).toBe(true);

    const kpis = await repos.kpiTargets.list();
    expect(kpis[0].actual).toBe(90);
    await repos.kpiTargets.upsert({ season: '2026-2027', metric: 'Active Members', target: 120, actual: 95 }, profileId);
    expect(operations.some((o) => o.table === 'esme_kpi_targets' && o.op === 'upsert')).toBe(true);

    const notifs = await repos.notifications.list(profileId);
    expect(notifs[0].read).toBe(false);
    await repos.notifications.markRead(notifId);
    expect(operations.some((o) => o.table === 'esme_notifications' && o.op === 'update')).toBe(true);

    const auditLogs = await repos.audit.list();
    expect(auditLogs[0].targetType).toBe('user');
    expect(auditLogs[0].action).toBe('ROLE_UPDATED');
  });

  it('subscribes to esme_season_events and esme_notifications in realtime helper', () => {
    const listeners: Record<string, () => void> = {};
    const channelMock = {
      on: vi.fn((_ev: string, filter: { table: string }, cb: () => void) => {
        listeners[filter.table] = cb;
        return channelMock;
      }),
      subscribe: vi.fn(() => channelMock),
    };
    const supabase = {
      channel: vi.fn(() => channelMock),
      removeChannel: vi.fn(),
    } as unknown as SupabaseClient;

    const onSeasonEventsChange = vi.fn();
    const onNotificationsChange = vi.fn();
    const unsub = subscribeToOperationalRealtime(supabase, {
      onSeasonEventsChange,
      onNotificationsChange,
    });

    listeners['esme_season_events']?.();
    listeners['esme_notifications']?.();
    expect(onSeasonEventsChange).toHaveBeenCalledTimes(1);
    expect(onNotificationsChange).toHaveBeenCalledTimes(1);

    unsub();
    expect((supabase as unknown as { removeChannel: ReturnType<typeof vi.fn> }).removeChannel).toHaveBeenCalled();
  });
});
