import { QueryClient } from '@tanstack/react-query';

/**
 * One query client configuration for the whole app.
 *
 * Before this, `new QueryClient()` defaults meant staleTime 0 and
 * retry 3: every remount, tab focus, and reconnect refetched every
 * list (visible flicker as counts/rows jumped) and a failing
 * request retried three times before the skeleton ever resolved.
 * Mutations already default to no retry, which matters for
 * toggles/deletes: a replayed toggle would undo the user's tap.
 *
 * Freshness is still guaranteed where it counts: every list
 * mutation applies an optimistic cache update and invalidates on
 * settle, and invalidation always refetches regardless of
 * staleTime. staleTime only stops redundant background refetches
 * of data that is already on screen.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30 * 1000,
        gcTime: 10 * 60 * 1000,
        retry: 1,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

export const queryClient = createQueryClient();
