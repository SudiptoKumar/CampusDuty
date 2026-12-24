import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiFetch, mapTask, taskBody } from '@/lib/api';
import {
  applyOptimistic, beginOptimistic, invalidateLists, isLatestSeq,
  patchById, removeById, replaceTempById, rollbackOptimistic,
  tempId, upsertById, type OptimisticContext,
} from '@/lib/optimistic';
import type { Database } from '@/integrations/supabase/types';
import { ApiError } from '@/lib/api';
import { cancelTaskReminder, scheduleTaskReminder } from '@/lib/offline/native';
import { enqueueAndFlush, hasPendingOffline } from '@/lib/offline/sync';

type Task = Database['public']['Tables']['tasks']['Row'];
type TaskInsert = Database['public']['Tables']['tasks']['Insert'];
type TaskUpdate = Database['public']['Tables']['tasks']['Update'];
type Ctx = OptimisticContext & { tempId?: string };
/** Mutation outcome: _queued means the change lives in the offline
 *  queue, so invalidation must wait for sync instead of refetching
 *  a server list that does not have it yet. */
type QueuedTask = Task & { _queued?: boolean; _wasPending?: boolean };
const TASK_KEYS = [['tasks']];

async function createTask(task: Record<string, unknown>, idempotencyKey = crypto.randomUUID()): Promise<Task> {
  const data = await apiFetch<{ task: Record<string, unknown> }>('/api/tasks', {
    body: taskBody(task, 'create'), headers: { 'Idempotency-Key': idempotencyKey },
  });
  return mapTask(data.task) as unknown as Task;
}
async function patchTask(id: string, updates: Record<string, unknown>): Promise<Task> {
  const data = await apiFetch<{ task: Record<string, unknown> }>(`/api/tasks/${id}`, {
    method: 'PATCH', body: taskBody(updates),
  });
  return mapTask(data.task) as unknown as Task;
}
const isOffline = (error: unknown) => error instanceof ApiError && error.code === 'network_unavailable';

/**
 * If this record already has a queued mutation (above all an
 * offline-created task whose id is not a server id yet), the new
 * op must coalesce into the queue regardless of connectivity:
 * a direct PATCH would 404, and a direct DELETE would succeed
 * against nothing and then the queued create would resurrect the
 * task. Returns the queued outcome, or null when no queue entry
 * exists and the caller should use the API directly.
 */
async function queuePendingOp(
  userId: string, id: string, op: 'update' | 'delete', payload: Record<string, unknown>,
): Promise<boolean | null> {
  if (!(await hasPendingOffline(userId, 'tasks', id))) return null;
  const { stillPending } = await enqueueAndFlush(userId, 'tasks', id, op, payload, { flushNow: true });
  return stillPending;
}

async function settleInvalidate(
  queryClient: QueryClient, userId: string | undefined, queued: boolean,
) {
  if (queued) return;
  // Refetching while other changes are still queued would wipe
  // their optimistic rows from the list until they sync.
  if (userId && (await hasPendingOffline(userId))) return;
  await invalidateLists(queryClient, TASK_KEYS);
}

function cachedTask(queryClient: QueryClient, userId: string | undefined, id: string) {
  const lists = queryClient.getQueriesData<Task[]>({ queryKey: ['tasks'] });
  for (const [key, list] of lists) {
    if (userId && key[1] && key[1] !== userId) continue;
    const found = list?.find((t) => t.id === id);
    if (found) return found;
  }
  return undefined;
}

async function syncReminder(task: Task | undefined, isCompleted: boolean) {
  if (!task) return;
  if (isCompleted || task.remind_minutes === null || task.remind_minutes === undefined) {
    await cancelTaskReminder(task.id).catch(() => false);
    return;
  }
  await scheduleTaskReminder({
    id: task.id, title: task.title, dueDate: task.due_date,
    dueTime: task.due_time, remindMinutes: task.remind_minutes,
  }).catch(() => false);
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
    mutationFn: async (task: Omit<TaskInsert, 'user_id'>): Promise<QueuedTask> => {
      if (!user) throw new Error('Not authenticated');
      const idempotencyKey = crypto.randomUUID();
      try {
        return await createTask(task as Record<string, unknown>, idempotencyKey);
      } catch (error) {
        if (!isOffline(error)) throw error;
        // Enqueue failure (storage quota) propagates: the change
        // was not saved anywhere and the UI must say so.
        await enqueueAndFlush(user.id, 'tasks', idempotencyKey, 'create',
          task as Record<string, unknown>, { idempotencyKey });
        const now = new Date().toISOString();
        return {
          id: idempotencyKey, user_id: user.id, title: task.title,
          subject_id: task.subject_id ?? null, due_date: task.due_date,
          due_time: task.due_time ?? null, type: task.type ?? 'homework',
          priority: task.priority ?? 'medium', notes: task.notes ?? null,
          is_completed: false, recurrence_rule: task.recurrence_rule ?? null,
          subtasks: task.subtasks ?? [], attachments: task.attachments ?? [],
          submission_status: task.submission_status ?? null,
          category: task.category ?? null, duration_minutes: task.duration_minutes ?? null,
          color: task.color ?? null, remind_minutes: task.remind_minutes ?? null,
          created_at: now, updated_at: now, _queued: true,
        } as QueuedTask;
      }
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
          category: task.category ?? null,
          duration_minutes: task.duration_minutes ?? null,
          color: task.color ?? null,
          remind_minutes: task.remind_minutes ?? null,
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
      toast.success(created._queued ? 'Saved offline - will sync' : 'Task created');
    },
    onError: (error, _task, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to create task: ' + error.message);
    },
    onSettled: (data) => settleInvalidate(queryClient, user?.id, Boolean(data?._queued)),
  });
}

