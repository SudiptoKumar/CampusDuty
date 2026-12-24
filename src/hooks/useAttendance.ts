import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import type { Database } from '@/integrations/supabase/types';
import {
  applyOptimistic, beginOptimistic, invalidateLists, patchById,
  removeById, replaceTempById, rollbackOptimistic, tempId, upsertById,
  type OptimisticContext,
} from '@/lib/optimistic';
type Ctx = OptimisticContext & { tempId?: string };
const KEY = ['attendance'];

type Attendance = Database['public']['Tables']['attendance']['Row'];
type AttendanceInsert = Database['public']['Tables']['attendance']['Insert'];
type AttendanceUpdate = Database['public']['Tables']['attendance']['Update'];

export function useAttendance() {
  const { user } = useAuth();
  
  return useQuery({
    queryKey: ['attendance', user?.id],
    queryFn: async () => {
      if (!user) return [];
      
      const { data, error } = await supabase
        .from('attendance')
        .select('*')
        .eq('user_id', user.id)
        .order('date', { ascending: false });
      
      if (error) throw error;
      return data as Attendance[];
    },
    enabled: !!user,
    // Attendance drives Overview %: never serve a stale cached
    // list on mount (stale 0%), and retry a transient first-load
    // failure (auth token/bootstrap race) instead of caching it.
    staleTime: 0,
    refetchOnMount: 'always',
    retry: 2,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
  });
}

export function useAttendanceBySubject(subjectId: string | undefined) {
  const { data: attendance } = useAttendance();
  return attendance?.filter((a) => a.subject_id === subjectId) ?? [];
}

export function useCreateAttendance() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  
  return useMutation({
    mutationFn: async (record: Omit<AttendanceInsert, 'user_id'>) => {
      if (!user) throw new Error('Not authenticated');
      
      const { data, error } = await supabase
        .from('attendance')
        .insert({ ...record, user_id: user.id })
        .select()
        .single();
      
      if (error) throw error;
      return data;
    },
    onMutate: async (record): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, [KEY]);
      const id = tempId('attendance');
      applyOptimistic<Attendance>(queryClient, KEY, (list) =>
        upsertById(list, { ...record, id, user_id: user?.id, created_at: new Date().toISOString() } as Attendance));
      return { ...ctx, tempId: id };
    },
    onSuccess: (data, _record, ctx) => {
      if (ctx?.tempId && data) applyOptimistic<Attendance>(queryClient, KEY, (list) => replaceTempById(list, ctx.tempId!, data as Attendance));
      toast.success('Attendance recorded');
    },
    onError: (error, _record, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to record attendance: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, [KEY]),
  });
}

export function useUpdateAttendance() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: async ({ id, ...updates }: AttendanceUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('attendance')
        .update(updates)
        .eq('id', id)
        .select()
        .single();
      
      if (error) throw error;
      return data;
    },
    onMutate: async ({ id, ...updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, [KEY], `attendance-${id}`);
      applyOptimistic<Attendance>(queryClient, KEY, (list) => patchById(list, id, updates as Partial<Attendance>));
      return ctx;
    },
    onSuccess: () => { toast.success('Attendance updated'); },
    onError: (error, _vars, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update attendance: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, [KEY]),
  });
}

export function useDeleteAttendance() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, count } = await supabase
        .from('attendance')
        .delete()
        .eq('id', id);
      if (error) throw error;
      const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
      if (rows === 0 && (count === undefined || count === 0)) {
        throw new Error('Attendance record was not deleted. It may already be gone.');
      }
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, [KEY], `attendance-${id}`);
      applyOptimistic<Attendance>(queryClient, KEY, (list) => removeById(list, id));
      return ctx;
    },
    onSuccess: () => { toast.success('Attendance record deleted'); },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete attendance: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, [KEY]),
  });
}

// Calculate attendance stats for a subject
export function calculateAttendanceStats(records: Attendance[]) {
  const present = records.filter((a) => a.status === 'present').length;
  const absent = records.filter((a) => a.status === 'absent' && !a.excused).length;
  const excused = records.filter((a) => a.excused).length;
  const total = records.length;
  const rate = total > 0 ? (present / total) * 100 : 100;
  
  return { present, absent, excused, total, rate };
}
