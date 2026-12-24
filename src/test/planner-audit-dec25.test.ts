// Planner audit blockers (Dec 25): B2 cross-user queue, B1
// attachment budget, B6 idempotency/dead-letter, B5 offline
// coalescing races, M3 reminders, M5 agenda deep link.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LocalStorageOfflineStore, MemoryOfflineStore, OfflineQueue,
  OfflineStorageError, coalesce, type OfflineMutation,
} from '@/lib/offline/queue';
import {
  cancelTaskReminder, dropOfflineQueue, enqueueOffline, migrateOfflineQueue,
  offlineQueue, offlineQueueKey, reminderNotificationId,
  requestNotificationPermissionOnTap, scheduleTaskReminder,
} from '@/lib/offline/native';
import {
  activeOfflineUser, flushOfflineQueue, purgeOfflineForSignOut, startOfflineSync, stopOfflineSync,
} from '@/lib/offline/sync';
import {
  agendaFilterForDate, attachmentsWithinBudget, dataUrlDecodedBytes, encodedDataUrlChars,
} from '@/features/planner/planner-logic';
import { attachmentIssues, decodedBase64Bytes, taskCreateSchema } from '../../api/_lib/validate';
import { cleanRow } from '../../api/_lib/resources';

const mutation = (
  op: OfflineMutation['op'], payload: Record<string, unknown> = {},
  userId = 'u1', entityId = 't1',
): OfflineMutation => ({
  id: `${userId}-${entityId}-${op}`, idempotencyKey: `${userId}-${entityId}-${op}`,
  userId, entity: 'tasks', entityId, op, payload,
  createdAt: 1, updatedAt: 1, attempts: 0, nextRetryAt: 0, lastError: null,
});
const httpError = (status: number) => Object.assign(new Error(`http_${status}`), { status });

