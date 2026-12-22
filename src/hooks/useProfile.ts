import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapProfile } from '@/lib/api';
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
      const u = updates as Record<string, unknown>;
      const body: Record<string, unknown> = {};
      if (u.name !== undefined) body.name = u.name;
      if (u.avatar_url !== undefined) body.avatarUrl = u.avatar_url;
      if (u.theme !== undefined) body.theme = u.theme;
      if (u.primary_color !== undefined) body.primaryColor = u.primary_color;
      if (u.start_of_week !== undefined) body.startOfWeek = u.start_of_week;
      if (u.show_weekends !== undefined) body.showWeekends = u.show_weekends;
      if (u.default_class_duration !== undefined) {
        body.defaultClassDuration = u.default_class_duration;
      }
      if (u.class_alert_minutes !== undefined) {
        body.classAlertMinutes = u.class_alert_minutes;
      }
      if (u.profile_setup_completed !== undefined) {
        body.profileSetupCompleted = u.profile_setup_completed;
      }
      if (Object.keys(body).length === 0) {
        throw new Error('This profile field is not migrated to the new database yet.');
      }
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
