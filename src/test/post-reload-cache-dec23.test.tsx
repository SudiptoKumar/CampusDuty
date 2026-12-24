/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import type { ReactNode } from 'react';

/**
 * Scope A regression suite: reload skeleton, reaction/bookmark
 * flicker + rapid toggle, edit/delete stale-until-reload, and
 * optimistic/cache invalidation across every list.
 */

// In-memory stand-in for the Neon compat client: chainable,
// thenable, with a server delay so optimistic state can be
// asserted before the "server" answers.
const fake = vi.hoisted(() => {
  type Row = Record<string, any>;
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  let delayMs = 15;

  function reset(seed: Record<string, Row[]> = {}) {
    for (const key of Object.keys(tables)) delete tables[key];
    for (const [key, rows] of Object.entries(seed)) {
      tables[key] = rows.map((row) => ({ ...row }));
    }
    seq = 0;
    delayMs = 15;
  }

  class Builder {
    mode: 'select' | 'insert' | 'update' | 'delete' = 'select';
    payload: any = null;
    filters: [string, unknown][] = [];
    singleMode: 'single' | 'maybe' | null = null;
    constructor(private table: string) {}
    select() { return this; }
    insert(rows: any) { this.mode = 'insert'; this.payload = rows; return this; }
    update(patch: any) { this.mode = 'update'; this.payload = patch; return this; }
    delete() { this.mode = 'delete'; return this; }
    eq(col: string, val: unknown) { this.filters.push([col, val]); return this; }
    neq(col: string, val: unknown) { this.filters.push([col, val]); return this; }
    gte() { return this; }
    lte() { return this; }
    not() { return this; }
    order() { return this; }
    limit() { return this; }
    single() { this.singleMode = 'single'; return this; }
    maybeSingle() { this.singleMode = 'maybe'; return this; }
    private matching(rows: Row[]) {
      return rows.filter((row) =>
        this.filters.every(([col, val]) => row[col] === val),
      );
    }
    private async execute(): Promise<any> {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      const rows = (tables[this.table] ??= []);
      if (this.mode === 'insert') {
        const input = Array.isArray(this.payload) ? this.payload : [this.payload];
        const inserted = input.map((row: Row) => ({
          id: `srv-${++seq}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...row,
        }));
        rows.push(...inserted);
        if (this.singleMode) return { data: inserted[0], error: null };
        return { data: inserted, error: null, count: inserted.length };
      }
      if (this.mode === 'update') {
        const matched = this.matching(rows);
        matched.forEach((row) => Object.assign(row, this.payload));
        if (this.singleMode === 'single') {
          return matched.length
            ? { data: matched[0], error: null }
            : { data: null, error: new Error('No rows found') };
        }
        return { data: matched, error: null, count: matched.length };
      }
      if (this.mode === 'delete') {
        const matched = this.matching(rows);
        tables[this.table] = rows.filter((row) => !matched.includes(row));
        return { data: null, error: null, count: matched.length };
      }
      const matched = this.matching(rows).map((row) => ({ ...row }));
      if (this.singleMode === 'single') {
        return matched.length
          ? { data: matched[0], error: null }
          : { data: null, error: new Error('No rows found') };
      }
      if (this.singleMode === 'maybe') return { data: matched[0] ?? null, error: null };
      return { data: matched, error: null, count: matched.length };
    }
    then(onFulfilled: any, onRejected: any) {
      return this.execute().then(onFulfilled, onRejected);
    }
  }

  const supabase = {
    from: (table: string) => new Builder(table),
    rpc: async () => ({ data: [], error: null }),
    auth: {
      getUser: async () => ({
        data: { user: { id: 'u1', email: 'test@example.com' } },
        error: null,
      }),
    },
    channel: () => {
      const ch: any = { on: () => ch, subscribe: () => ch };
      return ch;
    },
    removeChannel: async () => 'ok',
  };

  return { tables, reset, supabase, setDelay: (ms: number) => { delayMs = ms; } };
});

const api = vi.hoisted(() => ({
  calls: [] as { path: string; init?: any }[],
  delayMs: 15,
  reset() { this.calls = []; this.delayMs = 15; },
}));

vi.mock('@/integrations/supabase/client', () => ({ supabase: fake.supabase }));
vi.mock('@/features/auth', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'test@example.com', user_metadata: { name: 'Test User' } },
  }),
}));
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'test@example.com', user_metadata: { name: 'Test User' } },
  }),
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api', () => ({
  apiFetch: async (path: string, init?: any) => {
    api.calls.push({ path, init });
    await new Promise((resolve) => setTimeout(resolve, api.delayMs));
    if (path === '/api/subjects' && init?.body) {
      return { subject: { id: 'srv-subject', user_id: 'u1', ...init.body, teacher_id: init.body.teacherId ?? null } };
    }
    if (path.startsWith('/api/subjects/') && init?.method === 'PATCH') {
      return { subject: { id: path.split('/').pop(), user_id: 'u1', name: init.body.name ?? 'Subject', color: '#15803d', icon: null, room: null, teacher_id: null } };
    }
    if (path === '/api/tasks' && init?.body) {
      return { task: { id: 'srv-task', user_id: 'u1', title: init.body.title, due_date: init.body.dueDate, is_completed: false } };
    }
    if (path.startsWith('/api/tasks/') && init?.method === 'PATCH') {
      return { task: { id: path.split('/').pop(), user_id: 'u1', title: 'Task', due_date: '2026-12-24', is_completed: !!init.body.isCompleted } };
    }
    return {};
  },
  mapSubject: (row: any) => row,
  mapTask: (row: any) => row,
  taskBody: (input: any) => ({
    title: input.title,
    dueDate: input.due_date,
    isCompleted: input.is_completed,
  }),
}));
vi.mock('@/features/classroom/components/MarkdownTextarea', () => ({
  default: ({ value, onChange }: any) => (
    <textarea aria-label="Post content" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import {
  applyOptimisticToQueries, beginOptimistic, enqueueSerial,
  patchById, removeById, replaceTempById, rollbackOptimistic,
  settleToggle, upsertById,
} from '@/lib/optimistic';
import { createQueryClient } from '@/lib/queryClient';
import { DashboardSkeleton } from '@/components/shared/DashboardSkeleton';
import { PremiumLoadingScreen } from '@/components/shared/PremiumLoadingScreen';
import { EditPostSheet } from '@/features/classroom/components/EditPostSheet';
import {
  useCreateComment, useDeletePost, useToggleBookmark,
  useTogglePinPost, useToggleReaction, useUpdatePost,
} from '@/hooks/useClassroomPosts';
import { useCreateSubject, useDeleteSubject, useUpdateSubject } from '@/hooks/useSubjects';
import { useCreateTask, useDeleteTask, useToggleTaskComplete } from '@/hooks/useTasks';
import { useDeleteTeacher } from '@/hooks/useTeachers';
import { useDeleteNote, useUpdateNote } from '@/hooks/useNotes';
import { useDeleteGrade } from '@/hooks/useGrades';
import { useDeleteListing, useUpdateListingStatus } from '@/hooks/useMarketplace';
import { useDeleteEvent, useUpdateEvent } from '@/hooks/useEvents';
import { useDeleteSharedLink } from '@/hooks/useSharedLinks';

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
}
function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}
const post = (id: string, content = 'hello') => ({
  id, user_id: 'u1', content, is_pinned: false, is_published: true,
  scheduled_at: null, created_at: '2026-12-23T00:00:00Z',
  updated_at: '2026-12-23T00:00:00Z', visibility: 'everyone', tags: [],
});

beforeEach(() => {
  fake.reset();
  api.reset();
  vi.clearAllMocks();
});

describe('optimistic helper', () => {
  it('patch/remove/upsert/replaceTemp keep list identity semantics', () => {
    const list = [{ id: 'a', v: 1 }, { id: 'b', v: 2 }];
    expect(patchById(list, 'a', { v: 9 })).toEqual([{ id: 'a', v: 9 }, { id: 'b', v: 2 }]);
    expect(removeById(list, 'a')).toEqual([{ id: 'b', v: 2 }]);
    expect(upsertById(list, { id: 'c', v: 3 })[0].id).toBe('c');
    expect(upsertById(list, { id: 'b', v: 5 })).toEqual([{ id: 'a', v: 1 }, { id: 'b', v: 5 }]);
    expect(replaceTempById([{ id: 'temp-1', v: 1, keep: 'x' } as any], 'temp-1', { id: 'srv', v: 2 } as any))
      .toEqual([{ id: 'srv', v: 2, keep: 'x' }]);
  });

  it('enqueueSerial runs in call order and survives a failure', async () => {
    const order: string[] = [];
    const first = enqueueSerial('k1', async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push('first');
      throw new Error('boom');
    });
    const second = enqueueSerial('k1', async () => { order.push('second'); return 2; });
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe(2);
    expect(order).toEqual(['first', 'second']);
  });

  it('rollback of an older tap does not clobber a newer tap; only latest settle invalidates', async () => {
    const client = makeClient();
    client.setQueryData(['items'], [{ id: 'a' }]);
    const older = await beginOptimistic(client, [['items']], 'item-a');
    client.setQueryData(['items'], [{ id: 'a' }, { id: 'b' }]);
    const newer = await beginOptimistic(client, [['items']], 'item-a');
    rollbackOptimistic(client, older);
    expect(client.getQueryData(['items'])).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(settleToggle(client, [['items']], older)).toBeUndefined();
    expect(settleToggle(client, [['items']], newer)).toBeInstanceOf(Promise);
  });

  it('applyOptimisticToQueries respects filtered lists', () => {
    const client = makeClient();
    client.setQueryData(['marketplace', 'books'], [{ id: 'a' }]);
    client.setQueryData(['marketplace', 'mine'], [{ id: 'a' }]);
    applyOptimisticToQueries(client, ['marketplace'], (key, list) =>
      key[1] === 'mine' ? [...list, { id: 'b' }] : list,
    );
    expect(client.getQueryData(['marketplace', 'books'])).toHaveLength(1);
    expect(client.getQueryData(['marketplace', 'mine'])).toHaveLength(2);
  });

  it('query client defaults stop refetch flicker and mutation replay', () => {
    const client = createQueryClient();
    const defaults = client.getDefaultOptions();
    expect(defaults.queries?.staleTime).toBe(30 * 1000);
    expect(defaults.queries?.retry).toBe(1);
    expect(defaults.mutations?.retry).toBe(0);
  });
});

describe('reload skeleton', () => {
  it('dashboard fallback is a layout skeleton, not a blank splash', () => {
    render(<DashboardSkeleton />);
    expect(screen.getByTestId('dashboard-skeleton')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Loading');
  });

  it('auth loading screen carries skeleton rows under the brand', () => {
    const { container } = render(<PremiumLoadingScreen label="Checking" />);
    expect(screen.getByTestId('loading-skeleton')).toBeInTheDocument();
    expect(container.querySelectorAll('.cd-loading__row')).toHaveLength(3);
  });

  it('inline boot splash in index.html has skeleton rows and dark scheme', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html.match(/cd-boot-row/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).toContain('Loading Campus Duty');
  });
});

describe('bookmark rapid toggle', () => {
  it('three rapid taps settle bookmarked, server and cache agree', async () => {
    fake.reset({ post_bookmarks: [] });
    const client = makeClient();
    client.setQueryData(['post-bookmarks', 'u1'], []);
    const { result } = renderHook(() => useToggleBookmark(), { wrapper: wrapper(client) });

    let taps!: Promise<unknown>[];
    act(() => {
      taps = [
        result.current.mutateAsync('p1'),
        result.current.mutateAsync('p1'),
        result.current.mutateAsync('p1'),
      ];
    });
    // Optimistic state is instant even though the server is slow.
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['post-bookmarks', 'u1'])).toHaveLength(1),
    );
    await act(async () => { await Promise.all(taps); });
    expect(fake.tables.post_bookmarks).toHaveLength(1);
    expect(client.getQueryData<any[]>(['post-bookmarks', 'u1'])).toHaveLength(1);
  });

  it('two rapid taps settle unbookmarked with no duplicate rows', async () => {
    fake.reset({ post_bookmarks: [{ id: 'b1', user_id: 'u1', post_id: 'p1' }] });
    const client = makeClient();
    client.setQueryData(['post-bookmarks', 'u1'], [{ id: 'b1', user_id: 'u1', post_id: 'p1' }]);
    const { result } = renderHook(() => useToggleBookmark(), { wrapper: wrapper(client) });

    let taps!: Promise<unknown>[];
    act(() => {
      taps = [result.current.mutateAsync('p1'), result.current.mutateAsync('p1')];
    });
    await act(async () => { await Promise.all(taps); });
    // Start bookmarked, two toggles: still bookmarked, exactly one row.
    expect(fake.tables.post_bookmarks).toHaveLength(1);
    expect(client.getQueryData<any[]>(['post-bookmarks', 'u1'])).toHaveLength(1);
  });
});

describe('reaction toggle', () => {
  it('switching emoji replaces instead of stacking; same emoji removes', async () => {
    const mine = { id: 'r1', post_id: 'p1', user_id: 'u1', emoji: '👍', created_at: '' };
    fake.reset({ post_reactions: [mine] });
    const client = makeClient();
    client.setQueryData(['post-reactions', 'p1'], [mine]);
    const { result } = renderHook(() => useToggleReaction(), { wrapper: wrapper(client) });

    act(() => result.current.mutate({ postId: 'p1', emoji: '❤️' }));
    await waitFor(() => {
      const cached = client.getQueryData<any[]>(['post-reactions', 'p1'])!;
      expect(cached).toHaveLength(1);
      expect(cached[0].emoji).toBe('❤️');
    });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(fake.tables.post_reactions).toHaveLength(1);
    expect(fake.tables.post_reactions[0].emoji).toBe('❤️');

    await act(async () => {
      await result.current.mutateAsync({ postId: 'p1', emoji: '❤️' });
    });
    expect(fake.tables.post_reactions).toHaveLength(0);
    expect(client.getQueryData<any[]>(['post-reactions', 'p1'])).toHaveLength(0);
  });
});

describe('post edit/delete', () => {
  it('delete removes on first tap before the server answers', async () => {
    fake.reset({ classroom_posts: [post('p1')] });
    const client = makeClient();
    client.setQueryData(['classroom-posts'], [post('p1')]);
    const { result } = renderHook(() => useDeletePost(), { wrapper: wrapper(client) });

    act(() => result.current.mutate('p1'));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['classroom-posts'])).toHaveLength(0),
    );
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(fake.tables.classroom_posts).toHaveLength(0);
  });

  it('zero-row delete is an error and rolls back, not fake success', async () => {
    fake.reset({ classroom_posts: [] });
    const client = makeClient();
    client.setQueryData(['classroom-posts'], [post('ghost')]);
    const { result } = renderHook(() => useDeletePost(), { wrapper: wrapper(client) });

    act(() => result.current.mutate('ghost'));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(client.getQueryData<any[]>(['classroom-posts'])).toHaveLength(1);
  });

  it('edit is visible instantly and persists', async () => {
    fake.reset({ classroom_posts: [post('p1', 'old')] });
    const client = makeClient();
    client.setQueryData(['classroom-posts'], [post('p1', 'old')]);
    const { result } = renderHook(() => useUpdatePost(), { wrapper: wrapper(client) });

    act(() => result.current.mutate({ postId: 'p1', content: 'new text' }));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['classroom-posts'])![0].content).toBe('new text'),
    );
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(fake.tables.classroom_posts[0].content).toBe('new text');
  });

  it('pin uses desired state and re-sorts pinned first', async () => {
    fake.reset({ classroom_posts: [post('p1'), post('p2')] });
    const client = makeClient();
    client.setQueryData(['classroom-posts'], [post('p1'), post('p2')]);
    const { result } = renderHook(() => useTogglePinPost(), { wrapper: wrapper(client) });

    act(() => result.current.mutate({ postId: 'p2', isPinned: true }));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['classroom-posts'])![0].id).toBe('p2'),
    );
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(fake.tables.classroom_posts.find((row) => row.id === 'p2')?.is_pinned).toBe(true);
  });

  it('comment appears instantly and temp id is replaced by server id', async () => {
    fake.reset({ post_comments: [] });
    const client = makeClient();
    client.setQueryData(['post-comments', 'p1'], []);
    const { result } = renderHook(() => useCreateComment(), { wrapper: wrapper(client) });

    act(() => result.current.mutate({ postId: 'p1', content: 'first!' }));
    await waitFor(() => {
      const cached = client.getQueryData<any[]>(['post-comments', 'p1'])!;
      expect(cached).toHaveLength(1);
      expect(cached[0].content).toBe('first!');
    });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    const cached = client.getQueryData<any[]>(['post-comments', 'p1'])!;
    expect(cached[0].id).not.toMatch(/^temp-/);
    expect(fake.tables.post_comments).toHaveLength(1);
  });

  it('edit sheet re-syncs content on reopen instead of showing stale text', () => {
    const v1 = { id: 'p1', content: 'version one', scheduled_at: null, is_published: true };
    const v2 = { ...v1, content: 'version two' };
    const client = makeClient();
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <EditPostSheet open onOpenChange={() => {}} post={v1} />
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText('Post content')).toHaveValue('version one');
    rerender(
      <QueryClientProvider client={client}>
        <EditPostSheet open={false} onOpenChange={() => {}} post={v2} />
      </QueryClientProvider>,
    );
    rerender(
      <QueryClientProvider client={client}>
        <EditPostSheet open onOpenChange={() => {}} post={v2} />
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText('Post content')).toHaveValue('version two');
  });
});

describe('every list: optimistic delete/update/create', () => {
  it('subject create/update/delete are instant', async () => {
    const client = makeClient();
    client.setQueryData(['subjects', 'u1'], [{ id: 's1', name: 'Math' }]);
    const create = renderHook(() => useCreateSubject(), { wrapper: wrapper(client) });
    act(() => create.result.current.mutate({ name: 'Physics' } as any));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['subjects', 'u1'])!.some((s) => s.name === 'Physics')).toBe(true),
    );
    await waitFor(() => expect(create.result.current.isPending).toBe(false));
    expect(client.getQueryData<any[]>(['subjects', 'u1'])!.some((s) => s.id === 'srv-subject')).toBe(true);

    const update = renderHook(() => useUpdateSubject(), { wrapper: wrapper(client) });
    act(() => update.result.current.mutate({ id: 's1', name: 'Maths' } as any));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['subjects', 'u1'])!.find((s) => s.id === 's1')?.name).toBe('Maths'),
    );
    await waitFor(() => expect(update.result.current.isPending).toBe(false));

    const del = renderHook(() => useDeleteSubject(), { wrapper: wrapper(client) });
    act(() => del.result.current.mutate('s1'));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['subjects', 'u1'])!.some((s) => s.id === 's1')).toBe(false),
    );
    await waitFor(() => expect(del.result.current.isPending).toBe(false));
  });

  it('teacher/note/grade/share deletes remove instantly', async () => {
    fake.reset({
      teachers: [{ id: 't1' }],
      notes: [{ id: 'n1', title: 'N', is_pinned: false, updated_at: '' }],
      grades: [{ id: 'g1' }],
      shared_links: [{ id: 'l1', title: 'Share' }],
    });
    const client = makeClient();
    client.setQueryData(['teachers', 'u1'], [{ id: 't1' }]);
    client.setQueryData(['notes', 'u1'], [{ id: 'n1', title: 'N', is_pinned: false, updated_at: '' }]);
    client.setQueryData(['grades', 'u1'], [{ id: 'g1' }]);
    client.setQueryData(['shared-links', 'u1'], [{ id: 'l1', title: 'Share' }]);

    const teacher = renderHook(() => useDeleteTeacher(), { wrapper: wrapper(client) });
    const note = renderHook(() => useDeleteNote(), { wrapper: wrapper(client) });
    const grade = renderHook(() => useDeleteGrade(), { wrapper: wrapper(client) });
    const share = renderHook(() => useDeleteSharedLink(), { wrapper: wrapper(client) });

    act(() => {
      teacher.result.current.mutate('t1');
      note.result.current.mutate('n1');
      grade.result.current.mutate('g1');
      share.result.current.mutate('l1');
    });
    await waitFor(() => {
      expect(client.getQueryData<any[]>(['teachers', 'u1'])).toHaveLength(0);
      expect(client.getQueryData<any[]>(['notes', 'u1'])).toHaveLength(0);
      expect(client.getQueryData<any[]>(['grades', 'u1'])).toHaveLength(0);
      expect(client.getQueryData<any[]>(['shared-links', 'u1'])).toHaveLength(0);
    });
    await waitFor(() => {
      expect(teacher.result.current.isPending).toBe(false);
      expect(share.result.current.isPending).toBe(false);
    });
    expect(fake.tables.teachers).toHaveLength(0);
    expect(fake.tables.shared_links).toHaveLength(0);
  });

  it('note pin update re-sorts pinned first instantly', async () => {
    fake.reset({
      notes: [
        { id: 'n1', title: 'A', is_pinned: false, updated_at: '2026-12-23T02:00:00Z' },
        { id: 'n2', title: 'B', is_pinned: false, updated_at: '2026-12-23T01:00:00Z' },
      ],
    });
    const client = makeClient();
    client.setQueryData(['notes', 'u1'], [
      { id: 'n1', title: 'A', is_pinned: false, updated_at: '2026-12-23T02:00:00Z' },
      { id: 'n2', title: 'B', is_pinned: false, updated_at: '2026-12-23T01:00:00Z' },
    ]);
    const { result } = renderHook(() => useUpdateNote(), { wrapper: wrapper(client) });
    act(() => result.current.mutate({ id: 'n2', is_pinned: true }));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['notes', 'u1'])![0].id).toBe('n2'),
    );
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it('task create/toggle/delete are instant', async () => {
    const client = makeClient();
    client.setQueryData(['tasks', 'u1'], [{ id: 'task1', title: 'Old', is_completed: false }]);
    const create = renderHook(() => useCreateTask(), { wrapper: wrapper(client) });
    act(() => create.result.current.mutate({ title: 'New task', due_date: '2026-12-24' } as any));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['tasks', 'u1'])!.some((t) => t.title === 'New task')).toBe(true),
    );
    await waitFor(() => expect(create.result.current.isPending).toBe(false));

    const toggle = renderHook(() => useToggleTaskComplete(), { wrapper: wrapper(client) });
    act(() => toggle.result.current.mutate({ id: 'task1', is_completed: true }));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['tasks', 'u1'])!.find((t) => t.id === 'task1')?.is_completed).toBe(true),
    );
    await waitFor(() => expect(toggle.result.current.isPending).toBe(false));

    const del = renderHook(() => useDeleteTask(), { wrapper: wrapper(client) });
    act(() => del.result.current.mutate('task1'));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['tasks', 'u1'])!.some((t) => t.id === 'task1')).toBe(false),
    );
    await waitFor(() => expect(del.result.current.isPending).toBe(false));
  });

  it('marketplace sold status leaves public list, stays in mine; delete removes both', async () => {
    const listing = {
      id: 'm1', user_id: 'u1', title: 'Book', description: null, price: 10,
      category: 'books', condition: 'good', image_urls: [], status: 'active',
      created_at: '', updated_at: '',
    };
    fake.reset({ marketplace_listings: [listing] });
    const client = makeClient();
    client.setQueryData(['marketplace', 'books'], [listing]);
    client.setQueryData(['marketplace', 'mine'], [listing]);

    const status = renderHook(() => useUpdateListingStatus(), { wrapper: wrapper(client) });
    act(() => status.result.current.mutate({ id: 'm1', status: 'sold' }));
    await waitFor(() => {
      expect(client.getQueryData<any[]>(['marketplace', 'books'])).toHaveLength(0);
      expect(client.getQueryData<any[]>(['marketplace', 'mine'])![0].status).toBe('sold');
    });
    await waitFor(() => expect(status.result.current.isPending).toBe(false));

    const del = renderHook(() => useDeleteListing(), { wrapper: wrapper(client) });
    act(() => del.result.current.mutate('m1'));
    await waitFor(() =>
      expect(client.getQueryData<any[]>(['marketplace', 'mine'])).toHaveLength(0),
    );
    await waitFor(() => expect(del.result.current.isPending).toBe(false));
    expect(fake.tables.marketplace_listings).toHaveLength(0);
  });

  it('calendar event date move crosses cached month lists; delete removes', async () => {
    const event = {
      id: 'e1', title: 'Fair', description: null, event_date: '2026-12-10',
      start_time: null, end_time: null, location: null, event_type: 'event',
      created_by: 'u1', faculty: null, is_global: false, created_at: '', updated_at: '',
    };
    fake.reset({ campus_events: [event] });
    const client = makeClient();
    const decKey = ['campus_events', new Date(2026, 11, 1).toISOString()];
    const janKey = ['campus_events', new Date(2027, 0, 1).toISOString()];
    client.setQueryData(decKey, [event]);
    client.setQueryData(janKey, []);

    const update = renderHook(() => useUpdateEvent(), { wrapper: wrapper(client) });
    act(() => update.result.current.mutate({
      id: 'e1', title: 'Fair', event_date: '2027-01-05', event_type: 'event',
    }));
    await waitFor(() => {
      expect(client.getQueryData<any[]>(decKey)).toHaveLength(0);
      expect(client.getQueryData<any[]>(janKey)).toHaveLength(1);
    });
    await waitFor(() => expect(update.result.current.isPending).toBe(false));

    const del = renderHook(() => useDeleteEvent(), { wrapper: wrapper(client) });
    act(() => del.result.current.mutate('e1'));
    await waitFor(() => expect(client.getQueryData<any[]>(janKey)).toHaveLength(0));
    await waitFor(() => expect(del.result.current.isPending).toBe(false));
    expect(fake.tables.campus_events).toHaveLength(0);
  });
});
