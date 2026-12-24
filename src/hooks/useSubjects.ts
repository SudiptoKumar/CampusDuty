import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapSubject } from '@/lib/api';
import {
  applyOptimistic, beginOptimistic, invalidateLists, patchById,
  removeById, replaceTempById, rollbackOptimistic, tempId,
  upsertById, type OptimisticContext,
} from '@/lib/optimistic';
import type { Database } from '@/integrations/supabase/types';

type Subject = Database['public']['Tables']['subjects']['Row'];
type SubjectInsert = Database['public']['Tables']['subjects']['Insert'];
type SubjectUpdate = Database['public']['Tables']['subjects']['Update'];
type Ctx = OptimisticContext & { tempId?: string };

// A subject rename/delete also changes class rows (joined subject
// name) and subject-teacher links, so settle invalidates those
// lists too instead of leaving them stale until reload.
const SUBJECT_KEYS = [
  ['subjects'], ['classes'], ['subject-teachers'], ['all-subject-teachers'],
  ['grades'],
];

function subjectBody(input: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name;
  if (input.color !== undefined) body.color = input.color;
  if (input.room !== undefined) body.room = input.room;
  if (input.icon !== undefined) body.icon = input.icon;
  if (input.teacher_id !== undefined) body.teacherId = input.teacher_id;
  return body;
}

export function useSubjects() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['subjects', user?.id],
    queryFn: async (): Promise<Subject[]> => {
      if (!user) return [];
      const data = await apiFetch<{ subjects: Record<string, unknown>[] }>('/api/subjects');
      return data.subjects.map((s) => mapSubject(s) as unknown as Subject);
    },
    enabled: !!user,
    retry: 1,
    staleTime: 60 * 1000,
  });
}

export function useSubject(id: string | undefined) {
  const { data: subjects, isLoading, error } = useSubjects();
  return {
    data: id ? subjects?.find((s) => s.id === id) ?? null : null,
    isLoading,
    error,
  };
}

export function useCreateSubject() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (subject: Omit<SubjectInsert, 'user_id'>) => {
      if (!user) throw new Error('Not authenticated');
      const data = await apiFetch<{ subject: Record<string, unknown> }>('/api/subjects', {
        body: subjectBody(subject as Record<string, unknown>),
      });
      return mapSubject(data.subject) as unknown as Subject;
    },
    onMutate: async (subject): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, SUBJECT_KEYS);
      if (!user) return ctx;
      const id = tempId('subject');
      const now = new Date().toISOString();
      applyOptimistic<Subject>(queryClient, ['subjects'], (list) =>
        upsertById(list, {
          id,
          user_id: user.id,
          name: subject.name,
          color: subject.color ?? '#15803d',
          icon: subject.icon ?? null,
          room: subject.room ?? null,
          teacher_id: subject.teacher_id ?? null,
          created_at: now,
          updated_at: now,
        }),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (created, _subject, ctx) => {
      if (ctx?.tempId) {
        applyOptimistic<Subject>(queryClient, ['subjects'], (list) =>
          replaceTempById(list, ctx.tempId!, created),
        );
      }
      toast.success('Subject created');
    },
    onError: (error, _subject, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to create subject: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, SUBJECT_KEYS),
  });
}

export function useUpdateSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: SubjectUpdate & { id: string }) => {
      const data = await apiFetch<{ subject: Record<string, unknown> }>(`/api/subjects/${id}`, {
        method: 'PATCH', body: subjectBody(updates as Record<string, unknown>),
      });
      return mapSubject(data.subject) as unknown as Subject;
    },
    onMutate: async ({ id, ...updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, SUBJECT_KEYS, `subject-${id}`);
      applyOptimistic<Subject>(queryClient, ['subjects'], (list) =>
        patchById(list, id, updates as Partial<Subject>),
      );
      return ctx;
    },
    onSuccess: (updated) => {
      applyOptimistic<Subject>(queryClient, ['subjects'], (list) =>
        upsertById(list, updated),
      );
      toast.success('Subject updated');
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update subject: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, SUBJECT_KEYS),
  });
}

export function useDeleteSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiFetch(`/api/subjects/${id}`, { method: 'DELETE' });
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, SUBJECT_KEYS, `subject-${id}`);
      applyOptimistic<Subject>(queryClient, ['subjects'], (list) => removeById(list, id));
      return ctx;
    },
    onSuccess: () => { toast.success('Subject deleted'); },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete subject: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, SUBJECT_KEYS),
  });
}
