import type { SupabaseClient } from '@supabase/supabase-js';

export type OperationalRealtimeHandlers = {
  onTasksChange?: () => void;
  onSubmissionsChange?: () => void;
  onRegistrationsChange?: () => void;
  onChatInsert?: () => void;
  onSeasonEventsChange?: () => void;
  onNotificationsChange?: () => void;
};

/**
 * Subscribes to Supabase Realtime `postgres_changes` for live workspace updates.
 *
 * Realtime acts solely as a refresh signal: RLS SELECT policies still govern every subsequent
 * read, so an unauthorized client cannot learn hidden rows from a subscription.
 */
export function subscribeToOperationalRealtime(
  supabase: SupabaseClient | null,
  handlers: OperationalRealtimeHandlers
): () => void {
  if (!supabase) return () => {};

  const channel = supabase
    .channel(`esme-workspace-${Math.random().toString(36).slice(2, 10)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'esme_tasks' }, () => {
      handlers.onTasksChange?.();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'esme_submissions' }, () => {
      handlers.onSubmissionsChange?.();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'esme_registration_requests' }, () => {
      handlers.onRegistrationsChange?.();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'esme_chat_messages' }, () => {
      handlers.onChatInsert?.();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'esme_season_events' }, () => {
      handlers.onSeasonEventsChange?.();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'esme_notifications' }, () => {
      handlers.onNotificationsChange?.();
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
