import type { AuthAdapter } from '../../auth/types';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { createLocalRepositories } from './local';
import { createSupabaseRepositories } from './supabase';
import type { RepositoryBundle } from './types';

export * from './types';
export * from './realtime';

/**
 * Resolves the active repository bundle:
 * - Supabase Postgres + RLS when `adapter.kind === 'supabase'` and a client is configured.
 * - LocalStorage fallback when running in local development / test mode.
 */
export function createRepositories(adapter: AuthAdapter | null): RepositoryBundle {
  if (adapter?.kind === 'supabase') {
    const supabase = getSupabaseClient();
    if (supabase) {
      return createSupabaseRepositories(supabase, adapter);
    }
  }
  return createLocalRepositories(adapter);
}
