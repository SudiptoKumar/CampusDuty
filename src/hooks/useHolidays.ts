import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';

export interface Holiday {
  id: string; user_id: string; name: string;
  start_date: string; end_date: string;
  push_schedule: boolean; notes: string | null;
  created_at: string; updated_at: string;
}
export type HolidayInsert = Omit<Holiday, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type HolidayUpdate = Partial<HolidayInsert>;

export function useHolidays() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['holidays', user?.id],
    queryFn: async (): Promise<Holiday[]> => {
      if (!user) return [];
      const { data, error } = await supabase.from('holidays').select('*')
        .eq('user_id', user.id).order('start_date');
      if (error) return []; // table arrives with migration 0017; never block twin load
      return (data ?? []) as Holiday[];
    },
    enabled: !!user,
  });
}

function useHolidayMutation<T>(fn: (arg: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['holidays'] }),
  });
}

export function useCreateHoliday() {
  const { user } = useAuth();
  return useHolidayMutation(async (holiday: HolidayInsert) => {
    if (!user) throw new Error('Not authenticated');
    const { data, error } = await supabase.from('holidays')
      .insert({ ...holiday, user_id: user.id }).select().single();
    if (error) throw error;
    return data as Holiday;
  });
}

export function useUpdateHoliday() {
  return useHolidayMutation(async ({ id, ...updates }: HolidayUpdate & { id: string }) => {
    const { data, error } = await supabase.from('holidays')
      .update(updates).eq('id', id).select().single();
    if (error) throw error;
    if (!data) throw new Error('Holiday was not changed. It may already be gone.');
    return data as Holiday;
  });
}

export function useDeleteHoliday() {
  return useHolidayMutation(async (id: string) => {
    const { data, error } = await supabase.from('holidays').delete().eq('id', id).select();
    if (error) throw error;
    if (!data || (Array.isArray(data) && data.length === 0)) {
      throw new Error('Holiday was not deleted. It may already be gone.');
    }
  });
}