afterEach(async () => {
  stopOfflineSync();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('B2 queue cross-user isolation', () => {
  it('coalesce never merges two users records', () => {
    const merged = coalesce(
      [mutation('create', { title: 'A' }, 'user-a')],
      mutation('update', { title: 'B' }, 'user-b'),
    );
    expect(merged).toHaveLength(2);
  });

  it('owner-bound queue rejects foreign enqueue and flush skips foreign items', async () => {
    const bound = new OfflineQueue(new MemoryOfflineStore(), 'user-b');
    await bound.init();
    await expect(bound.enqueue({
      userId: 'user-a', entity: 'tasks', entityId: 't1', op: 'create', payload: {},
    })).rejects.toThrow('offline_cross_user_enqueue');

    const mixed = new OfflineQueue(new MemoryOfflineStore());
    await mixed.init();
    await mixed.enqueue({ userId: 'user-a', entity: 'tasks', entityId: 'a1', op: 'create', payload: { title: 'A' } });
    await mixed.enqueue({ userId: 'user-b', entity: 'tasks', entityId: 'b1', op: 'create', payload: { title: 'B' } });
    const sent: string[] = [];
    await mixed.flush(async (m) => { sent.push(m.userId); }, Date.now(), { ownerId: 'user-b' });
    expect(sent).toEqual(['user-b']);
    expect(mixed.list().map((m) => m.userId)).toEqual(['user-a']);
  });

  it('sync listener cleanup stops flushes and purge deletes the web queue', async () => {
    const userId = 'sync-cleanup-user';
    await purgeOfflineForSignOut([userId]);
    await enqueueOffline(userId, 'tasks', 'local-1', 'create', { title: 'One', due_date: '2026-12-26' });
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ task: { id: 'srv-1' } }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const cleanup = startOfflineSync(userId);
    await vi.waitFor(async () => {
      expect((await offlineQueue(userId)).status().pending).toBe(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await enqueueOffline(userId, 'tasks', 'local-2', 'create', { title: 'Two', due_date: '2026-12-26' });
    cleanup();
    expect(activeOfflineUser()).toBeNull();
    window.dispatchEvent(new Event('online'));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await purgeOfflineForSignOut([userId]);
    expect(localStorage.getItem(offlineQueueKey(userId))).toBeNull();
    expect((await offlineQueue(userId)).status().pending).toBe(0);
    await dropOfflineQueue(userId);
  });

  it('flush for user A is refused while user B owns the sync session', async () => {
    await purgeOfflineForSignOut(['refuse-a', 'refuse-b']);
    await enqueueOffline('refuse-a', 'tasks', 'a1', 'create', { title: 'A', due_date: '2026-12-26' });
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const cleanup = startOfflineSync('refuse-b');
    const status = await flushOfflineQueue('refuse-a');
    expect(status.pending).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    cleanup();
    await purgeOfflineForSignOut(['refuse-a', 'refuse-b']);
  });

  it('purge removes a never-loaded web queue and dead letters explicitly', async () => {
    localStorage.setItem(offlineQueueKey('ghost'), JSON.stringify([mutation('create', {}, 'ghost')]));
    localStorage.setItem(`${offlineQueueKey('ghost')}-dead`, '[]');
    await dropOfflineQueue('ghost');
    expect(localStorage.getItem(offlineQueueKey('ghost'))).toBeNull();
    expect(localStorage.getItem(`${offlineQueueKey('ghost')}-dead`)).toBeNull();
  });

  it('queue migrates across the uid to DB id swap with keys preserved', async () => {
    await purgeOfflineForSignOut(['uid-1', 'db-1']);
    await enqueueOffline('uid-1', 'tasks', 'local-9', 'create',
      { title: 'Moved', due_date: '2026-12-26' }, 'key-9');
    await migrateOfflineQueue('uid-1', 'db-1');
    const moved = (await offlineQueue('db-1')).list();
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ userId: 'db-1', entityId: 'local-9', idempotencyKey: 'key-9' });
    expect(localStorage.getItem(offlineQueueKey('uid-1'))).toBeNull();
    await purgeOfflineForSignOut(['uid-1', 'db-1']);
  });
});

describe('B1 attachment budget', () => {
  const pdf = (size: number, url = 'https://example.com/a.pdf') => ({
    name: 'a.pdf', url, type: 'application/pdf', size,
  });
  const base = { title: 'Exam', dueDate: '2026-12-26' };

  it('decoded base64 size and mime must match the declaration', () => {
    const good = pdf(5, 'data:application/pdf;base64,aGVsbG8=');
    expect(decodedBase64Bytes('aGVsbG8=')).toBe(5);
    expect(decodedBase64Bytes('not base64!')).toBeNull();
    expect(attachmentIssues([good])).toEqual([]);
    expect(taskCreateSchema.safeParse({ ...base, attachments: [good] }).success).toBe(true);
    expect(attachmentIssues([{ ...good, size: 6 }])).toEqual(['attachments']);
    expect(attachmentIssues([{ ...good, type: 'image/png' }])).toEqual(['attachments']);
    expect(taskCreateSchema.safeParse({
      ...base, attachments: [{ ...good, size: 512 * 1024 }],
    }).success).toBe(false);
  });

  it('total raw cap is 350 KB and encoded data URLs must fit the body', () => {
    expect(attachmentIssues([pdf(200 * 1024), pdf(200 * 1024)])).toEqual(['attachments']);
    expect(attachmentIssues([pdf(350 * 1024)])).toEqual([]);
    const raw = Buffer.alloc(340_000, 1);
    const dataUrl = `data:application/pdf;base64,${raw.toString('base64')}`;
    expect(dataUrl.length).toBeGreaterThan(450_000);
    expect(attachmentIssues([pdf(340_000, dataUrl)])).toEqual(['attachments']);
    // Client mirror of the same budget.
    expect(encodedDataUrlChars(350 * 1024)).toBeGreaterThan(450_000);
    expect(attachmentsWithinBudget([pdf(300 * 1024)], pdf(60 * 1024))).toBe(false);
    expect(attachmentsWithinBudget([], pdf(5, 'data:application/pdf;base64,aGVsbG8='))).toBe(true);
    expect(dataUrlDecodedBytes('data:application/pdf;base64,aGVsbG8='))
      .toEqual({ mime: 'application/pdf', bytes: 5 });
  });

  it('generic resource route applies the same task validation', () => {
    const uid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(cleanRow('tasks', { category: 'x'.repeat(81) }, uid)).toEqual({ error: ['category'] });
    expect(cleanRow('tasks', { color: 'red' }, uid)).toEqual({ error: ['color'] });
    expect(cleanRow('tasks', {
      attachments: [{ name: 'a.pdf', url: 'data:application/pdf;base64,aGVsbG8=', type: 'application/pdf', size: 99 }],
    }, uid)).toEqual({ error: ['attachments'] });
    const ok = cleanRow('tasks', {
      category: '  Written  ', color: '#15803d', attachments: [pdf(5)],
      user_id: 'spoofed',
    }, uid) as Record<string, unknown>;
    expect(ok.category).toBe('Written');
    expect(ok.user_id).toBe(uid);
  });

  it('413 dead-letters with the task title; quota failure is surfaced', async () => {
    const queue = new OfflineQueue(new MemoryOfflineStore(), 'u1');
    await queue.init();
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'big', op: 'create', payload: { title: 'Big exam file' } });
    const status = await queue.flush(async () => { throw httpError(413); });
    expect(status.pending).toBe(0);
    expect(status.deadLetters).toHaveLength(1);
    expect(status.deadLetters[0]).toMatchObject({ title: 'Big exam file', status: 413 });

    const failingStore = {
      load: async () => [],
      save: async () => { throw new OfflineStorageError(); },
    };
    const quotaQueue = new OfflineQueue(failingStore, 'u1');
    await quotaQueue.init();
    await expect(quotaQueue.enqueue({
      userId: 'u1', entity: 'tasks', entityId: 'q1', op: 'create', payload: { title: 'Q' },
    })).rejects.toBeInstanceOf(OfflineStorageError);
    expect(quotaQueue.list()).toHaveLength(0);
    expect(quotaQueue.status().storageError).toContain('not saved');

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    await expect(new LocalStorageOfflineStore('quota-key').save([]))
      .rejects.toBeInstanceOf(OfflineStorageError);
  });
});

