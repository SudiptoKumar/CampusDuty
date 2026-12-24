import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapTask, taskBody } from '@/lib/api';
import {
  applyOptimistic, beginOptimistic, invalidateLists, isLatestSeq,
  patchById, removeById, replaceTempById, rollbackOptimistic,
  tempId, upsertById, type OptimisticContext,
} from '@/lib/optimistic';
import type { Database } from '@/integrations/supabase/types';

type Task = Database['public']['Tables']['tasks']['Row'];
type TaskInsert = Database['public']['Tables']['tasks']['Insert'];
type TaskUpdate = Database['public']['Tables']['tasks']['Update'];
type Ctx = OptimisticContext & { tempId?: string };
const TASK_KEYS = [['tasks']];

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
    onMutate: async (task): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS);
      if (!user) return ctx;
      const id = tempId('task');
      const now = new Date().toISOString();
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        upsertById(list, {
          id,
          user_id: user.id,
          title: task.title,
          subject_id: task.subject_id ?? null,
          due_date: task.due_date,
          due_time: task.due_time ?? null,
          type: task.type ?? 'homework',
          priority: task.priority ?? 'medium',
          notes: task.notes ?? null,
          is_completed: false,
          recurrence_rule: task.recurrence_rule ?? null,
          subtasks: task.subtasks ?? null,
          attachments: task.attachments ?? null,
          submission_status: task.submission_status ?? null,
          created_at: now,
          updated_at: now,
        }),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (created, _task, ctx) => {
      if (ctx?.tempId) {
        applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
          replaceTempById(list, ctx.tempId!, created),
        );
      }
      toast.success('Task created');
    },
    onError: (error, _task, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to create task: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TASK_KEYS),
  });
}

export function useUpdateTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: TaskUpdate & { id: string }) =>
      patchTask(id, updates as Record<string, unknown>),
    onMutate: async ({ id, ...updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS, `task-${id}`);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        patchById(list, id, updates as Partial<Task>),
      );
      return ctx;
    },
    onSuccess: (updated) => {
      applyOptimistic<Task>(queryClient, ['tasks'], (list) => upsertById(list, updated));
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update task: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TASK_KEYS),
  });
}

export function useToggleTaskComplete() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ id, is_completed }: { id: string; is_completed: boolean }) =>
      patchTask(id, { is_completed }),
    onMutate: async ({ id, is_completed }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS, `task-${id}`);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        patchById(list, id, { is_completed }),
      );
      return ctx;
    },
    onSuccess: async (data, _variables, ctx) => {
      applyOptimistic<Task>(queryClient, ['tasks'], (list) => upsertById(list, data));
      // A rapid complete/uncomplete/complete sequence must spawn
      // at most one next recurring task: only the final tap does.
      if (!isLatestSeq(ctx?.seqKey, ctx?.seq)) return;
      if (data.is_completed) {
        toast.success('Task completed!');
        const rule = (data as unknown as Record<string, unknown>).recurrence_rule as string | null;
        if (rule && user) {
          const nextDate = calculateNextDate(data.due_date, rule);
          if (nextDate) {
            const next = await createTask({
              title: data.title, subject_id: data.subject_id, due_date: nextDate,
              due_time: data.due_time, type: data.type, priority: data.priority,
              notes: data.notes, recurrence_rule: rule,
            });
            applyOptimistic<Task>(queryClient, ['tasks'], (list) => upsertById(list, next));
            toast.success('Next recurring task created');
          }
        }
      }
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update task: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TASK_KEYS),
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
    onMutate: async ({ ids, updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        ids.reduce((acc, id) => patchById(acc, id, updates as Partial<Task>), list),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Tasks updated'); },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update tasks: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TASK_KEYS),
  });
}

export function useBulkDeleteTasks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
    },
    onMutate: async (ids): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        ids.reduce((acc, id) => removeById(acc, id), list),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Tasks deleted'); },
    onError: (error, _ids, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete tasks: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TASK_KEYS),
  });
}

export function useDeleteTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS, `task-${id}`);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) => removeById(list, id));
      return ctx;
    },
    onSuccess: () => { toast.success('Task deleted'); },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete task: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, TASK_KEYS),
  });
}
