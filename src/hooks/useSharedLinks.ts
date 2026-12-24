import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  applyOptimistic, beginOptimistic, invalidateLists, removeById,
  rollbackOptimistic, upsertById, type OptimisticContext,
} from '@/lib/optimistic';

interface SharedLinkData {
  subjects?: any[];
  teachers?: any[];
  classes?: any[];
  class_teachers?: any[];
  subject_teachers?: any[];
}

export interface SharedLink {
  id: string;
  user_id: string;
  token: string;
  title: string;
  share_code: string | null;
  include_subjects: boolean;
  include_teachers: boolean;
  include_classes: boolean;
  data: SharedLinkData;
  expires_at: string | null;
  created_at: string;
  view_count: number;
}

/**
 * The Neon RPC returns ONE shared-link object (jsonb), while the old
 * Supabase RPC returned an array of rows. Reading links[0] off the
 * object always gave undefined, so Preview / code import / import
 * itself resolved to "not found" (a silent no-op). Accept both
 * shapes, and fill fields the RPC projection omits (token,
 * created_at) so callers never format an invalid date.
 */
export function normalizeSharedLink(data: unknown, fallbackToken?: string): SharedLink | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object' || !(row as SharedLink).id) return null;
  const link = row as SharedLink;
  return {
    ...link,
    token: link.token || fallbackToken || '',
    share_code: link.share_code ?? null,
    created_at: link.created_at || new Date().toISOString(),
    view_count: link.view_count ?? 0,
    data: link.data ?? {},
  };
}

