import { apiFetch, taskBody } from '@/lib/api';
import {
  cancelTaskReminder, dropOfflineQueue, enqueueOffline, offlineQueue, scheduleTaskReminder,
} from './native';
import type { OfflineMutation, SendResult, SyncStatus } from './queue';

/**
 * Send one queued mutation as the current user. The owner assert
 * is the last wall against audit B2: a mutation queued by user A
 * must never be sent with user B's session after a switch.
 */
async function sendMutation(mutation: OfflineMutation, currentUserId: string): Promise<SendResult> {
  if (mutation.userId !== currentUserId) {
    throw new Error('offline_cross_user_send_blocked');
  }
  if (mutation.entity !== 'tasks') throw new Error(`unsupported_entity_${mutation.entity}`);
  const headers = { 'Idempotency-Key': mutation.idempotencyKey };
  if (mutation.op === 'create') {
    const data = await apiFetch<{ task: { id: string } }>('/api/tasks', {
      body: taskBody(mutation.payload, 'create'), headers,
    });
    const serverId = data.task?.id;
    // A task completed while still offline-created coalesces into
    // the create payload; the strict create schema has no
    // isCompleted, so apply completion right after create. A retry
    // replays the same idempotency key and patches again safely.
    if (serverId && mutation.payload.is_completed === true) {
      await apiFetch(`/api/tasks/${serverId}`, {
        method: 'PATCH', body: { isCompleted: true }, headers,
      });
    }
    // Move the reminder from the offline id to the stable server
    // id so later edit/delete/complete cancels the right alert.
    if (serverId && serverId !== mutation.entityId) {
      await cancelTaskReminder(mutation.entityId).catch(() => false);
      const remind = mutation.payload.remind_minutes;
      if (typeof remind === 'number' && mutation.payload.is_completed !== true
        && typeof mutation.payload.title === 'string'
        && typeof mutation.payload.due_date === 'string') {
        await scheduleTaskReminder({
          id: serverId,
          title: mutation.payload.title,
          dueDate: mutation.payload.due_date,
          dueTime: typeof mutation.payload.due_time === 'string' ? mutation.payload.due_time : null,
          remindMinutes: remind,
        }).catch(() => false);
      }
    }
    return serverId ? { serverId } : undefined;
  }
  if (mutation.op === 'update') {
    await apiFetch(`/api/tasks/${mutation.entityId}`, {
      method: 'PATCH', body: taskBody(mutation.payload), headers,
    });
    if (mutation.payload.is_completed === true || mutation.payload.remind_minutes === null) {
      await cancelTaskReminder(mutation.entityId).catch(() => false);
    }
    return undefined;
  }
  await apiFetch(`/api/tasks/${mutation.entityId}`, { method: 'DELETE', headers });
  await cancelTaskReminder(mutation.entityId).catch(() => false);
  return undefined;
}

interface ActiveSync {
  userId: string;
  onSynced?: (status: SyncStatus) => void;
  listener: () => void;
  timer: ReturnType<typeof setTimeout> | null;
}
let active: ActiveSync | null = null;

export function activeOfflineUser(): string | null {
  return active?.userId ?? null;
}

/** Remove the online listener and backoff timer for a user. */
export function stopOfflineSync(userId?: string) {
  if (!active) return;
  if (userId && active.userId !== userId) return;
  if (typeof window !== 'undefined') window.removeEventListener('online', active.listener);
  if (active.timer) clearTimeout(active.timer);
  active = null;
}

function scheduleBackoffTimer(userId: string, status: SyncStatus) {
  if (!active || active.userId !== userId) return;
  if (active.timer) { clearTimeout(active.timer); active.timer = null; }
  if (status.pending === 0) return;
  // A fresh enqueue is due immediately: retry shortly after the
  // enqueue instead of waiting for the next online event.
  const delay = status.nextRetryAt === null
    ? 1000
    : Math.min(Math.max(status.nextRetryAt - Date.now(), 250), 60 * 60 * 1000 + 1000);
  active.timer = setTimeout(() => {
    if (!active || active.userId !== userId) return;
    active.timer = null;
    // Offline: the online listener flushes on reconnect instead of
    // burning attempts against a dead network.
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    void flushOfflineQueue(userId);
  }, delay);
}

export async function flushOfflineQueue(
  userId: string,
  onSynced?: (status: SyncStatus) => void,
): Promise<SyncStatus> {
  const queue = await offlineQueue(userId);
  // Another user owns the active sync session: never send this
  // user's queue under their session.
  if (active && active.userId !== userId) return queue.status();
  const before = queue.status().pending;
  const status = await queue.flush(
    (mutation) => sendMutation(mutation, userId),
    Date.now(),
    { ownerId: userId },
  );
  scheduleBackoffTimer(userId, status);
  if (status.pending < before) (onSynced ?? active?.onSynced)?.(status);
  return status;
}

/**
 * Start sync for the signed-in user and return its cleanup. Only
 * one user syncs at a time: starting for user B removes user A's
 * listener and timer first, so A's queue cannot flush as B.
 */
export function startOfflineSync(
  userId: string,
  onSynced?: (status: SyncStatus) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (active && active.userId === userId) {
    active.onSynced = onSynced;
  } else {
    stopOfflineSync();
    const listener = () => { void flushOfflineQueue(userId); };
    active = { userId, onSynced, listener, timer: null };
    window.addEventListener('online', listener);
  }
  if (navigator.onLine) void flushOfflineQueue(userId);
  return () => stopOfflineSync(userId);
}

/**
 * Sign-out / switch purge: stop the listener first, then delete
 * the persisted queue (SQLite + web) and drop in-memory state for
 * every id the session used.
 */
export async function purgeOfflineForSignOut(userIds: string[]): Promise<void> {
  const ids = [...new Set(userIds.filter(Boolean))];
  for (const id of ids) stopOfflineSync(id);
  let failure: unknown = null;
  for (const id of ids) {
    try {
      await dropOfflineQueue(id);
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

export async function hasPendingOffline(
  userId: string, entity?: string, entityId?: string,
): Promise<boolean> {
  const queue = await offlineQueue(userId);
  if (entity && entityId) return queue.hasPending(entity, entityId);
  return queue.status().pending > 0;
}

/**
 * Enqueue, then flush straight away when asked and online (the
 * coalesce-while-online path, where no API attempt was made yet).
 * Otherwise the backoff timer / online listener owns the retry.
 * `stillPending` is the queued outcome callers base invalidation
 * on, never navigator.onLine alone.
 */
export async function enqueueAndFlush(
  userId: string,
  entity: string,
  entityId: string,
  op: OfflineMutation['op'],
  payload: Record<string, unknown>,
  opts?: { idempotencyKey?: string; flushNow?: boolean },
): Promise<{ stillPending: boolean; status: SyncStatus }> {
  await enqueueOffline(userId, entity, entityId, op, payload, opts?.idempotencyKey);
  const queue = await offlineQueue(userId);
  let status = queue.status();
  if (opts?.flushNow && typeof navigator !== 'undefined' && navigator.onLine) {
    status = await flushOfflineQueue(userId);
  } else {
    scheduleBackoffTimer(userId, status);
  }
  const syncedId = queue.syncedIdFor(entityId);
  const stillPending = queue.hasPending(entity, entityId)
    || (syncedId ? queue.hasPending(entity, syncedId) : false);
  return { stillPending, status };
}
