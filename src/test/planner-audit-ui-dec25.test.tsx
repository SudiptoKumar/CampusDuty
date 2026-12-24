// Planner audit B5/B6 UI-level regressions: offline-created task
// edit/delete/toggle/bulk coalesce into the queue even while
// online, toggle queues offline, and a dead letter surfaces its
// task title in the banner.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  calls: [] as { path: string; method?: string }[],
  handler: null as null | ((path: string, init?: { method?: string; body?: Record<string, unknown> }) => Promise<unknown>),
}));

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'test@example.com' } }),
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string) {
      super(code);
      this.status = status;
      this.code = code;
    }
  }
  return {
    ApiError,
    apiFetch: async (path: string, init?: { method?: string; body?: Record<string, unknown> }) => {
      api.calls.push({ path, method: init?.method });
      if (!api.handler) throw new ApiError(0, 'network_unavailable');
      return api.handler(path, init);
    },
    mapTask: (row: Record<string, unknown>) => row,
    taskBody: (input: Record<string, unknown>) => ({
      title: input.title,
      dueDate: input.due_date,
      isCompleted: input.is_completed,
    }),
  };
});

import { ApiError } from '@/lib/api';
import { OfflineBanner } from '@/components/shared/OfflineBanner';
import {
  useBulkDeleteTasks, useBulkUpdateTasks, useDeleteTask, useToggleTaskComplete, useUpdateTask,
} from '@/hooks/useTasks';
import { enqueueOffline, offlineQueue } from '@/lib/offline/native';
import { purgeOfflineForSignOut } from '@/lib/offline/sync';

function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}
const networkDown = async () => { throw new ApiError(0, 'network_unavailable'); };

beforeEach(async () => {
  api.calls = [];
  api.handler = null;
  await purgeOfflineForSignOut(['u1']);
});
afterEach(async () => {
  await purgeOfflineForSignOut(['u1']);
});

describe('B5 offline-created task ops coalesce regardless of connectivity', () => {
  it('edit merges into the queued create and never PATCHes the local id', async () => {
    await enqueueOffline('u1', 'tasks', 'local-edit', 'create',
      { title: 'Old', due_date: '2026-12-26' });
    api.handler = networkDown;
    const { result } = renderHook(() => useUpdateTask(), { wrapper: wrapper() });
    let outcome: { _queued?: boolean } | undefined;
    await act(async () => {
      outcome = await result.current.mutateAsync({ id: 'local-edit', title: 'New' });
    });
    expect(outcome?._queued).toBe(true);
    expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
    const queued = (await offlineQueue('u1')).list();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ op: 'create', payload: { title: 'New' } });
  });

  it('delete cancels the queued create with no server call', async () => {
    await enqueueOffline('u1', 'tasks', 'local-del', 'create',
      { title: 'Gone', due_date: '2026-12-26' });
    api.handler = async () => ({});
    const { result } = renderHook(() => useDeleteTask(), { wrapper: wrapper() });
    await act(async () => { await result.current.mutateAsync('local-del'); });
    expect(api.calls).toHaveLength(0);
    expect((await offlineQueue('u1')).status().pending).toBe(0);
  });

  it('toggle merges completion into the queued create', async () => {
    await enqueueOffline('u1', 'tasks', 'local-toggle', 'create',
      { title: 'Done soon', due_date: '2026-12-26' });
    api.handler = networkDown;
    const { result } = renderHook(() => useToggleTaskComplete(), { wrapper: wrapper() });
    await act(async () => {
      await result.current.mutateAsync({ id: 'local-toggle', is_completed: true });
    });
    expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
    const queued = (await offlineQueue('u1')).list();
    expect(queued[0]).toMatchObject({ op: 'create', payload: { is_completed: true } });
  });

  it('bulk update queues the offline-created task and patches the server task', async () => {
    await enqueueOffline('u1', 'tasks', 'local-bulk', 'create',
      { title: 'Bulk local', due_date: '2026-12-26' });
    api.handler = async (path, init) => {
      if (init?.method === 'PATCH') return { task: { id: 'srv-bulk', is_completed: true } };
      throw new ApiError(0, 'network_unavailable');
    };
    const { result } = renderHook(() => useBulkUpdateTasks(), { wrapper: wrapper() });
    let outcome: { done: number; queued: number; failed: number } | undefined;
    await act(async () => {
      outcome = await result.current.mutateAsync({
        ids: ['local-bulk', 'srv-bulk'], updates: { is_completed: true },
      });
    });
    expect(outcome).toEqual({ done: 1, queued: 1, failed: 0 });
    expect(api.calls.filter((c) => c.method === 'PATCH').map((c) => c.path))
      .toEqual(['/api/tasks/srv-bulk']);
    const queued = (await offlineQueue('u1')).list();
    expect(queued[0]).toMatchObject({ op: 'create', payload: { is_completed: true } });
  });

  it('bulk delete cancels the offline-created task and deletes the server task', async () => {
    await enqueueOffline('u1', 'tasks', 'local-bulk-del', 'create',
      { title: 'Bulk local', due_date: '2026-12-26' });
    api.handler = async () => ({ deleted: true });
    const { result } = renderHook(() => useBulkDeleteTasks(), { wrapper: wrapper() });
    let outcome: { done: number; queued: number; failed: number } | undefined;
    await act(async () => {
      outcome = await result.current.mutateAsync(['local-bulk-del', 'srv-bulk-del']);
    });
    expect(outcome).toEqual({ done: 2, queued: 0, failed: 0 });
    expect(api.calls).toEqual([{ path: '/api/tasks/srv-bulk-del', method: 'DELETE' }]);
    expect((await offlineQueue('u1')).status().pending).toBe(0);
  });

  it('toggle of a server task queues when the network drops', async () => {
    api.handler = networkDown;
    const { result } = renderHook(() => useToggleTaskComplete(), { wrapper: wrapper() });
    let outcome: { _queued?: boolean } | undefined;
    await act(async () => {
      outcome = await result.current.mutateAsync({ id: 'srv-toggle', is_completed: true });
    });
    expect(outcome?._queued).toBe(true);
    const queued = (await offlineQueue('u1')).list();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      op: 'update', entityId: 'srv-toggle', payload: { is_completed: true },
    });
  });
});

describe('B6 dead-letter UI surface', () => {
  it('banner names the task that could not sync', async () => {
    await enqueueOffline('u1', 'tasks', 'local-dead', 'create',
      { title: 'Exam notes', due_date: '2026-12-26' });
    const queue = await offlineQueue('u1');
    await queue.flush(async () => {
      throw Object.assign(new Error('payload_too_large'), { status: 413 });
    });
    render(<OfflineBanner />);
    expect(await screen.findByText(/Could not sync/)).toHaveTextContent('Exam notes');
    await act(async () => {
      screen.getByRole('button', { name: 'Dismiss' }).click();
    });
    await waitFor(() => expect(screen.queryByText(/Could not sync/)).toBeNull());
  });
});