export function useUpdateTask() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ id, ...updates }: TaskUpdate & { id: string }): Promise<QueuedTask> => {
      if (!user) throw new Error('Not authenticated');
      const payload = updates as Record<string, unknown>;
      const pending = await queuePendingOp(user.id, id, 'update', payload);
      if (pending !== null) {
        if (updates.remind_minutes === null) await cancelTaskReminder(id).catch(() => false);
        return { id, ...updates, _queued: pending, _wasPending: true } as QueuedTask;
      }
      try {
        const updated = await patchTask(id, payload);
        if (updates.remind_minutes === null) await cancelTaskReminder(id).catch(() => false);
        return updated;
      } catch (error) {
        if (!isOffline(error)) throw error;
        await enqueueAndFlush(user.id, 'tasks', id, 'update', payload);
        return { id, ...updates, _queued: true } as QueuedTask;
      }
    },
    onMutate: async ({ id, ...updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS, `task-${id}`);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        patchById(list, id, updates as Partial<Task>),
      );
      return ctx;
    },
    onSuccess: (updated) => {
      applyOptimistic<Task>(queryClient, ['tasks'], (list) => upsertById(list, updated));
      if (updated._queued) toast.success('Saved offline - will sync');
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update task: ' + error.message);
    },
    onSettled: (data) => settleInvalidate(queryClient, user?.id, Boolean(data?._queued)),
  });
}

