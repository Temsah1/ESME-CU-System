import { describe, expect, it, vi } from 'vitest';
import {
  collectLocalStorageSnapshot,
  planLocalToPostgresMigration,
  runLocalToPostgresMigration,
} from './postgresMigration';

const TASK_ID = '11111111-1111-4111-8111-111111111111';
const COMM_ID = '22222222-2222-4222-8222-222222222222';
const SUB_ID = '33333333-3333-4333-8333-333333333333';
const MEMBER_ID = '44444444-4444-4444-8444-444444444444';

describe('localStorage -> Postgres migration utility', () => {
  it('runs dry-run mode without touching any Supabase client', async () => {
    const upsertSpy = vi.fn();
    const fakeSupabase = {
      from: () => ({ upsert: upsertSpy }),
    } as unknown as import('@supabase/supabase-js').SupabaseClient;

    const report = await runLocalToPostgresMigration({
      snapshot: {
        committees: [
          { id: COMM_ID, name: 'Technical & Engineering', shortCode: 'T&E', category: 'technical' },
        ],
        tasks: [
          {
            id: TASK_ID,
            title: 'NDT Workshop Prep',
            committeeId: COMM_ID,
            assigneeIds: [MEMBER_ID],
            priority: 'high',
            points: 50,
            status: 'assigned',
          },
          {
            id: 'task_non_uuid',
            title: 'Legacy Local Task',
            committeeId: 'comm_te',
          },
        ],
        submissions: [
          {
            id: SUB_ID,
            taskId: TASK_ID,
            memberId: MEMBER_ID,
            version: 1,
            description: 'Uploaded lab slides',
            proposedPoints: 50,
            status: 'submitted',
          },
        ],
      },
      supabase: fakeSupabase,
      dryRun: true,
    });

    expect(report.mode).toBe('dry-run');
    expect(report.totalReadyRows).toBe(4); // 1 committee + 1 task + 1 assignment + 1 submission
    expect(report.totalSkippedRows).toBe(1); // non-UUID task skipped cleanly
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('collects V2 keys from storage and applies idempotent upserts when dryRun is false', async () => {
    const store = new Map<string, string>([
      ['ESME_CU_SCHEMA_VERSION', 'v6'],
      [
        'ESME_CU_STATE_V2_committees',
        JSON.stringify([{ id: COMM_ID, name: 'Media & Content', shortCode: 'M&C', category: 'media' }]),
      ],
    ]);
    const snapshot = collectLocalStorageSnapshot({
      getItem: (k) => store.get(k) ?? null,
    });
    const plan = planLocalToPostgresMigration(snapshot);
    expect(plan.tables.find((t) => t.table === 'esme_committees')?.readyCount).toBe(1);

    const upsertCalls: string[] = [];
    const fakeSupabase = {
      from: (table: string) => ({
        upsert: async () => {
          upsertCalls.push(table);
          return { error: null };
        },
      }),
    } as unknown as import('@supabase/supabase-js').SupabaseClient;

    const applied = await runLocalToPostgresMigration({
      snapshot,
      supabase: fakeSupabase,
      dryRun: false,
    });

    expect(applied.mode).toBe('applied');
    expect(applied.errors).toEqual([]);
    expect(upsertCalls).toEqual(['esme_committees']);
  });
});
