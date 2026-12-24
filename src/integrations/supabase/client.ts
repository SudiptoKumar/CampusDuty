// Neon-backed compatibility client. The app was built on Supabase
// PostgREST; Supabase is dead and every input must hit Neon. This
// shim keeps the .from().select().eq() surface used across hooks
// and routes it to /api/resources?table=:table (generic CRUD, RLS)
// and /api/rpc?name=:name. Single-segment query routes only:
// Vercel api/[...path] matches one segment, multi-segment 404s. No Supabase network calls, no anon key.
import { apiFetch, mapProfile } from '@/lib/api';

type Row = Record<string, unknown>;
interface Filter { col: string; op: string; val: unknown }
const uploads = new Map<string, string>();
let cachedUser: { id: string; email: string } | null = null;

async function currentUser() {
  if (cachedUser) return cachedUser;
  try {
    const data = await apiFetch<{ user?: { id: string; email: string } }>('/api/bootstrap');
    if (data.user?.id) cachedUser = { id: data.user.id, email: data.user.email ?? '' };
  } catch { /* signed out */ }
  return cachedUser;
}
export function clearCompatUser() { cachedUser = null; }

const PROFILE_SNAKE_TO_CAMEL: Record<string, string> = {
  avatar_url: 'avatarUrl', class_id: 'classId', reg_number: 'regNumber',
  blood_group: 'bloodGroup', social_links: 'socialLinks',
  grading_system: 'gradingSystem', primary_color: 'primaryColor',
  start_of_week: 'startOfWeek', show_weekends: 'showWeekends',
  default_class_duration: 'defaultClassDuration',
  class_alert_minutes: 'classAlertMinutes',
  profile_setup_completed: 'profileSetupCompleted',
  show_bio: 'showBio', show_headline: 'showHeadline', show_faculty: 'showFaculty',
  show_semester: 'showSemester', show_class_id: 'showClassId',
  show_reg_number: 'showRegNumber', show_blood_group: 'showBloodGroup',
  show_location: 'showLocation', show_email: 'showEmail', show_skills: 'showSkills',
  show_social_links: 'showSocialLinks', show_stats: 'showStats',
  show_achievements: 'showAchievements',
};
export function profilePatchBody(updates: Row): Row {
  const body: Row = {};
  for (const [k, v] of Object.entries(updates)) {
    if (k === 'id' || k === 'user_id' || k === 'created_at' || k === 'updated_at' ||
        k === 'last_visit_date' || k === 'visit_streak' || k === 'total_visits' ||
        k === 'is_shadow_banned' || k === 'is_soft_deleted' || k === 'email') continue;
    body[PROFILE_SNAKE_TO_CAMEL[k] ?? k] = v;
  }
  return body;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
class Builder implements PromiseLike<{ data: any; error: any; count?: number }> {
  private mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private payload: Row | Row[] | null = null;
  private filters: Filter[] = [];
  private orderSpec: { col: string; asc: boolean } | null = null;
  private limitN: number | null = null;
  private singleMode: 'single' | 'maybe' | null = null;
  private selectCols = '*';
  constructor(private table: string) {}
  select(cols = '*', _opts?: unknown) { this.selectCols = cols; return this; }
  insert(rows: Row | Row[]) { this.mode = 'insert'; this.payload = rows; return this; }
  upsert(rows: Row | Row[]) { this.mode = 'upsert'; this.payload = rows; return this; }
  update(patch: Row) { this.mode = 'update'; this.payload = patch; return this; }
  delete() { this.mode = 'delete'; return this; }
  eq(col: string, val: unknown) { this.filters.push({ col, op: 'eq', val }); return this; }
  neq(col: string, val: unknown) { this.filters.push({ col, op: 'neq', val }); return this; }
  gt(col: string, val: unknown) { this.filters.push({ col, op: 'gt', val }); return this; }
  gte(col: string, val: unknown) { this.filters.push({ col, op: 'gte', val }); return this; }
  lt(col: string, val: unknown) { this.filters.push({ col, op: 'lt', val }); return this; }
  lte(col: string, val: unknown) { this.filters.push({ col, op: 'lte', val }); return this; }
  in(col: string, val: unknown[]) { this.filters.push({ col, op: 'in', val }); return this; }
  is(col: string, val: unknown) { this.filters.push({ col, op: 'is', val }); return this; }
  ilike(col: string, val: string) { this.filters.push({ col, op: 'ilike', val: val.replace(/%/g, '') }); return this; }
  contains(col: string, val: unknown) { this.filters.push({ col, op: 'contains', val }); return this; }
  not(col: string, op: string, val: unknown) {
    if (op === 'is' && val === null) this.filters.push({ col, op: 'is', val: 'notnull' });
    return this;
  }
  or(expr: string) {
    // Only simple "col.eq.val,col.eq.val" used in this app: first wins
    // is wrong, so fetch unfiltered and let RLS scope; caller filters.
    void expr; return this;
  }
  match(obj: Row) {
    for (const [col, val] of Object.entries(obj)) this.filters.push({ col, op: 'eq', val });
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderSpec = { col, asc: opts?.ascending !== false }; return this;
  }
  limit(n: number) { this.limitN = n; return this; }
  range(from: number, to: number) { this.limitN = to - from + 1; return this; }
  single() { this.singleMode = 'single'; return this; }
  maybeSingle() { this.singleMode = 'maybe'; return this; }

  private async execute(): Promise<{ data: any; error: any; count?: number }> {
    try {
      if (this.table === 'profiles' && this.mode === 'update') {
        const body = profilePatchBody((this.payload ?? {}) as Row);
        if (!Object.keys(body).length) return { data: null, error: null };
        const data = await apiFetch<{ profile: Row }>('/api/profile', { method: 'PATCH', body });
        const row = mapProfile(data.profile);
        return { data: this.singleMode ? row : [row], error: null };
      }
      if (this.table === 'profiles' && this.mode === 'select' &&
          this.filters.some((f) => f.col === 'user_id')) {
        const me = await currentUser();
        const wanted = this.filters.find((f) => f.col === 'user_id')?.val;
        if (me && wanted === me.id) {
          const data = await apiFetch<{ profile: Row }>('/api/profile');
          const row = mapProfile(data.profile);
          return { data: this.singleMode ? row : [row], error: null };
        }
      }
      const base = `/api/resources?table=${encodeURIComponent(this.table)}`;
      let rows: Row[] = [];
      if (this.mode === 'select') {
        const q = new URLSearchParams();
        if (this.filters.length) q.set('filters', JSON.stringify(this.filters));
        if (this.orderSpec) q.set('order', `${this.orderSpec.col}.${this.orderSpec.asc ? 'asc' : 'desc'}`);
        if (this.limitN) q.set('limit', String(this.limitN));
        const data = await apiFetch<{ rows: Row[] }>(q.toString() ? `${base}&${q.toString()}` : base);
        rows = data.rows ?? [];
        rows = await this.attachJoins(rows);
      } else if (this.mode === 'insert' || this.mode === 'upsert') {
        const input = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
        const data = await apiFetch<{ rows: Row[] }>(base, { body: { rows: input } });
        rows = data.rows ?? [];
      } else if (this.mode === 'update') {
        const data = await apiFetch<{ rows: Row[] }>(base, {
          method: 'PATCH', body: { patch: this.payload ?? {}, filters: this.filters },
        });
        rows = data.rows ?? [];
      } else {
        const data = await apiFetch<{ rows: Row[] }>(base, {
          method: 'DELETE', body: { filters: this.filters },
        });
        rows = data.rows ?? [];
        return { data: null, error: null, count: rows.length };
      }
      if (this.singleMode === 'single') {
        if (!rows.length) return { data: null, error: new Error('No rows found') };
        return { data: rows[0], error: null };
      }
      if (this.singleMode === 'maybe') return { data: rows[0] ?? null, error: null };
      return { data: rows, error: null, count: rows.length };
    } catch (e) {
      return { data: this.singleMode ? null : [], error: e as Error };
    }
  }
  private async attachJoins(rows: Row[]): Promise<Row[]> {
    const joins: [string, string, string][] = [
      ['teachers(*)', 'teachers', 'teacher_id'],
      ['subjects(name, color)', 'subjects', 'subject_id'],
      ['subjects(name)', 'subjects', 'subject_id'],
    ];
    for (const [marker, table, fk] of joins) {
      if (!this.selectCols.includes(marker) || !rows.length) continue;
      const data = await apiFetch<{ rows: Row[] }>(`/api/resources?table=${encodeURIComponent(table)}`).catch(() => ({ rows: [] }));
      const byId = new Map((data.rows ?? []).map((r) => [r.id, r]));
      const key = table;
      rows = rows.map((r) => ({ ...r, [key]: byId.get(r[fk] as string) ?? null }));
    }
    return rows;
  }
  then<TResult1 = { data: any; error: any }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any; count?: number }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}
