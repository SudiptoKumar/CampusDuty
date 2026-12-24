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

type Grade = Database['public']['Tables']['grades']['Row'];
type GradeInsert = Database['public']['Tables']['grades']['Insert'];
type GradeUpdate = Database['public']['Tables']['grades']['Update'];
type Ctx = OptimisticContext & { tempId?: string };
const GRADE_KEYS = [['grades']];

function assertChanged(data: unknown, count: number | undefined): void {
  const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
  if (rows === 0 && (count === undefined || count === 0)) {
    throw new Error('Grade was not changed. It may already be gone.');
  }
}

export function useGrades() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ['grades', user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase
        .from('grades')
        .select('*')
        .eq('user_id', user.id)
        .order('date', { ascending: false });

      if (error) throw error;
      return data as Grade[];
    },
    enabled: !!user,
    // Invalidation after every mutation forces a refetch anyway;
    // staleTime only prevents redundant background refetches. The
    // old 5-minute staleTime plus invalidate-on-success-only made
    // edits look stale whenever that refetch was slow or failed.
    staleTime: 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
  });
}

export function useGradesByTerm(termId: string | undefined) {
  const { data: grades } = useGrades();
  return grades?.filter((g) => g.term_id === termId) ?? [];
}

export function useCreateGrade() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (grade: Omit<GradeInsert, 'user_id'>) => {
      if (!user) throw new Error('Not authenticated');

      const { data, error } = await supabase
        .from('grades')
        .insert({ ...grade, user_id: user.id })
        .select()
        .single();

      if (error) throw error;
      return data as Grade;
    },
    onMutate: async (grade): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, GRADE_KEYS);
      if (!user) return ctx;
      const id = tempId('grade');
      const now = new Date().toISOString();
      applyOptimistic<Grade>(queryClient, ['grades'], (list) =>
        upsertById(list, {
          id,
          user_id: user.id,
          subject_id: grade.subject_id,
          term_id: grade.term_id,
          type: grade.type ?? ('written' as Grade['type']),
          value: grade.value,
          max_score: grade.max_score ?? 100,
          weight: grade.weight ?? 1,
          date: grade.date,
          notes: grade.notes ?? null,
          created_at: now,
          updated_at: now,
        }),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (created, _grade, ctx) => {
      if (ctx?.tempId) {
        applyOptimistic<Grade>(queryClient, ['grades'], (list) =>
          replaceTempById(list, ctx.tempId!, created),
        );
      }
      toast.success('Grade added');
    },
    onError: (error, _grade, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to add grade: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, GRADE_KEYS),
  });
}

export function useUpdateGrade() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: GradeUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('grades')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return data as Grade;
    },
    onMutate: async ({ id, ...updates }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, GRADE_KEYS, `grade-${id}`);
      applyOptimistic<Grade>(queryClient, ['grades'], (list) =>
        patchById(list, id, updates as Partial<Grade>),
      );
      return ctx;
    },
    onSuccess: (updated) => {
      applyOptimistic<Grade>(queryClient, ['grades'], (list) => upsertById(list, updated));
      toast.success('Grade updated');
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update grade: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, GRADE_KEYS),
  });
}

export function useDeleteGrade() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, count } = await supabase
        .from('grades')
        .delete()
        .eq('id', id);

      if (error) throw error;
      assertChanged(data, count);
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, GRADE_KEYS, `grade-${id}`);
      applyOptimistic<Grade>(queryClient, ['grades'], (list) => removeById(list, id));
      return ctx;
    },
    onSuccess: () => { toast.success('Grade deleted'); },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete grade: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, GRADE_KEYS),
  });
}

// Calculate weighted average
export function calculateWeightedAverage(grades: Grade[]) {
  if (grades.length === 0) return null;
  
  const totalWeight = grades.reduce((sum, g) => sum + Number(g.weight), 0);
  const weightedSum = grades.reduce(
    (sum, g) => sum + (Number(g.value) / Number(g.max_score)) * 100 * Number(g.weight),
    0
  );
  
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

// Convert percentage to 4.0 GPA scale
export function percentageToGPA(percentage: number): number {
  if (percentage >= 90) return 4.0;
  if (percentage >= 85) return 3.7;
  if (percentage >= 80) return 3.3;
  if (percentage >= 75) return 3.0;
  if (percentage >= 70) return 2.7;
  if (percentage >= 65) return 2.3;
  if (percentage >= 60) return 2.0;
  if (percentage >= 55) return 1.7;
  if (percentage >= 50) return 1.3;
  if (percentage >= 45) return 1.0;
  return 0.0;
}

// Calculate cumulative GPA from all grades
export function calculateGPA(grades: Grade[]): number | null {
  if (grades.length === 0) return null;
  const avg = calculateWeightedAverage(grades);
  if (avg === null || avg === 0) return null;
  return percentageToGPA(avg);
}

// Calculate per-subject GPA breakdown
export function calculateSubjectGPAs(
  grades: Grade[],
  subjects: { id: string; name: string; color: string }[]
): { subjectId: string; name: string; color: string; gpa: number; percentage: number }[] {
  return subjects
    .map((subject) => {
      const subjectGrades = grades.filter(g => g.subject_id === subject.id);
      const avg = calculateWeightedAverage(subjectGrades);
      if (avg === null || subjectGrades.length === 0) return null;
      return {
        subjectId: subject.id,
        name: subject.name,
        color: subject.color,
        gpa: percentageToGPA(avg),
        percentage: avg,
      };
    })
    .filter(Boolean) as { subjectId: string; name: string; color: string; gpa: number; percentage: number }[];
}
