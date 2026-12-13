import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { configurationProblems } from '../auth/supabaseAdapter';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export type SupabaseEnv = {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
};

/**
 * Shared browser-safe Supabase client singleton.
 *
 * Reads ONLY the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` variables and refuses
 * malformed URLs or secret/service-role keys via `configurationProblems`.
 */
export function getSupabaseClient(env: SupabaseEnv = import.meta.env as SupabaseEnv): SupabaseClient | null {
  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  const key = env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
  if (!url || !key) return null;

  const problems = configurationProblems(url, key);
  if (problems.length > 0) {
    throw new Error(problems.join(' '));
  }

  const cacheId = `${url}::${key}`;
  if (cachedClient && cachedKey === cacheId) {
    return cachedClient;
  }

  cachedClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedKey = cacheId;
  return cachedClient;
}

export function resetSupabaseClientCache(): void {
  cachedClient = null;
  cachedKey = '';
}
