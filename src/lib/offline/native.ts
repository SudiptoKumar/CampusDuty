// Native bridges load only inside Capacitor. Web/PWA keeps the
// exact same UI and never downloads native plugin code paths at
// startup. Permissions are requested only from explicit user taps.
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  LocalStorageOfflineStore, OfflineQueue, SQLITE_SCHEMA,
  type DeadLetter, type OfflineMutation, type OfflineStore,
} from './queue';

export async function isNativeApp(): Promise<boolean> {
  return Capacitor.isNativePlatform();
}

export const offlineQueueKey = (userId: string) => `campus-duty-offline-queue-v1-${userId}`;

/**
 * SQLite store on native via @capacitor-community/sqlite, with a
 * localStorage fallback on web. If the native plugin is missing the
 * queue still works; it never silently drops mutations. Every row
 * is scoped to userId: load filters by it and save only ever
 * deletes/reinserts that user's rows.
 */
interface SqliteDb {
  open(): Promise<void>;
  execute(sql: string): Promise<unknown>;
  run(sql: string, values?: unknown[]): Promise<unknown>;
  query(sql: string, values?: unknown[]): Promise<{ values?: Record<string, unknown>[] }>;
}

export async function createOfflineStore(userId: string): Promise<OfflineStore> {
  const fallback = () => new LocalStorageOfflineStore(offlineQueueKey(userId));
  if (!(await isNativeApp())) return fallback();
  try {
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    const db = await sqlite.createConnection('campusduty', false, 'no-encryption', 1, false);
    await db.open();
    await db.execute(SQLITE_SCHEMA);
    const store: OfflineStore = {
      async load() {
        const result = await db.query('SELECT * FROM offline_mutations WHERE user_id = ? ORDER BY created_at ASC', [userId]);
        return (result.values ?? []).map((row) => ({
          id: String(row.id), idempotencyKey: String(row.idempotency_key), userId: String(row.user_id),
          entity: String(row.entity), entityId: String(row.entity_id),
          op: row.op as OfflineMutation['op'],
          payload: JSON.parse(String(row.payload_json || '{}')) as Record<string, unknown>,
          createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
          attempts: Number(row.attempts), nextRetryAt: Number(row.next_retry_at),
          lastError: row.last_error ? String(row.last_error) : null,
        }));
      },
      async save(items) {
        await db.execute('BEGIN TRANSACTION');
        try {
          await db.run('DELETE FROM offline_mutations WHERE user_id = ?', [userId]);
          for (const item of items.filter((m) => m.userId === userId)) {
            await db.run(
              'INSERT INTO offline_mutations (id,idempotency_key,user_id,entity,entity_id,op,payload_json,created_at,updated_at,attempts,next_retry_at,last_error) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
              [item.id, item.idempotencyKey, item.userId, item.entity, item.entityId, item.op, JSON.stringify(item.payload),
               item.createdAt, item.updatedAt, item.attempts, item.nextRetryAt, item.lastError],
            );
          }
          await db.execute('COMMIT');
        } catch (error) {
          await db.execute('ROLLBACK').catch(() => undefined);
          throw error;
        }
      },
      async loadDeadLetters() {
        const result = await db.query(
          'SELECT * FROM offline_dead_letters WHERE user_id = ? ORDER BY at ASC', [userId],
        );
        return (result.values ?? []).map((row): DeadLetter => ({
          id: String(row.id), userId: String(row.user_id), entity: String(row.entity),
          entityId: String(row.entity_id), op: row.op as DeadLetter['op'],
          title: String(row.title), error: String(row.error),
          status: row.status == null ? null : Number(row.status), at: Number(row.at),
        }));
      },
      async saveDeadLetters(items) {
        await db.execute('BEGIN TRANSACTION');
        try {
          await db.run('DELETE FROM offline_dead_letters WHERE user_id = ?', [userId]);
          for (const item of items.filter((d) => d.userId === userId)) {
            await db.run(
              'INSERT INTO offline_dead_letters (id,user_id,entity,entity_id,op,title,error,status,at) VALUES (?,?,?,?,?,?,?,?,?)',
              [item.id, item.userId, item.entity, item.entityId, item.op, item.title, item.error, item.status, item.at],
            );
          }
          await db.execute('COMMIT');
        } catch (error) {
          await db.execute('ROLLBACK').catch(() => undefined);
          throw error;
        }
      },
    };
    return store;
  } catch {
    return fallback();
  }
}

const queues = new Map<string, Promise<OfflineQueue>>();
export function offlineQueue(userId: string): Promise<OfflineQueue> {
  let promise = queues.get(userId);
  if (!promise) {
    promise = createOfflineStore(userId).then(async (store) => {
      const queue = new OfflineQueue(store, userId);
      await queue.init();
      return queue;
    });
    queues.set(userId, promise);
  }
  return promise;
}

/**
 * Sign-out / account-switch purge for one user (audit B2): drop the
 * in-memory queue first so nothing can flush it as the next user,
 * then explicitly delete the persisted rows (native SQLite
 * user_id rows and/or the web localStorage queue + dead-letter
 * keys), even when the queue was never loaded this session.
 */