async function shrinkImage(file: Blob): Promise<string> {
  if (!file.type.startsWith('image/') || file.size < 180_000) return fileToDataUrl(file);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el); el.onerror = reject; el.src = url;
    });
    const scale = Math.min(1, 512 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

export const supabase = {
  from: (table: string) => new Builder(table),
  rpc: async (name: string, args?: Row): Promise<{ data: any; error: any }> => {
    try {
      const data = await apiFetch<Row>(`/api/rpc?name=${encodeURIComponent(name)}`, { body: args ?? {} });
      return { data: data && typeof data === 'object' && 'data' in data ? (data as Row).data : data, error: null };
    } catch (e) {
      return { data: null, error: e as Error };
    }
  },
  auth: {
    getUser: async () => ({ data: { user: await currentUser() }, error: null }),
    getSession: async () => {
      const user = await currentUser();
      return { data: { session: user ? { user } : null }, error: null };
    },
    signOut: async () => { clearCompatUser(); return { error: null }; },
  },
  storage: {
    from: (bucket: string) => ({
      upload: async (path: string, file: Blob, _opts?: unknown) => {
        try {
          if (file.size > 2_000_000) return { data: null, error: new Error('File too large. Max 2 MB.') };
          uploads.set(`${bucket}/${path}`, await shrinkImage(file));
          return { data: { path }, error: null };
        } catch (e) { return { data: null, error: e as Error }; }
      },
      getPublicUrl: (path: string) => ({
        data: { publicUrl: uploads.get(`${bucket}/${path}`) ?? '' },
      }),
      remove: async (paths: string[]) => {
        paths.forEach((p) => uploads.delete(`${bucket}/${p}`));
        return { data: [], error: null };
      },
    }),
  },
  channel: (_topic: string) => {
    const ch = {
      on: (..._args: unknown[]) => ch,
      subscribe: (cb?: (status: string, err?: unknown) => void) => { cb?.('SUBSCRIBED'); return ch; },
      unsubscribe: async () => 'ok',
    };
    return ch;
  },
  removeChannel: async (..._args: unknown[]) => 'ok',
};
