// Same-origin API client for the Neon-backed endpoints. Replaces
// direct Supabase queries for migrated features (profile, tasks,
// subjects, role): failures throw with the server error code so the
// UI can show a clear error state instead of a blank skeleton.
/**
 * Field names only from a server `issues` list. Anything that is not a
 * plain field path (letters/digits/underscore/dot) is dropped, so a
 * value can never leak into a toast or log through this channel.
 */
import { firebaseIdToken } from './firebase';
import { fetchWithTimeout, withTimeout } from './timeout';

export function sanitizeIssueFields(issues: unknown): string[] {
  if (!Array.isArray(issues)) return [];
  const fields: string[] = [];
  for (const issue of issues) {
    if (typeof issue !== 'string') continue;
    const field = issue.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/.test(field)) continue;
    if (!fields.includes(field)) fields.push(field);
    if (fields.length >= 8) break;
  }
  return fields;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Validation field names from the server (never values). */
  readonly issues: string[];
  readonly missing: string[];
  constructor(status: number, code: string, issues?: unknown, missing?: unknown) {
    const fields = sanitizeIssueFields(issues);
    const missingNames = sanitizeIssueFields(
      Array.isArray(missing)
        ? missing.map((m) => String(m).replace(/[^A-Za-z0-9_.]/g, '_'))
        : [],
    );
    super(
      code === 'role_pending'
        ? 'Account pending approval: an admin must assign your role.'
        : code === 'validation_failed' && fields.length > 0
          ? `Please check these fields: ${fields.join(', ')}`
          : `Request failed (${status}): ${code}${missingNames.length ? ` (${missingNames.join(', ')})` : ''}`,
    );
    this.status = status;
    this.code = code;
    this.issues = fields;
    this.missing = missingNames;
  }
}

export async function apiFetch<T>(path: string, init?: {
  method?: string;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
}): Promise<T> {
  const idToken = await firebaseIdToken();
  const method = init?.method ?? (init?.body ? 'POST' : 'GET');
  const headers = {
    ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    ...(init?.headers ?? {}),
  };
  const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
  // Native Capacitor build: same UI, API on the production origin.
  // CapacitorHttp avoids WebView CORS; Bearer auth stays required.
  if (apiBase) {
    try {
      const { Capacitor, CapacitorHttp } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const native = await withTimeout(CapacitorHttp.request({
          url: `${apiBase}${path}`, method, headers: { ...headers, Origin: 'https://localhost' }, data: init?.body,
          connectTimeout: 8000, readTimeout: 12000,
        }), 15000, 'API request');
        const data = native.data as (T & { error?: string; issues?: unknown; missing?: unknown }) | null;
        if (native.status < 200 || native.status >= 300) {
          throw new ApiError(native.status, data?.error ?? 'unknown_error', data?.issues, data?.missing);
        }
        return data as T;
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(0, 'network_unavailable');
    }
  }
  let response: Response;
  try {
    response = await fetchWithTimeout(path, {
      method, credentials: 'same-origin', headers,
      body: init?.body ? JSON.stringify(init.body) : undefined,
    }, 8000);
  } catch {
    throw new ApiError(0, 'network_unavailable');
  }
  const data = (await withTimeout(response.json(), 5000, 'API body').catch(() => null)) as
    | (T & { error?: string; issues?: unknown; missing?: unknown })
    | null;
  if (!response.ok) {
    throw new ApiError(response.status, data?.error ?? 'unknown_error', data?.issues, data?.missing);
  }
  return data as T;
}

type Row = Record<string, unknown>;