describe('B6 idempotency and dead-letter rules', () => {
  it('403 retries with backoff instead of dead-lettering', async () => {
    const queue = new OfflineQueue(new MemoryOfflineStore(), 'u1');
    await queue.init();
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 't403', op: 'update', payload: { title: 'Wait' } });
    const status = await queue.flush(async () => { throw httpError(403); }, 10_000);
    expect(status.pending).toBe(1);
    expect(status.deadLetters).toHaveLength(0);
    expect(queue.list()[0].attempts).toBe(1);
    expect(queue.list()[0].nextRetryAt).toBeGreaterThan(10_000);
  });

  it('dead letters persist across queue instances', async () => {
    const key = 'dead-letter-persist-test';
    localStorage.removeItem(key);
    localStorage.removeItem(`${key}-dead`);
    const first = new OfflineQueue(new LocalStorageOfflineStore(key), 'u1');
    await first.init();
    await first.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'd1', op: 'create', payload: { title: 'Exam notes' } });
    await first.flush(async () => { throw httpError(400); });
    const second = new OfflineQueue(new LocalStorageOfflineStore(key), 'u1');
    await second.init();
    expect(second.status().deadLetters[0]?.title).toBe('Exam notes');
  });

  it('subject check runs before the idempotency claim and long keys are rejected', () => {
    const source = readFileSync('api/tasks/index.ts', 'utf8');
    const subjectAt = source.indexOf('bad_subject');
    const claimAt = source.indexOf('INSERT INTO public.idempotency_keys');
    expect(subjectAt).toBeGreaterThan(-1);
    expect(claimAt).toBeGreaterThan(subjectAt);
    expect(source).not.toContain('.slice(0, 128)');
    expect(source).toContain('rawKeyValue.length > 128');
  });
});

