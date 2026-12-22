import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapTask, taskBody } from '@/lib/api';
import type { Database } from '@/integrations/supabase/types';

type Task = Database['public']['Tables']['tasks']['Row'];
type TaskInsert = Database['public']['Tables']['tasks']['Insert'];
type TaskUpdate = Database['public']['Tables']['tasks']['Update'];

async function createTask(task: Record<string, unknown>): Promise<Task> {
  const data = await apiFetch<{ task: Record<string, unknown> }>('/api/tasks', {
    body: taskBody(task, 'create'),
  });
  return mapTask(data.task) as unknown as Task;
}
async function patchTask(id: string, updates: Record<string, unknown>): Promise<Task> {
  const data = await apiFetch<{ task: Record<string, unknown> }>(`/api/tasks/${id}`, {
    method: 'PATCH', body: taskBody(updates),
  });
  return mapTask(data.task) as unknown as Task;
}

export function useTasks() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['tasks', user?.id],
    queryFn: async (): Promise<Task[]> => {
      if (!user) return [];
      const data = await apiFetch<{ tasks: Record<string, unknown>[] }>('/api/tasks');
      return data.tasks.map((t) => mapTask(t) as unknown as Task);
    },
    enabled: !!user,
    retry: 1,
    staleTime: 60 * 1000,
  });
}

export function usePendingTasks() {
  const { data: tasks } = useTasks();
  return tasks?.filter((t) => !t.is_completed).sort(
    (a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime()
  ) ?? [];
}

export function useCompletedTasks() {
  const { data: tasks } = useTasks();
  return tasks?.filter((t) => t.is_completed).sort(
    (a, b) => new Date(b.due_date).getTime() - new Date(a.due_date).getTime()
  ) ?? [];
}

export function useCreateTask() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (task: Omit<TaskInsert, 'user_id'>) => {
      if (!user) throw new Error('Not authenticated');
      return createTask(task as Record<string, unknown>);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Task created');
    },
    onError: (error) => toast.error('Failed to create task: ' + error.message),
  });
}

export function useUpdateTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: TaskUpdate & { id: string }) =>
      patchTask(id, updates as Record<string, unknown>),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tasks'] }),
    onError: (error) => toast.error('Failed to update task: ' + error.message),
  });
}

export function useToggleTaskComplete() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ id, is_completed }: { id: string; is_completed: boolean }) =>
      patchTask(id, { is_completed }),
    onSuccess: async (data) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      if (data.is_completed) {
        toast.success('Task completed!');
        const rule = (data as unknown as Record<string, unknown>).recurrence_rule as string | null;
        if (rule && user) {
          const nextDate = calculateNextDate(data.due_date, rule);
          if (nextDate) {
            await createTask({
              title: data.title, subject_id: data.subject_id, due_date: nextDate,
              due_time: data.due_time, type: data.type, priority: data.priority,
              notes: data.notes, recurrence_rule: rule,
            });
            queryClient.invalidateQueries({ queryKey: ['tasks'] });
            toast.success('Next recurring task created');
          }
        }
      }
    },
    onError: (error) => toast.error('Failed to update task: ' + error.message),
  });
}

function calculateNextDate(currentDate: string, rule: string): string | null {
  const date = new Date(currentDate);
  switch (rule) {
    case 'daily': date.setDate(date.getDate() + 1); break;
    case 'weekly': date.setDate(date.getDate() + 7); break;
    case 'monthly': date.setMonth(date.getMonth() + 1); break;
    default: return null;
  }
  return date.toISOString().split('T')[0];
}

export function useBulkUpdateTasks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, updates }: { ids: string[]; updates: TaskUpdate }) => {
      for (const id of ids) await patchTask(id, updates as Record<string, unknown>);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Tasks updated');
    },
    onError: (error) => toast.error('Failed to update tasks: ' + error.message),
  });
}

export function useBulkDeleteTasks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Tasks deleted');
    },
    onError: (error) => toast.error('Failed to delete tasks: ' + error.message),
  });
}

export function useDeleteTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Task deleted');
    },
    onError: (error) => toast.error('Failed to delete task: ' + error.message),
  });
}