// API rows are camelCase (Drizzle); legacy UI expects snake_case.
export function mapProfile(row: Row): Row {
  return {
    ...row,
    user_id: row.userId,
    avatar_url: row.avatarUrl ?? null,
    is_shadow_banned: row.isShadowBanned ?? false,
    is_soft_deleted: row.isSoftDeleted ?? false,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    class_alert_minutes: row.classAlertMinutes ?? 5,
    start_of_week: row.startOfWeek ?? 1,
    show_weekends: row.showWeekends ?? false,
    default_class_duration: row.defaultClassDuration ?? 90,
    primary_color: row.primaryColor ?? '#5F6AF7',
    visit_streak: row.visitStreak ?? 0,
    total_visits: row.totalVisits ?? 0,
    class_id: row.classId ?? null,
    reg_number: row.regNumber ?? null,
    blood_group: row.bloodGroup ?? null,
    social_links: row.socialLinks ?? null,
    grading_system: row.gradingSystem ?? 'numeric_100',
    show_bio: row.showBio ?? true, show_headline: row.showHeadline ?? true,
    show_faculty: row.showFaculty ?? true, show_semester: row.showSemester ?? true,
    show_class_id: row.showClassId ?? false, show_reg_number: row.showRegNumber ?? false,
    show_blood_group: row.showBloodGroup ?? false, show_location: row.showLocation ?? false,
    show_email: row.showEmail ?? false, show_skills: row.showSkills ?? true,
    show_social_links: row.showSocialLinks ?? true, show_stats: row.showStats ?? true,
    show_achievements: row.showAchievements ?? true,
    onboarding_completed: row.profileSetupCompleted ?? false,
    profile_setup_completed: row.profileSetupCompleted ?? false,
  };
}

export function mapTask(row: Row): Row {
  return {
    ...row,
    user_id: row.userId,
    subject_id: row.subjectId ?? null,
    due_date: row.dueDate,
    due_time: row.dueTime ?? null,
    is_completed: row.isCompleted ?? false,
    recurrence_rule: row.recurrenceRule ?? null,
    category: row.category ?? null,
    duration_minutes: row.durationMinutes ?? null,
    color: row.color ?? null,
    remind_minutes: row.remindMinutes ?? null,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

export function mapSubject(row: Row): Row {
  return {
    ...row,
    user_id: row.userId,
    teacher_id: row.teacherId ?? null,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

const TASK_TYPES = ['homework', 'exam', 'assignment', 'reminder'];

/**
 * Legacy snake_case task input -> API camelCase body (allowlist).
 *
 * Create and patch allowlists differ: the strict create schema has no
 * isCompleted (a new task always starts uncompleted, server-set), so
 * sending the form's is_completed:false made every Add Task fail with
 * 400 validation_failed. isCompleted is therefore patch-only.
 * recurrence_rule is forwarded in BOTH modes: it was patch-only, so
 * a repeat picked in Add Task was silently dropped on create and
 * never persisted. Legacy-only fields (subtasks, attachments on
 * create, color, user_id, id) are never forwarded.
 */
export function taskBody(
  input: Row,
  mode: 'create' | 'patch' = 'patch',
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) {
    body.title = typeof input.title === 'string' ? input.title.trim() : input.title;
  }
  if (input.due_date !== undefined) {
    // Accept a full ISO datetime from legacy callers; API wants a date.
    body.dueDate =
      typeof input.due_date === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(input.due_date)
        ? input.due_date.slice(0, 10)
        : input.due_date;
  }
  if (input.due_time !== undefined) {
    // '' (cleared picker) must become null, not fail the time regex.
    body.dueTime =
      typeof input.due_time === 'string' && input.due_time.trim() !== ''
        ? input.due_time.trim().slice(0, 5)
        : null;
  }
  if (input.subject_id !== undefined) {
    body.subjectId =
      input.subject_id && input.subject_id !== 'none' ? input.subject_id : null;
  }
  if (input.notes !== undefined) {
    body.notes =
      typeof input.notes === 'string' && input.notes.trim() === ''
        ? null
        : input.notes;
  }
  if (input.subtasks !== undefined) body.subtasks = input.subtasks;
  if (input.attachments !== undefined) body.attachments = input.attachments;
  if (input.category !== undefined) body.category = input.category || null;
  if (input.duration_minutes !== undefined) body.durationMinutes = input.duration_minutes ?? null;
  if (input.color !== undefined) body.color = input.color ?? null;
  if (input.remind_minutes !== undefined) body.remindMinutes = input.remind_minutes ?? null;
  if (input.recurrence_rule !== undefined) {
    body.recurrenceRule =
      typeof input.recurrence_rule === 'string' && input.recurrence_rule.trim() !== ''
        ? input.recurrence_rule.trim()
        : null;
  }
  if (mode === 'patch' && input.is_completed !== undefined) {
    body.isCompleted = input.is_completed;
  }
  if (input.type !== undefined) {
    body.type = TASK_TYPES.includes(String(input.type)) ? input.type : 'homework';
  }
  if (input.priority !== undefined) {
    body.priority = ['low', 'medium', 'high'].includes(String(input.priority))
      ? input.priority : 'medium';
  }
  return body;
}
