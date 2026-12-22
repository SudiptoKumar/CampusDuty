import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapProfile } from '@/lib/api';
import { profilePatchBody } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

type Profile = Database['public']['Tables']['profiles']['Row'];
type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

export function useProfile() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['profile', user?.id],
    queryFn: async (): Promise<Profile | null> => {
      if (!user) return null;
      const data = await apiFetch<{ profile: Record<string, unknown> }>('/api/profile');
      return mapProfile(data.profile) as unknown as Profile;
    },
    enabled: !!user,
    retry: 1,
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (updates: ProfileUpdate) => {
      if (!user) throw new Error('Not authenticated');
      const body = profilePatchBody(updates as Record<string, unknown>);
      if (Object.keys(body).length === 0) return null as unknown as Profile;
      const data = await apiFetch<{ profile: Record<string, unknown> }>('/api/profile', {
        method: 'PATCH', body,
      });
      return mapProfile(data.profile) as unknown as Profile;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      toast.success('Settings saved');
    },
    onError: (error) => {
      toast.error('Failed to save settings: ' + error.message);
    },
  });
}
