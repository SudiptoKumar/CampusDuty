import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { toast } from 'sonner';
import {
  applyOptimistic, applyOptimisticToQueries, beginOptimistic,
  invalidateLists, patchById, removeById, replaceTempById,
  rollbackOptimistic, tempId, upsertById, type OptimisticContext,
} from '@/lib/optimistic';

export interface CampusEvent {
  id: string;
  title: string;
  description: string | null;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  event_type: string;
  created_by: string;
  faculty: string | null;
  is_global: boolean;
  created_at: string;
  updated_at: string;
}

type Ctx = OptimisticContext & { tempId?: string };
const EVENT_KEYS = [['campus_events']];

/** ['campus_events', monthIso|undefined] */
function eventBelongs(key: readonly unknown[], event: CampusEvent): boolean {
  const month = key[1];
  if (typeof month !== 'string') return true;
  const start = new Date(month);
  if (Number.isNaN(start.getTime())) return true;
  const prefix = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
  return event.event_date.startsWith(prefix);
}

function sortEvents(events: CampusEvent[]): CampusEvent[] {
  return [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));
}

function assertChanged(data: unknown, count: number | undefined): void {
  const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
  if (rows === 0 && (count === undefined || count === 0)) {
    throw new Error('Event was not changed. It may already be gone.');
  }
}

export function useCampusEvents(month?: Date) {
  return useQuery({
    queryKey: ['campus_events', month?.toISOString()],
    queryFn: async () => {
      let query = supabase.from('campus_events').select('*').order('event_date', { ascending: true });

      if (month) {
        const start = new Date(month.getFullYear(), month.getMonth(), 1).toISOString().split('T')[0];
        const end = new Date(month.getFullYear(), month.getMonth() + 1, 0).toISOString().split('T')[0];
        query = query.gte('event_date', start).lte('event_date', end);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as CampusEvent[];
    },
  });
}

export function useCreateEvent() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (event: { title: string; description?: string; event_date: string; start_time?: string; end_time?: string; location?: string; event_type: string; is_global?: boolean }) => {
      const { data, error } = await supabase.from('campus_events').insert({
        ...event,
        created_by: user!.id,
      }).select().single();
      if (error) throw error;
      return data as CampusEvent;
    },
    onMutate: async (event): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, EVENT_KEYS);
      if (!user) return ctx;
      const id = tempId('event');
      const now = new Date().toISOString();
      const temp: CampusEvent = {
        id,
        title: event.title,
        description: event.description ?? null,
        event_date: event.event_date,
        start_time: event.start_time ?? null,
        end_time: event.end_time ?? null,
        location: event.location ?? null,
        event_type: event.event_type,
        created_by: user.id,
        faculty: null,
        is_global: event.is_global ?? false,
        created_at: now,
        updated_at: now,
      };
      applyOptimisticToQueries<CampusEvent>(
        queryClient, ['campus_events'],
        (key, list) => (eventBelongs(key, temp) ? sortEvents(upsertById(list, temp)) : list),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (created, _event, ctx) => {
      applyOptimisticToQueries<CampusEvent>(
        queryClient, ['campus_events'],
        (key, list) => {
          if (ctx?.tempId && list.some((row) => row.id === ctx.tempId)) {
            return sortEvents(replaceTempById(list, ctx.tempId, created));
          }
          return eventBelongs(key, created) ? sortEvents(upsertById(list, created)) : list;
        },
      );
      toast.success('Event created!');
    },
    onError: (_error, _event, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to create event');
    },
    onSettled: () => invalidateLists(queryClient, EVENT_KEYS),
  });
}

export function useUpdateEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...event }: { id: string; title: string; description?: string | null; event_date: string; start_time?: string | null; end_time?: string | null; location?: string | null; event_type: string }) => {
      const { data, error } = await supabase.from('campus_events').update(event).eq('id', id).select();
      if (error) throw error;
      if (!data?.length) throw new Error('Event not updated');
      return data[0] as CampusEvent;
    },
    onMutate: async ({ id, ...event }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, EVENT_KEYS, `event-${id}`);
      // Capture the full row first so a date change can move it
      // between cached month lists instead of duplicating/vanishing.
      let existing: CampusEvent | undefined;
      for (const [, data] of queryClient.getQueriesData<CampusEvent[]>({ queryKey: ['campus_events'] })) {
        existing = data?.find((row) => row.id === id) ?? existing;
      }
      const moved = existing ? { ...existing, ...event } : undefined;
      applyOptimisticToQueries<CampusEvent>(
        queryClient, ['campus_events'],
        (key, list) => {
          const patched = patchById(list, id, event as Partial<CampusEvent>);
          if (!moved) return sortEvents(patched);
          if (!eventBelongs(key, moved)) return removeById(patched, id);
          return sortEvents(upsertById(patched, moved));
        },
      );
      return ctx;
    },
    onSuccess: (updated) => {
      applyOptimisticToQueries<CampusEvent>(
        queryClient, ['campus_events'],
        (key, list) => (eventBelongs(key, updated)
          ? sortEvents(upsertById(list, updated))
          : removeById(list, updated.id)),
      );
      toast.success('Event updated!');
    },
    onError: (_error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update event');
    },
    onSettled: () => invalidateLists(queryClient, EVENT_KEYS),
  });
}

export function useDeleteEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, count } = await supabase
        .from('campus_events').delete().eq('id', id);
      if (error) throw error;
      assertChanged(data, count);
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, EVENT_KEYS, `event-${id}`);
      applyOptimistic<CampusEvent>(queryClient, ['campus_events'], (list) =>
        removeById(list, id),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Event deleted'); },
    onError: (_error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete event');
    },
    onSettled: () => invalidateLists(queryClient, EVENT_KEYS),
  });
}