export async function dropOfflineQueue(userId: string): Promise<void> {
  if (!userId) return;
  const existing = queues.get(userId);
  queues.delete(userId);
  let failure: unknown = null;
  try {
    if (existing) {
      const queue = await existing.catch(() => null);
      if (queue) await queue.clear();
    } else {
      const store = await createOfflineStore(userId);
      await store.save([]);
      await store.saveDeadLetters?.([]);
    }
  } catch (error) {
    failure = error;
  }
  // Explicit web keys too: a native build may hold a fallback
  // localStorage queue from an earlier plugin failure.
  try {
    localStorage.removeItem(offlineQueueKey(userId));
    localStorage.removeItem(`${offlineQueueKey(userId)}-dead`);
  } catch { /* storage unavailable */ }
  if (failure) throw failure;
}

/**
 * Move queued mutations when the session id changes for the same
 * person (Firebase uid first, Neon user id after bootstrap), so
 * changes queued in that window are not stranded under the old id.
 * Idempotency keys and entity ids are preserved.
 */
export async function migrateOfflineQueue(fromUserId: string, toUserId: string): Promise<void> {
  if (!fromUserId || !toUserId || fromUserId === toUserId) return;
  const from = await offlineQueue(fromUserId);
  const items = from.list();
  if (items.length) {
    const to = await offlineQueue(toUserId);
    for (const item of items) {
      await to.enqueue({
        userId: toUserId, entity: item.entity, entityId: item.entityId,
        op: item.op, payload: item.payload, idempotencyKey: item.idempotencyKey,
      });
    }
  }
  await dropOfflineQueue(fromUserId);
}

export async function enqueueOffline(
  userId: string, entity: string, entityId: string, op: OfflineMutation['op'],
  payload: Record<string, unknown>, idempotencyKey?: string,
) {
  const queue = await offlineQueue(userId);
  return queue.enqueue({ userId, entity, entityId, op, payload, idempotencyKey });
}

/** Camera permission is requested only when the user taps Camera. */
export async function takePhotoOnTap(): Promise<string | null> {
  if (!(await isNativeApp())) return null;
  const photo = await Camera.getPhoto({
    quality: 85, allowEditing: false,
    resultType: CameraResultType.Uri, source: CameraSource.Camera,
  });
  return photo.webPath ?? null;
}

/**
 * Notification permission is requested only from an explicit tap
 * (choosing a remind offset). Returns whether alerts are allowed.
 * On web this only records the browser permission; the web build
 * cannot schedule background alerts, and callers say so honestly.
 */
export async function requestNotificationPermissionOnTap(): Promise<boolean> {
  if (!(await isNativeApp())) {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    return (await Notification.requestPermission()) === 'granted';
  }
  return (await LocalNotifications.requestPermissions()).display === 'granted';
}

/**
 * Session storage abstraction. Native builds must back this with
 * Android Keystore (secure storage plugin) before release; the web
 * build keeps Firebase persistence and stores nothing extra here.
 */
export interface SecureSessionStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}
export const webSessionStore: SecureSessionStore = {
  async get() { return null; },
  async set() { /* Firebase owns web session persistence. */ },
  async remove() { /* Firebase sign-out clears its own session. */ },
};

/** Stable notification id per task id: rescheduling or cancelling
 *  the same task always targets the same native notification. */
export function reminderNotificationId(taskId: string): number {
  let hash = 0;
  for (const ch of taskId) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
  return (Math.abs(hash) % 2_000_000_000) + 1;
}

/** Cancel a task reminder (delete / complete / remind off). */
export async function cancelTaskReminder(taskId: string): Promise<boolean> {
  if (!taskId || !(await isNativeApp())) return false;
  await LocalNotifications.cancel({
    notifications: [{ id: reminderNotificationId(taskId) }],
  });
  return true;
}

/**
 * Schedule a task reminder under its stable per-task id, replacing
 * any earlier one. remindMinutes null (remind off) or a past time
 * cancels instead. Permission is checked, never forced here: it is
 * requested when the user taps a remind offset. Web returns false:
 * no background alert is scheduled there, and the UI says so.
 */
export async function scheduleTaskReminder(input: {
  id: string; title: string; dueDate: string; dueTime?: string | null; remindMinutes: number | null;
}): Promise<boolean> {
  if (input.remindMinutes === null) {
    await cancelTaskReminder(input.id).catch(() => false);
    return false;
  }
  const at = new Date(`${input.dueDate}T${input.dueTime || '09:00'}:00`);
  at.setMinutes(at.getMinutes() - input.remindMinutes);
  if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
    await cancelTaskReminder(input.id).catch(() => false);
    return false;
  }
  if (await isNativeApp()) {
    const permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') return false;
    const id = reminderNotificationId(input.id);
    await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => undefined);
    await LocalNotifications.schedule({ notifications: [{
      id, title: 'Campus Duty', body: input.title, schedule: { at },
    }] });
    return true;
  }
  return false;
}
