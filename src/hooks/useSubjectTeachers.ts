import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export function useSubjectTeachers(subjectId: string | undefined) {
  return useQuery({
    queryKey: ['subject-teachers', subjectId],
    queryFn: async () => {
      if (!subjectId) return [];

      // teachers(*) is the join marker the Neon compat client
      // attaches; the old multi-line teachers ( ... ) select never
      // matched it, so st.teachers was always missing.
      const { data, error } = await supabase
        .from('subject_teachers')
        .select('id, teacher_id, teachers(*)')
        .eq('subject_id', subjectId);

      if (error) throw error;
      return data || [];
    },
    enabled: !!subjectId,
  });
}

export interface SubjectTeacherSyncPlan {
  /** Teacher ids to insert (deduped, not already linked). */
  toInsert: string[];
  /** Existing junction row ids to delete (teacher no longer selected). */
  toDeleteIds: string[];
}

/**
 * Diff existing junction rows against the desired teacher ids.
 * The old save deleted every row then re-inserted the selection:
 * an unchanged re-save still rewrote everything, duplicate ids in
 * the selection violated UNIQUE(subject_id, teacher_id), and any
 * insert failure after the delete left the subject with no teachers
 * ("Failed to update teachers"). A diff makes unchanged a no-op and
 * only touches rows that actually change.
 */
export function planSubjectTeacherSync(
  existing: { id: string; teacher_id: string }[],
  teacherIds: string[],
): SubjectTeacherSyncPlan {
  const desired = [...new Set(teacherIds.filter(Boolean))];
  const existingTeacherIds = new Set(existing.map((row) => row.teacher_id));
  return {
    toInsert: desired.filter((id) => !existingTeacherIds.has(id)),
    toDeleteIds: existing
      .filter((row) => !desired.includes(row.teacher_id))
      .map((row) => row.id),
  };
}

export function useSetSubjectTeachers() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ subjectId, teacherIds }: { subjectId: string; teacherIds: string[] }) => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const { data: existing, error: loadError } = await supabase
        .from('subject_teachers')
        .select('id, teacher_id')
        .eq('subject_id', subjectId);
      if (loadError) throw loadError;

      const plan = planSubjectTeacherSync(existing || [], teacherIds);

      // Insert additions first: if this fails the existing links are
      // still intact, instead of delete-all leaving none behind.
      if (plan.toInsert.length > 0) {
        const { error: insertError } = await supabase
          .from('subject_teachers')
          .insert(plan.toInsert.map((teacherId) => ({
            subject_id: subjectId,
            teacher_id: teacherId,
            user_id: user.id,
          })));
        if (insertError) throw insertError;
      }

      if (plan.toDeleteIds.length > 0) {
        const { error: deleteError } = await supabase
          .from('subject_teachers')
          .delete()
          .in('id', plan.toDeleteIds);
        if (deleteError) throw deleteError;
      }

      return { subjectId, teacherIds: [...new Set(teacherIds.filter(Boolean))] };
    },
    onSuccess: (_, { subjectId }) => {
      queryClient.invalidateQueries({ queryKey: ['subject-teachers', subjectId] });
      queryClient.invalidateQueries({ queryKey: ['all-subject-teachers'] });
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
    },
    onError: (error) => {
      toast.error('Failed to update teachers', { duration: 1000 });
      console.error('Error updating subject teachers:', error);
    },
  });
}