/**
 * Bound a mutation so a hung request cannot leave a spinner running
 * forever. The underlying request may still land after the timeout,
 * so the error tells the user to check before retrying.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

interface CreateShareInput {
  title: string;
  includeSubjects: boolean;
  includeTeachers: boolean;
  includeClasses: boolean;
  expiresAt?: Date;
}

export function useSharedLinks() {
  const { user } = useAuth();
  
  return useQuery({
    queryKey: ['shared-links', user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase
        .from('shared_links')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data as SharedLink[];
    },
    enabled: !!user,
  });
}

export function useSharedLinkByToken(token: string | null) {
  return useQuery({
    queryKey: ['shared-link', token],
    queryFn: async () => {
      if (!token) return null;
      const { data, error } = await supabase
        .rpc('get_shared_link_by_token', { _token: token });
      if (error) throw error;
      return normalizeSharedLink(data, token);
    },
    enabled: !!token,
  });
}

export function useSharedLinkByCode(code: string | null) {
  return useQuery({
    queryKey: ['shared-link-code', code],
    queryFn: async () => {
      if (!code) return null;
      const { data, error } = await supabase
        .rpc('get_shared_link_by_code', { _code: code });
      if (error) throw error;
      return normalizeSharedLink(data);
    },
    enabled: !!code && code.length === 6,
  });
}

export function useImportHistory(sharedLinkId: string | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['import-history', user?.id, sharedLinkId],
    queryFn: async () => {
      if (!user || !sharedLinkId) return null;
      const { data, error } = await supabase
        .from('import_history')
        .select('*')
        .eq('user_id', user.id)
        .eq('shared_link_id', sharedLinkId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user && !!sharedLinkId,
  });
}

export function useCreateSharedLink() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: CreateShareInput) => {
      if (!user) throw new Error('Not authenticated');

      // Gather everything in parallel and surface fetch errors.
      // Sequential awaits with ignored errors meant one hung request
      // left the Generate spinner running forever, and a failed fetch
      // silently produced an empty share link. The whole mutation is
      // time-bounded so the spinner always resolves.
      const run = async (): Promise<SharedLink> => {
        const fetchRows = async (table: string, cols: string) => {
          const { data, error } = await supabase.from(table).select(cols).eq('user_id', user.id);
          if (error) throw new Error(`Could not load ${table}: ${error.message}`);
          return data || [];
        };

        const [profileResult, subjects, subjectTeachers, teachers, classes, classTeachers] =
          await Promise.all([
            supabase.from('profiles').select('name, faculty, semester').eq('user_id', user.id).maybeSingle(),
            input.includeSubjects ? fetchRows('subjects', 'id, name, color, icon, room') : Promise.resolve([]),
            input.includeSubjects ? fetchRows('subject_teachers', 'subject_id, teacher_id') : Promise.resolve([]),
            input.includeTeachers ? fetchRows('teachers', 'id, first_name, last_name, email, phone, address, office_hours, website') : Promise.resolve([]),
            input.includeClasses ? fetchRows('classes', 'id, day, start_time, end_time, room, type, recurrence, notes, subject_id') : Promise.resolve([]),
            input.includeClasses ? fetchRows('class_teachers', 'class_id, teacher_id') : Promise.resolve([]),
          ]);

        const shareData: SharedLinkData & { owner_name?: string } = {};
        if (profileResult.data?.name) shareData.owner_name = profileResult.data.name;
        if (input.includeSubjects) {
          shareData.subjects = subjects;
          shareData.subject_teachers = subjectTeachers;
        }
        if (input.includeTeachers) shareData.teachers = teachers;
        if (input.includeClasses) {
          shareData.classes = classes;
          shareData.class_teachers = classTeachers;
        }

        const { data, error } = await supabase
          .from('shared_links')
          .insert([{
            user_id: user.id,
            title: input.title,
            include_subjects: input.includeSubjects,
            include_teachers: input.includeTeachers,
            include_classes: input.includeClasses,
            data: shareData as any,
            expires_at: input.expiresAt?.toISOString() || null,
          }])
          .select()
          .single();

        if (error) throw error;
        return data as SharedLink;
      };

      return withTimeout(
        run(),
        20000,
        'Creating the link timed out. Check Your Links below before trying again - it may still have been created.',
      );
    },
    onSuccess: (created) => {
      // No optimistic temp row for shares: a row without its real
      // token/code would render broken copy buttons. The returned
      // row goes into the cache at once instead of waiting for
      // the refetch, then settle invalidation reconciles.
      applyOptimistic<SharedLink>(queryClient, ['shared-links'], (list) =>
        upsertById(list, created),
      );
      toast.success('Share link created!');
    },
    onError: (error) => {
      toast.error('Failed to create share link: ' + error.message);
    },
    // A timeout may still have created the link server-side;
    // settle invalidation refreshes the list either way so the
    // user can see it instead of retrying.
    onSettled: () => invalidateLists(queryClient, [['shared-links']]),
  });
}

export function useDeleteSharedLink() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, count } = await supabase
        .from('shared_links')
        .delete()
        .eq('id', id);

      if (error) throw error;
      const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
      if (rows === 0 && (count === undefined || count === 0)) {
        throw new Error('Share link was not deleted. It may already be gone.');
      }
    },
    onMutate: async (id): Promise<OptimisticContext> => {
      const ctx = await beginOptimistic(
        queryClient, [['shared-links']], `shared-link-${id}`,
      );
      applyOptimistic<SharedLink>(queryClient, ['shared-links'], (list) =>
        removeById(list, id),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Share link deleted'); },
    onError: (error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, [['shared-links']]),
  });
}

export function useImportSharedData() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async ({ 
      token, 
      importSubjects, 
      importTeachers, 
      importClasses 
    }: { 
      token: string; 
      importSubjects: boolean; 
      importTeachers: boolean; 
      importClasses: boolean;
    }) => {
      if (!user) throw new Error('Not authenticated');

      // Fetch the shared data using security definer function
      const { data: sharedLinks, error: fetchError } = await supabase
        .rpc('get_shared_link_by_token', { _token: token });

      if (fetchError) throw new Error('Share link not found');
      const sharedLink = normalizeSharedLink(sharedLinks, token);
      if (!sharedLink) throw new Error('Share link not found or expired');

      const data = sharedLink.data as SharedLinkData;
      const idMappings: Record<string, Record<string, string>> = {
        teachers: {},
        subjects: {},
        classes: {},
      };

      // Import teachers first (needed for subject/class relationships)
      if (importTeachers && data.teachers?.length) {
        console.log(`[Share Import] Processing ${data.teachers.length} teachers...`);
        for (const teacher of data.teachers) {
          try {
            const originalId = teacher.id;
            const { id, ...teacherData } = teacher;
            
            const cleanTeacherData = {
              first_name: teacherData.first_name || 'Unknown',
              last_name: teacherData.last_name || '',
              email: teacherData.email || null,
              phone: teacherData.phone || null,
              address: teacherData.address || null,
              office_hours: teacherData.office_hours || null,
              website: teacherData.website || null,
              user_id: user.id,
            };
            
            const { data: newTeacher, error } = await supabase
              .from('teachers')
              .insert([cleanTeacherData])
              .select('id')
              .single();
            
            if (error) {
              console.error(`[Share Import] Teacher "${teacherData.first_name}" failed:`, error.message);
            } else if (newTeacher && originalId) {
              idMappings.teachers[originalId] = newTeacher.id;
            }
          } catch (e) {
            console.error(`[Share Import] Teacher error:`, e);
          }
        }
        console.log(`[Share Import] Imported ${Object.keys(idMappings.teachers).length} teachers`);
      }

      // Import subjects with proper ID mapping
      if (importSubjects && data.subjects?.length) {
        console.log(`[Share Import] Processing ${data.subjects.length} subjects...`);
        for (const subject of data.subjects) {
          try {
            const originalId = subject.id;
            
            const cleanSubjectData = {
              name: subject.name || 'Unnamed Subject',
              color: subject.color || '#5F6AF7',
              icon: subject.icon || null,
              room: subject.room || null,
              user_id: user.id,
            };
            
            const { data: newSubject, error } = await supabase
              .from('subjects')
              .insert([cleanSubjectData])
              .select('id')
              .single();
            
            if (error) {
              console.error(`[Share Import] Subject "${subject.name}" failed:`, error.message);
            } else if (newSubject && originalId) {
              idMappings.subjects[originalId] = newSubject.id;
            }
          } catch (e) {
            console.error(`[Share Import] Subject error:`, e);
          }
        }
        console.log(`[Share Import] Imported ${Object.keys(idMappings.subjects).length} subjects`);

        // Import subject-teacher relationships if both were imported
        if (importTeachers && data.subject_teachers?.length) {
          console.log(`[Share Import] Processing ${data.subject_teachers.length} subject-teacher relationships...`);
          let stCount = 0;
          for (const st of data.subject_teachers) {
            try {
              const newSubjectId = idMappings.subjects[st.subject_id];
              const newTeacherId = idMappings.teachers[st.teacher_id];
              if (newSubjectId && newTeacherId) {
                const { error } = await supabase
                  .from('subject_teachers')
                  .insert([{
                    subject_id: newSubjectId,
                    teacher_id: newTeacherId,
                    user_id: user.id,
                  }]);
                if (!error) stCount++;
              }
            } catch (e) {
              console.error(`[Share Import] Subject-teacher relationship error:`, e);
            }
          }
          console.log(`[Share Import] Created ${stCount} subject-teacher relationships`);
        }
      }

      // Import classes with proper subject_id mapping
      if (importClasses && data.classes?.length) {
        console.log(`[Share Import] Processing ${data.classes.length} classes...`);
        const validClassTypes = ['lecture', 'lab', 'seminar', 'tutorial'];
        const typeMapping: Record<string, string> = {
          'practical': 'lab',
          'practice': 'lab',
          'workshop': 'seminar',
          'class': 'lecture',
        };

        for (const cls of data.classes) {
          try {
            const originalId = cls.id;
            const originalSubjectId = cls.subject_id;
            
            const newSubjectId = importSubjects ? idMappings.subjects[originalSubjectId] : null;
            
            if (!newSubjectId) {
              console.warn(`[Share Import] Skipping class - no subject mapping for ${originalSubjectId}`);
              continue;
            }

            let classType = cls.type?.toLowerCase() || 'lecture';
            if (!validClassTypes.includes(classType)) {
              classType = typeMapping[classType] || 'lecture';
            }

            const validRecurrenceTypes = ['weekly', 'biweekly', 'custom'];
            let recurrence = cls.recurrence?.toLowerCase() || 'weekly';
            if (!validRecurrenceTypes.includes(recurrence)) {
              recurrence = 'weekly';
            }

            const { data: newClass, error } = await supabase
              .from('classes')
              .insert([{
                day: cls.day,
                start_time: cls.start_time,
                end_time: cls.end_time,
                room: cls.room || null,
                type: classType as any,
                recurrence: recurrence as any,
                notes: cls.notes || null,
                subject_id: newSubjectId,
                user_id: user.id,
              }])
              .select('id')
              .single();

            if (error) {
              console.error(`[Share Import] Class failed:`, error.message);
            } else if (newClass && originalId) {
              idMappings.classes[originalId] = newClass.id;
            }
          } catch (e) {
            console.error(`[Share Import] Class error:`, e);
          }
        }
        console.log(`[Share Import] Imported ${Object.keys(idMappings.classes).length} classes`);

        // Import class-teacher relationships if both were imported
        if (importTeachers && data.class_teachers?.length) {
          console.log(`[Share Import] Processing ${data.class_teachers.length} class-teacher relationships...`);
          let ctCount = 0;
          for (const ct of data.class_teachers) {
            try {
              const newClassId = idMappings.classes[ct.class_id];
              const newTeacherId = idMappings.teachers[ct.teacher_id];
              if (newClassId && newTeacherId) {
                const { error } = await supabase
                  .from('class_teachers')
                  .insert([{
                    class_id: newClassId,
                    teacher_id: newTeacherId,
                    user_id: user.id,
                  }]);
                if (!error) ctCount++;
              }
            } catch (e) {
              console.error(`[Share Import] Class-teacher relationship error:`, e);
            }
          }
          console.log(`[Share Import] Created ${ctCount} class-teacher relationships`);
        }
      }

      console.log('[Share Import] Complete! Summary:', {
        teachers: Object.keys(idMappings.teachers).length,
        subjects: Object.keys(idMappings.subjects).length,
        classes: Object.keys(idMappings.classes).length,
      });

      // Update view count
      await supabase.rpc('increment_shared_link_view_count', { _token: token });

      // Record import history to prevent duplicates
      await supabase.from('import_history').insert([{
        user_id: user.id,
        shared_link_id: sharedLink.id,
      }]);

      return { 
        imported: {
          teachers: Object.keys(idMappings.teachers).length,
          subjects: Object.keys(idMappings.subjects).length,
          classes: Object.keys(idMappings.classes).length,
        }
      };
    },
    onSuccess: (result) => {
      toast.success(`Imported ${result.imported.subjects} subjects, ${result.imported.teachers} teachers, ${result.imported.classes} classes!`);
      // Real keys are class_teachers / class_teachers_by_subject;
      // the old 'class-teachers' invalidation matched nothing, so
      // imported class teachers stayed stale until reload.
      return invalidateLists(queryClient, [
        ['subjects'], ['teachers'], ['classes'],
        ['subject-teachers'], ['all-subject-teachers'],
        ['class_teachers'], ['class_teachers_by_subject'],
        ['shared-links'], ['import-history'],
      ]);
    },
    onError: (error) => {
      toast.error('Failed to import: ' + error.message);
    },
  });
}
