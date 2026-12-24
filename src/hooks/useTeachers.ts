import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  applyOptimistic, beginOptimistic, invalidateLists, patchById,
  removeById, replaceTempById, rollbackOptimistic, tempId,
  upsertById, type OptimisticContext,
} from '@/lib/optimistic';
import type { Database } from '@/integrations/supabase/types';

type Teacher = Database['public']['Tables']['teachers']['Row'];
type TeacherInsert = Database['public']['Tables']['teachers']['Insert'];
type TeacherUpdate = Database['public']['Tables']['teachers']['Update'];
type Ctx = OptimisticContext & { tempId?: string };

// Teacher changes show up in subject/class teacher links too.
const TEACHER_KEYS = [
  ['teachers'], ['subject-teachers'], ['all-subject-teachers'],
  ['class_teachers'], ['class_teachers_by_subject'], ['subjects'],
];

function assertChanged(data: unknown, count: number | undefined): void {
  const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
  if (rows === 0 && (count === undefined || count === 0)) {
    throw new Error('Teacher was not changed. It may already be gone.');
  }
}

export function useTeachers() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ['teachers', user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase
        .from('teachers')
        .select('*')
        .eq('user_id', user.id)
        .order('last_name');

      if (error) throw error;
      return data as Teacher[];
    },
    enabled: !!user,
  });
}

export function useCreateTeacher() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (teacher: Omit<TeacherInsert, 'user_id'>) => {
      if (!user) throw new Error('Not authenticated');

      const { data, error } = await supabase
        .from('teachers')
        .insert({ ...teacher, user_id: user.id })
        .select()
        .single();

      if (error) throw error;
      return data as Teacher;
    },
    onMutate: async (teacher): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TEACHER_KEYS);
      if (!user) return ctx;
      const id = tempId('teacher');
      const now = new Date().toISOString();
      applyOptimistic<Teacher>(queryClient, ['teachers'], (list) =>
        upsertById(list, {
          id,
          user_id: user.id,
          first_name: teacher.first_name,
          last_name: teacher.last_name,
          email: teacher.email ?? null,
          phone: teacher.phone ?? null,
          address: teacher.address ?? null,
          office_hours: teacher.office_hours ?? null,
          website: teacher.website ?? null,
          created_at: now,
          updated_at: now,
        }),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (created, _teacher, ctx) => {
      if (ctx?.tempId) {
        applyOptimistic<Teacher>(queryClient, ['teachers'], (list) =>
          replaceTempById(list, ctx.tempId!, created),
        );
      }
      toast.success('Teacher added');
    },
    onError: (error, _teacher, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to add teacher: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TEACHER_KEYS),
  });
}

export function useUpdateTeacher() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: TeacherUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('teachers')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return data as Teacher;
    },
    onMutate: async ({ id, ...updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TEACHER_KEYS, `teacher-${id}`);
      applyOptimistic<Teacher>(queryClient, ['teachers'], (list) =>
        patchById(list, id, updates as Partial<Teacher>),
      );
      return ctx;
    },
    onSuccess: (updated) => {
      applyOptimistic<Teacher>(queryClient, ['teachers'], (list) => upsertById(list, updated));
      toast.success('Teacher updated');
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update teacher: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TEACHER_KEYS),
  });
}

export function useDeleteTeacher() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, count } = await supabase
        .from('teachers')
        .delete()
        .eq('id', id);

      if (error) throw error;
      assertChanged(data, count);
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TEACHER_KEYS, `teacher-${id}`);
      applyOptimistic<Teacher>(queryClient, ['teachers'], (list) => removeById(list, id));
      return ctx;
    },
    onSuccess: () => { toast.success('Teacher deleted'); },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete teacher: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TEACHER_KEYS),
  });
}