describe('B5 offline coalescing and in-flight races', () => {
  it('delete is final and create+delete cancels', () => {
    expect(coalesce([mutation('delete')], mutation('update', { title: 'x' }))[0].op).toBe('delete');
    expect(coalesce([mutation('create')], mutation('delete'))).toHaveLength(0);
    const merged = coalesce(
      [mutation('create', { title: 'A' })],
      mutation('update', { is_completed: true }),
    );
    expect(merged[0]).toMatchObject({ op: 'create', payload: { title: 'A', is_completed: true } });
  });

  it('edit queued during an in-flight create sends after it, translated to the server id', async () => {
    const queue = new OfflineQueue(new MemoryOfflineStore(), 'u1');
    await queue.init();
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'local-1', op: 'create', payload: { title: 'A' } });
    const sent: { op: string; entityId: string }[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const flushing = queue.flush(async (m) => {
      sent.push({ op: m.op, entityId: m.entityId });
      if (m.op === 'create') { await gate; return { serverId: 'srv-9' }; }
      return undefined;
    });
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'local-1', op: 'update', payload: { title: 'B' } });
    release();
    const status = await flushing;
    expect(sent).toEqual([
      { op: 'create', entityId: 'local-1' },
      { op: 'update', entityId: 'srv-9' },
    ]);
    expect(status.pending).toBe(0);
  });

  it('delete queued during an in-flight create deletes the server row', async () => {
    const queue = new OfflineQueue(new MemoryOfflineStore(), 'u1');
    await queue.init();
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'local-2', op: 'create', payload: { title: 'A' } });
    const sent: { op: string; entityId: string }[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const flushing = queue.flush(async (m) => {
      sent.push({ op: m.op, entityId: m.entityId });
      if (m.op === 'create') { await gate; return { serverId: 'srv-10' }; }
      return undefined;
    });
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'local-2', op: 'delete', payload: {} });
    release();
    await flushing;
    expect(sent).toEqual([
      { op: 'create', entityId: 'local-2' },
      { op: 'delete', entityId: 'srv-10' },
    ]);
    expect(queue.status().pending).toBe(0);
  });

  it('clear during flush does not resurrect purged items', async () => {
    const store = new MemoryOfflineStore();
    const queue = new OfflineQueue(store, 'u1');
    await queue.init();
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'local-3', op: 'create', payload: { title: 'A' } });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const flushing = queue.flush(async () => { await gate; return { serverId: 'srv-11' }; });
    await queue.clear();
    release();
    await flushing;
    expect(queue.list()).toHaveLength(0);
    expect(await store.load()).toHaveLength(0);
  });
});

describe('M3 reminders and M5 agenda deep link', () => {
  it('reminder id is stable per task and distinct across tasks', () => {
    expect(reminderNotificationId('task-1')).toBe(reminderNotificationId('task-1'));
    expect(reminderNotificationId('task-1')).not.toBe(reminderNotificationId('task-2'));
    expect(reminderNotificationId('task-1')).toBeGreaterThan(0);
  });

  it('web scheduling is honest: nothing scheduled, permission from tap', async () => {
    await expect(scheduleTaskReminder({
      id: 'task-1', title: 'Exam', dueDate: '2999-01-01', dueTime: '09:00', remindMinutes: 15,
    })).resolves.toBe(false);
    await expect(cancelTaskReminder('task-1')).resolves.toBe(false);
    vi.stubGlobal('Notification', {
      requestPermission: vi.fn(async () => 'granted'),
    });
    await expect(requestNotificationPermissionOnTap()).resolves.toBe(true);
    vi.stubGlobal('Notification', {
      requestPermission: vi.fn(async () => 'denied'),
    });
    await expect(requestNotificationPermissionOnTap()).resolves.toBe(false);
  });

  it('agenda deep link date maps to its filter', () => {
    const now = new Date(2026, 11, 25, 12);
    expect(agendaFilterForDate('2026-12-24', now)).toBe('yesterday');
    expect(agendaFilterForDate('2026-12-25', now)).toBe('today');
    expect(agendaFilterForDate('2026-12-26', now)).toBe('tomorrow');
    expect(agendaFilterForDate('2026-12-30', now)).toBe('next7');
    expect(agendaFilterForDate('2026-12-01', now)).toBe('thisMonth');
    expect(agendaFilterForDate('2027-01-15', now)).toBe('nextMonth');
    expect(agendaFilterForDate('2027-06-15', now)).toBe('all');
    expect(agendaFilterForDate('junk', now)).toBe('all');
  });
});
