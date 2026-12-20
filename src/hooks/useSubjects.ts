import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapSubject } from '@/lib/api';
import type { Database } from '@/integrations/supabase/types';

type Subject = Database['public']['Tables']['subjects']['Row'];
type SubjectInsert = Database['public']['Tables']['subjects']['Insert'];
type SubjectUpdate = Database['public']['Tables']['subjects']['Update'];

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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      toast.success('Subject created');
    },
    onError: (error) => toast.error('Failed to create subject: ' + error.message),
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      toast.success('Subject updated');
    },
    onError: (error) => toast.error('Failed to update subject: ' + error.message),
  });
}

export function useDeleteSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiFetch(`/api/subjects/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      toast.success('Subject deleted');
    },
    onError: (error) => toast.error('Failed to delete subject: ' + error.message),
  });
}
