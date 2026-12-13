// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepositories, subscribeToOperationalRealtime } from './index';
import { createSupabaseRepositories } from './supabase';
import type { AuthAdapter } from '../../auth/types';

function mockAdapter(kind: 'local-dev' | 'supabase'): AuthAdapter {
  return {
    kind,
    warningBanner: '',
    restore: vi.fn().mockResolvedValue(null),
    signIn: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockReturnValue(() => {}),
    register: vi.fn(),
    requestPasswordReset: vi.fn(),
    confirmPasswordReset: vi.fn(),
    listRegistrations: vi.fn().mockResolvedValue([]),
    listAccounts: vi.fn().mockResolvedValue([
      {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'member@esme-cu.edu',
        username: 'member1',
        displayName: 'Member One',
        role: 'member',
        status: 'active',
        committeeId: '22222222-2222-4222-8222-222222222222',
        createdAt: '2026-10-01',
      },
    ]),
    listCommittees: vi.fn().mockResolvedValue([
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Technical & Engineering',
        shortCode: 'T&E',
        description: '',
        assignments: [],
        objectives: [],
        subTeams: [],
        isPublic: true,
        status: 'active',
        category: 'technical',
      },
    ]),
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

describe('repository factory & Supabase table/RPC mappings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('uses local fallback repositories when no Supabase project is configured', async () => {
    const repos = createRepositories(mockAdapter('local-dev'));
    expect(repos.mode).toBe('local');
    expect(repos.tasks.source).toBe('local');

    const created = await repos.tasks.create(
      {
        title: 'Local fallback task',
        description: 'Stored locally in dev mode',
        committeeId: 'comm_te',
        committeeName: 'T&E',
        assigneeIds: ['u1'],
        assigneeNames: ['User One'],
        createdById: 'u0',
        createdByName: 'Head',
        priority: 'medium',
        points: 25,
        startDate: '2026-10-01',
        deadline: '2026-10-15',
        status: 'assigned',
        acceptanceCriteria: ['Criteria'],
        category: 'general',
      },
      'u0'
    );

    const listed = await repos.tasks.list();
    expect(listed.map((t) => t.id)).toContain(created.id);
  });

  it('maps Supabase repository reads & RPC writes to exact schema tables and functions', async () => {
    const queriedTables: string[] = [];
    const calledRpcs: { fn: string; args: unknown }[] = [];

    const makeChain = (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        insert: () => chain,
        update: () => chain,
        delete: () => chain,
        eq: () => chain,
        order: () => chain,
        single: async () => ({
          data:
            table === 'esme_tasks'
              ? {
                  id: '33333333-3333-4333-8333-333333333333',
                  title: 'Test SQL Task',
                  description: 'Desc',
                  committee_id: '22222222-2222-4222-8222-222222222222',
                  created_by: '11111111-1111-4111-8111-111111111111',
                  priority: 'high',
                  points: 50,
                  starts_on: '2026-10-01',
                  deadline: '2026-10-20',
                  status: 'assigned',
                  acceptance_criteria: [],
                  reference_links: [],
                  category: 'general',
                  created_at: '2026-10-01T00:00:00Z',
                }
              : { id: '44444444-4444-4444-8444-444444444444', submitted_at: '2026-10-02T00:00:00Z' },
          error: null,
        }),
        then: (resolve: (val: { data: unknown[]; error: null }) => void) => {
          const rows =
            table === 'esme_committee_rosters'
              ? [{ committee_id: '22222222-2222-4222-8222-222222222222', member_count: 14 }]
              : table === 'esme_member_scores'
                ? [{ profile_id: '11111111-1111-4111-8111-111111111111', total_points: 75, approved_tasks_count: 2 }]
                : [];
          resolve({ data: rows, error: null });
        },
      };
      return chain;
    };

    const fakeSupabase = {
      from: (table: string) => {
        queriedTables.push(table);
        return makeChain(table);
      },
      rpc: async (fn: string, args: unknown) => {
        calledRpcs.push({ fn, args });
        return { data: null, error: null };
      },
    } as unknown as import('@supabase/supabase-js').SupabaseClient;

    const repos = createSupabaseRepositories(fakeSupabase, mockAdapter('supabase'));
    expect(repos.mode).toBe('provider');

    const committees = await repos.committees.list();
    expect(committees[0].memberCount).toBe(14);

    const members = await repos.members.list();
    expect(members[0].totalPoints).toBe(75);
    expect(members[0].approvedTasksCount).toBe(2);

    await repos.members.updateProfile('11111111-1111-4111-8111-111111111111', { phone: '0100' }, {
      committeeChanged: true,
      committeeId: '22222222-2222-4222-8222-222222222222',
      subTeam: 'NDT',
    });
    expect(calledRpcs.some((r) => r.fn === 'esme_set_account_committee')).toBe(true);

    await repos.submissions.review({
      submissionId: '44444444-4444-4444-8444-444444444444',
      taskId: '33333333-3333-4333-8333-333333333333',
      decision: 'approved',
      feedback: 'Solid work',
      awardedPoints: 50,
      reviewerName: 'Director',
      reviewedAt: '2026-10-03',
      idempotencyKey: 'review_key_1',
    });
    expect(calledRpcs.some((r) => r.fn === 'esme_record_review')).toBe(true);
    expect(queriedTables).toContain('esme_committee_rosters');
    expect(queriedTables).toContain('esme_member_scores');
  });

  it('subscribes and unsubscribes Supabase Realtime channels cleanly', () => {
    const subscribedTables: string[] = [];
    const removeChannel = vi.fn().mockResolvedValue('ok');
    const channelObj = {
      on: (_type: string, filter: { table: string }, _cb: () => void) => {
        subscribedTables.push(filter.table);
        return channelObj;
      },
      subscribe: () => channelObj,
    };
    const fakeSupabase = {
      channel: () => channelObj,
      removeChannel,
    } as unknown as import('@supabase/supabase-js').SupabaseClient;

    const unsubscribe = subscribeToOperationalRealtime(fakeSupabase, {});
    expect(subscribedTables).toEqual([
      'esme_tasks',
      'esme_submissions',
      'esme_registration_requests',
      'esme_chat_messages',
      'esme_season_events',
      'esme_notifications',
    ]);
    unsubscribe();
    expect(removeChannel).toHaveBeenCalledTimes(1);
  });
});
