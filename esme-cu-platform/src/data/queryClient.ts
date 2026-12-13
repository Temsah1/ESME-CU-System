import React, { useContext } from 'react';
import { QueryClient, QueryClientContext, QueryClientProvider } from '@tanstack/react-query';

export const QUERY_KEYS = {
  tasks: ['esme', 'tasks'] as const,
  submissions: ['esme', 'submissions'] as const,
  members: ['esme', 'members'] as const,
  committees: ['esme', 'committees'] as const,
  registrations: ['esme', 'registrations'] as const,
  seasonEvents: ['esme', 'seasonEvents'] as const,
  cmsState: ['esme', 'cms', 'state'] as const,
  cmsPublished: ['esme', 'cms', 'published'] as const,
  skills: ['esme', 'skills'] as const,
  kpiTargets: ['esme', 'kpiTargets'] as const,
  notifications: ['esme', 'notifications'] as const,
  auditLog: ['esme', 'auditLog'] as const,
  chatConversations: ['esme', 'chat', 'conversations'] as const,
  chatMessages: (conversationId: string) => ['esme', 'chat', 'messages', conversationId] as const,
} as const;

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

const fallbackQueryClient = createAppQueryClient();

/**
 * Ensures a `QueryClientProvider` is present even when `AppProvider` is mounted directly inside
 * unit/component tests without the top-level `<App />` wrapper.
 */
export const EnsureQueryClientProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const existing = useContext(QueryClientContext);
  if (existing) return React.createElement(React.Fragment, null, children);
  return React.createElement(QueryClientProvider, { client: fallbackQueryClient }, children);
};