export function useToggleTaskComplete() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ id, is_completed }: { id: string; is_completed: boolean }): Promise<QueuedTask> => {
      if (!user) throw new Error('Not authenticated');
      const before = cachedTask(queryClient, user.id, id);
      const pending = await queuePendingOp(user.id, id, 'update', { is_completed });
      if (pending !== null) {
        await syncReminder(before, is_completed);
        return { id, is_completed, _queued: pending, _wasPending: true } as QueuedTask;
      }
      try {
        const updated = await patchTask(id, { is_completed });
        await syncReminder(before ?? updated, is_completed);
        return updated;
      } catch (error) {
        if (!isOffline(error)) throw error;
        await enqueueAndFlush(user.id, 'tasks', id, 'update', { is_completed });
        await syncReminder(before, is_completed);
        return { id, is_completed, _queued: true } as QueuedTask;
      }
    },
    onMutate: async ({ id, is_completed }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS, `task-${id}`);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        patchById(list, id, { is_completed }),
      );
      return ctx;
    },
    onSuccess: async (data, variables, ctx) => {
      applyOptimistic<Task>(queryClient, ['tasks'], (list) => upsertById(list, data));
      if (data._queued) {
        toast.success('Saved offline - will sync');
        return;
      }
      // A rapid complete/uncomplete/complete sequence must spawn
      // at most one next recurring task: only the final tap does.
      if (!isLatestSeq(ctx?.seqKey, ctx?.seq)) return;
      if (data.is_completed) {
        toast.success('Task completed!');
        // A coalesced offline create returns a partial row; the
        // cached row still carries title/date/recurrence.
        const source = data.title
          ? data
          : cachedTask(queryClient, user?.id, variables.id);
        const rule = source?.recurrence_rule as string | null | undefined;
        if (rule && user && source) {
          const nextDate = calculateNextDate(source.due_date, rule);
          if (nextDate) {
            const next = await createTask({
              title: source.title, subject_id: source.subject_id, due_date: nextDate,
              due_time: source.due_time, type: source.type, priority: source.priority,
              notes: source.notes, recurrence_rule: rule,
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
    onSettled: (data, _error, _variables, ctx) => {
      if (!isLatestSeq(ctx?.seqKey, ctx?.seq)) return;
      return settleInvalidate(queryClient, user?.id, Boolean(data?._queued));
    },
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

type BulkOutcome = { done: number; queued: number; failed: number };

export function useBulkUpdateTasks() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ ids, updates }: { ids: string[]; updates: TaskUpdate }): Promise<BulkOutcome> => {
      if (!user) throw new Error('Not authenticated');
      const payload = updates as Record<string, unknown>;
      const outcome: BulkOutcome = { done: 0, queued: 0, failed: 0 };
      let firstError: Error | null = null;
      for (const id of ids) {
        try {
          const pending = await queuePendingOp(user.id, id, 'update', payload);
          if (pending !== null) {
            if (pending) outcome.queued += 1; else outcome.done += 1;
          } else {
            try {
              await patchTask(id, payload);
              outcome.done += 1;
            } catch (error) {
              if (!isOffline(error)) throw error;
              await enqueueAndFlush(user.id, 'tasks', id, 'update', payload);
              outcome.queued += 1;
            }
          }
          if (updates.is_completed !== undefined) {
            await syncReminder(cachedTask(queryClient, user.id, id), updates.is_completed);
          } else if (updates.remind_minutes === null) {
            await cancelTaskReminder(id).catch(() => false);
          }
        } catch (error) {
          outcome.failed += 1;
          firstError ??= error as Error;
        }
      }
      // Roll back only when nothing landed; a partial success
      // keeps its optimistic state and reconciles by refetch.
      if (outcome.failed && !outcome.done && !outcome.queued) throw firstError;
      return outcome;
    },
    onMutate: async ({ ids, updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        ids.reduce((acc, id) => patchById(acc, id, updates as Partial<Task>), list),
      );
      return ctx;
    },
    onSuccess: (outcome) => {
      if (outcome.failed) {
        toast.error(`Updated ${outcome.done + outcome.queued}, ${outcome.failed} failed`);
      } else if (outcome.queued) {
        toast.success('Saved offline - will sync');
      } else {
        toast.success('Tasks updated');
      }
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update tasks: ' + error.message);
    },
    onSettled: (data) => settleInvalidate(queryClient, user?.id, Boolean(data?.queued)),
  });
}

export function useBulkDeleteTasks() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (ids: string[]): Promise<BulkOutcome> => {
      if (!user) throw new Error('Not authenticated');
      const outcome: BulkOutcome = { done: 0, queued: 0, failed: 0 };
      let firstError: Error | null = null;
      for (const id of ids) {
        try {
          const pending = await queuePendingOp(user.id, id, 'delete', {});
          if (pending !== null) {
            if (pending) outcome.queued += 1; else outcome.done += 1;
          } else {
            try {
              await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
              outcome.done += 1;
            } catch (error) {
              if (!isOffline(error)) throw error;
              await enqueueAndFlush(user.id, 'tasks', id, 'delete', {});
              outcome.queued += 1;
            }
          }
          await cancelTaskReminder(id).catch(() => false);
        } catch (error) {
          outcome.failed += 1;
          firstError ??= error as Error;
        }
      }
      if (outcome.failed && !outcome.done && !outcome.queued) throw firstError;
      return outcome;
    },
    onMutate: async (ids): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) =>
        ids.reduce((acc, id) => removeById(acc, id), list),
      );
      return ctx;
    },
    onSuccess: (outcome) => {
      if (outcome.failed) {
        toast.error(`Deleted ${outcome.done + outcome.queued}, ${outcome.failed} failed`);
      } else if (outcome.queued) {
        toast.success('Deleted offline - will sync');
      } else {
        toast.success('Tasks deleted');
      }
    },
    onError: (error, _ids, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete tasks: ' + error.message);
    },
    onSettled: (data) => settleInvalidate(queryClient, user?.id, Boolean(data?.queued)),
  });
}

export function useDeleteTask() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (id: string): Promise<{ queued: boolean }> => {
      if (!user) throw new Error('Not authenticated');
      const pending = await queuePendingOp(user.id, id, 'delete', {});
      if (pending !== null) {
        await cancelTaskReminder(id).catch(() => false);
        return { queued: pending };
      }
      try {
        await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
        await cancelTaskReminder(id).catch(() => false);
        return { queued: false };
      } catch (error) {
        if (!isOffline(error)) throw error;
        await enqueueAndFlush(user.id, 'tasks', id, 'delete', {});
        await cancelTaskReminder(id).catch(() => false);
        return { queued: true };
      }
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, TASK_KEYS, `task-${id}`);
      applyOptimistic<Task>(queryClient, ['tasks'], (list) => removeById(list, id));
      return ctx;
    },
    onSuccess: (data) => {
      toast.success(data.queued ? 'Deleted offline - will sync' : 'Task deleted');
    },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete task: ' + error.message);
    },
    onSettled: (data) => settleInvalidate(queryClient, user?.id, Boolean(data?.queued)),
  });
}
