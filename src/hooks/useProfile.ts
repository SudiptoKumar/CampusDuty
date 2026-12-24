import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapProfile } from '@/lib/api';
import { profilePatchBody } from '@/integrations/supabase/client';
import { applyProfileUpdate, revertProfileUpdate } from './profileOptimistic';
import { createProfileSaveQueue } from './profileSaveQueue';
import type { Database } from '@/integrations/supabase/types';

type Profile = Database['public']['Tables']['profiles']['Row'];
type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

const profileSaveQueue = createProfileSaveQueue<Profile>(async (body) => {
  const data = await apiFetch<{ profile: Record<string, unknown> }>('/api/profile', {
    method: 'PATCH', body,
  });
  return mapProfile(data.profile) as unknown as Profile;
});

export function useProfile() {
  const { user, authVerified } = useAuth();
  return useQuery({
    queryKey: ['profile', user?.id],
    queryFn: async (): Promise<Profile | null> => {
      if (!user) return null;
      const data = await apiFetch<{ profile: Record<string, unknown> }>('/api/profile');
      return mapProfile(data.profile) as unknown as Profile;
    },
    enabled: !!user && authVerified,
    retry: 0,
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const queryKey = ['profile', user?.id] as const;
  return useMutation({
    mutationFn: async (updates: ProfileUpdate) => {
      if (!user) throw new Error('Not authenticated');
      const body = profilePatchBody(updates as Record<string, unknown>);
      if (Object.keys(body).length === 0) return null as unknown as Profile;
      // Debounced + sequential: burst autosaves merge, last value
      // per field wins, never parallel PATCHes racing each other.
      return profileSaveQueue.enqueue(body);
    },
    // Flip the UI immediately; the PATCH saves in the background.
    // No invalidate/refetch on success: the optimistic value already
    // matches what was sent, and a refetch was what made every
    // Settings/privacy toggle feel stuck. A later mount/focus
    // refetch reconciles with the server.
    onMutate: async (updates) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Profile | null>(queryKey);
      queryClient.setQueryData<Profile | null>(queryKey, (old) =>
        applyProfileUpdate(old as Record<string, unknown> | null, updates as Record<string, unknown>) as Profile | null);
      return { previous };
    },
    onError: (error, updates, context) => {
      queryClient.setQueryData<Profile | null>(queryKey, (old) =>
        revertProfileUpdate(
          old as Record<string, unknown> | null,
          context?.previous as Record<string, unknown> | null | undefined,
          updates as Record<string, unknown>,
        ) as Profile | null);
      toast.error('Failed to save settings: ' + error.message);
    },
  });
}

