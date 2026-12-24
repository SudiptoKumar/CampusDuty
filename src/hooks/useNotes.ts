import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/features/auth';
import { toast } from 'sonner';
import {
  applyOptimistic, beginOptimistic, invalidateLists, patchById,
  removeById, replaceTempById, rollbackOptimistic, tempId,
  upsertById, type OptimisticContext,
} from '@/lib/optimistic';

export interface Note {
  id: string;
  user_id: string;
  title: string;
  content: string | null;
  color: string;
  category: string;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

type Ctx = OptimisticContext & { tempId?: string };
const NOTE_KEYS = [['notes']];

function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) =>
    Number(b.is_pinned) - Number(a.is_pinned) ||
    new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
  );
}

function assertChanged(data: unknown, count: number | undefined): void {
  const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
  if (rows === 0 && (count === undefined || count === 0)) {
    throw new Error('Note was not changed. It may already be gone.');
  }
}

export function useNotes() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ['notes', user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase
        .from('notes')
        .select('*')
        .eq('user_id', user.id)
        .order('is_pinned', { ascending: false })
        .order('updated_at', { ascending: false });

      if (error) throw error;
      return sortNotes(data as Note[]);
    },
    enabled: !!user,
  });
}

export function useCreateNote() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (note: Omit<Note, 'id' | 'user_id' | 'created_at' | 'updated_at'>) => {
      if (!user) throw new Error('Not authenticated');

      const { data, error } = await supabase
        .from('notes')
        .insert({
          ...note,
          user_id: user.id,
        })
        .select()
        .single();

      if (error) throw error;
      return data as Note;
    },
    onMutate: async (note): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, NOTE_KEYS);
      if (!user) return ctx;
      const id = tempId('note');
      const now = new Date().toISOString();
      applyOptimistic<Note>(queryClient, ['notes'], (list) =>
        sortNotes(upsertById(list, {
          ...note, id, user_id: user.id, created_at: now, updated_at: now,
        })),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (created, _note, ctx) => {
      if (ctx?.tempId) {
        applyOptimistic<Note>(queryClient, ['notes'], (list) =>
          sortNotes(replaceTempById(list, ctx.tempId!, created)),
        );
      }
      toast.success('Note created');
    },
    onError: (error, _note, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to create note');
      console.error(error);
    },
    onSettled: () => invalidateLists(queryClient, NOTE_KEYS),
  });
}

export function useUpdateNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<Note> & { id: string }) => {
      const { data, error } = await supabase
        .from('notes')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return data as Note;
    },
    onMutate: async ({ id, ...updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, NOTE_KEYS, `note-${id}`);
      applyOptimistic<Note>(queryClient, ['notes'], (list) =>
        sortNotes(patchById(list, id, {
          ...updates, updated_at: new Date().toISOString(),
        })),
      );
      return ctx;
    },
    onSuccess: (updated, variables) => {
      applyOptimistic<Note>(queryClient, ['notes'], (list) =>
        sortNotes(upsertById(list, updated)),
      );
      // Pin toggles go through this mutation; a toast per pin tap
      // is noise on top of the instant visual change.
      const keys = Object.keys(variables).filter((key) => key !== 'id');
      if (!(keys.length === 1 && keys[0] === 'is_pinned')) {
        toast.success('Note updated');
      }
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update note');
      console.error(error);
    },
    onSettled: () => invalidateLists(queryClient, NOTE_KEYS),
  });
}

export function useDeleteNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, count } = await supabase
        .from('notes')
        .delete()
        .eq('id', id);

      if (error) throw error;
      assertChanged(data, count);
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, NOTE_KEYS, `note-${id}`);
      applyOptimistic<Note>(queryClient, ['notes'], (list) => removeById(list, id));
      return ctx;
    },
    onSuccess: () => { toast.success('Note deleted'); },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete note');
      console.error(error);
    },
    onSettled: () => invalidateLists(queryClient, NOTE_KEYS),
  });
}
