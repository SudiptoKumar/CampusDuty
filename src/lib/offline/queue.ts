// Portable offline mutation queue. The same entity/op/payload shape
// maps 1:1 to a future Kotlin Room table: id, idempotency_key,
// entity, entity_id, op, payload_json, attempts, next_retry_at,
// updated_at. No web-only types leak into stored records.
//
// Cross-user rule (audit B2): a queue instance is bound to one
// owner. Enqueue rejects a foreign userId, flush only ever sends
// the owner's mutations, and coalescing never merges two users'
// records. Sign-out purges the store and drops this in-memory
// state (see purgeOfflineQueue in sync.ts); a generation counter
// stops an in-flight flush from resurrecting purged items.
export type OfflineOp = 'create' | 'update' | 'delete';
export interface OfflineMutation {
  id: string;
  idempotencyKey: string;
  userId: string;
  entity: string;
  entityId: string;
  op: OfflineOp;
  payload: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  attempts: number;
  nextRetryAt: number;
  lastError: string | null;
}
/** A permanently rejected mutation, kept so the UI can name it. */
export interface DeadLetter {
  id: string;
  userId: string;
  entity: string;
  entityId: string;
  op: OfflineOp;
  title: string;
  error: string;
  status: number | null;
  at: number;
}
export interface OfflineStore {
  load(): Promise<OfflineMutation[]>;
  save(items: OfflineMutation[]): Promise<void>;
  loadDeadLetters?(): Promise<DeadLetter[]>;
  saveDeadLetters?(items: DeadLetter[]): Promise<void>;
}

/** Storage (quota / SQLite) failure. Never swallowed: enqueue
 *  rolls back and throws this so the UI cannot claim "saved". */
export class OfflineStorageError extends Error {
  constructor(message = 'Offline storage is full or unavailable. This change was not saved.') {
    super(message);
    this.name = 'OfflineStorageError';
  }
}

export const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS offline_mutations (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('create','update','delete')),
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_offline_due ON offline_mutations(next_retry_at, created_at);
CREATE TABLE IF NOT EXISTS offline_dead_letters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  title TEXT NOT NULL,
  error TEXT NOT NULL,
  status INTEGER,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS offline_records (
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (entity, entity_id)
);`;

export function backoffMs(attempts: number, jitter = 0): number {
  const base = Math.min(60 * 60 * 1000, 1000 * 2 ** Math.max(0, attempts));
  return base + Math.max(0, Math.min(1000, jitter));
}

/**
 * Last-write-wins coalescing for one entity record of one user.
 * create+update merges into the create (keeping its idempotency
 * key), create+delete cancels, update+delete becomes the delete,
 * and a delete is final: a later update for the same record is
 * ignored instead of resurrecting it as a PATCH on a gone row.
 */
export function coalesce(queue: OfflineMutation[], next: OfflineMutation): OfflineMutation[] {
  const index = queue.findIndex(
    (m) => m.userId === next.userId && m.entity === next.entity && m.entityId === next.entityId,
  );
  if (index < 0) return [...queue, next];
  const prev = queue[index];
  const rest = queue.filter((_, i) => i !== index);
  if (prev.op === 'create' && next.op === 'delete') return rest;
  if (prev.op === 'delete' && next.op !== 'create') return [...rest, prev];
  if (prev.op === 'delete' && next.op === 'create') return [...rest, next];
  if (next.op === 'delete') {
    return [...rest, { ...next, payload: {}, createdAt: prev.createdAt, nextRetryAt: 0, lastError: null }];
  }
  // create+update / create+create / update+update: merge into prev
  // so the original id and idempotency key survive. A fresh user
  // action also clears any backoff so flush-after-enqueue retries.
  return [...rest, {
    ...prev,
    payload: { ...prev.payload, ...next.payload },
    updatedAt: next.updatedAt,
    nextRetryAt: 0,
    lastError: null,
  }];
}

export class MemoryOfflineStore implements OfflineStore {
  private items: OfflineMutation[] = [];
  private dead: DeadLetter[] = [];
  async load() { return structuredClone(this.items); }
  async save(items: OfflineMutation[]) { this.items = structuredClone(items); }
  async loadDeadLetters() { return structuredClone(this.dead); }
  async saveDeadLetters(items: DeadLetter[]) { this.dead = structuredClone(items); }
}

export class LocalStorageOfflineStore implements OfflineStore {
  constructor(private key = 'campus-duty-offline-queue-v1') {}
  private deadKey() { return `${this.key}-dead`; }
  async load(): Promise<OfflineMutation[]> {
    const raw = localStorage.getItem(this.key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as OfflineMutation[];
      if (!Array.isArray(parsed)) throw new Error('not an array');
      return parsed;
    } catch {
      throw new OfflineStorageError('Saved offline changes could not be read on this device.');
    }
  }
  async save(items: OfflineMutation[]) {
    try {
      localStorage.setItem(this.key, JSON.stringify(items));
    } catch {
      // Quota: surface it. The caller rolls back in-memory state
      // instead of pretending the change is safely queued.
      throw new OfflineStorageError();
    }
  }
  async loadDeadLetters(): Promise<DeadLetter[]> {
    try {
      const raw = localStorage.getItem(this.deadKey());
      const parsed = raw ? JSON.parse(raw) as DeadLetter[] : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  async saveDeadLetters(items: DeadLetter[]) {
    try {
      localStorage.setItem(this.deadKey(), JSON.stringify(items));
    } catch {
      throw new OfflineStorageError();
    }
  }
}

export type SyncStatus = {
  pending: number;
  syncing: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
  deadLetters: DeadLetter[];
  storageError: string | null;
  nextRetryAt: number | null;
};

// Permanent rejections dead-letter so one bad record cannot poison
// the queue. 413 (payload too large) is permanent for that exact
// payload. 401/403 are NOT permanent: token refresh, role grant or
// an origin fix can make the same mutation succeed, so they retry
// with backoff like 429/5xx/network failures.
const PERMANENT_STATUSES = new Set([400, 404, 409, 413, 422]);

export type SendResult = { serverId?: string } | void;

export class OfflineQueue {
  private items: OfflineMutation[] = [];
  private deadLetters: DeadLetter[] = [];
  private listeners = new Set<(status: SyncStatus) => void>();
  private syncing = false;
  private lastSyncedAt: number | null = null;
  private lastError: string | null = null;
  private storageError: string | null = null;
  private generation = 0;
  private inFlight = new Set<string>();
  // Offline-created entity id -> server id, learned when a create
  // syncs. Lets an edit/delete queued during that create (or just
  // after it) target the real server row instead of the local id.
  private syncedIds = new Map<string, string>();

  constructor(private store: OfflineStore, private ownerId?: string) {}

  async init() {
    try {
      const loaded = await this.store.load();
      this.items = this.ownerId ? loaded.filter((m) => m.userId === this.ownerId) : loaded;
    } catch (error) {
      this.items = [];
      this.storageError = error instanceof Error ? error.message : 'Offline storage unavailable.';
      this.lastError = this.storageError;
    }
    try {
      const dead = (await this.store.loadDeadLetters?.()) ?? [];
      this.deadLetters = this.ownerId ? dead.filter((d) => d.userId === this.ownerId) : dead;
    } catch { this.deadLetters = []; }
    this.emit();
    return this.status();
  }

  status(): SyncStatus {
    const retries = this.items.map((m) => m.nextRetryAt).filter((t) => t > 0);
    return {
      pending: this.items.length,
      syncing: this.syncing,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
      deadLetters: structuredClone(this.deadLetters),
      storageError: this.storageError,
      nextRetryAt: retries.length ? Math.min(...retries) : null,
    };
  }
  subscribe(listener: (status: SyncStatus) => void) {
    this.listeners.add(listener); listener(this.status());
    return () => { this.listeners.delete(listener); };
  }
  private emit() { const status = this.status(); this.listeners.forEach((l) => l(status)); }
  list() { return structuredClone(this.items); }
  hasPending(entity: string, entityId: string) {
    return this.items.some((m) => m.entity === entity && m.entityId === entityId);
  }
  syncedIdFor(entityId: string) { return this.syncedIds.get(entityId); }

  async enqueue(input: Omit<OfflineMutation, 'id'|'idempotencyKey'|'createdAt'|'updatedAt'|'attempts'|'nextRetryAt'|'lastError'> & { idempotencyKey?: string }) {
    if (!input.userId) throw new Error('offline_user_required');
    if (this.ownerId && input.userId !== this.ownerId) {
      throw new Error('offline_cross_user_enqueue');
    }
    const now = Date.now();
    const mutation: OfflineMutation = {
      ...input, id: crypto.randomUUID(), idempotencyKey: input.idempotencyKey || crypto.randomUUID(),
      createdAt: now, updatedAt: now, attempts: 0, nextRetryAt: 0, lastError: null,
    };
    const before = this.items;
    // Fold every queued entry for this record into one, except an
    // entry currently being sent: merging into (or cancelling) an
    // in-flight create would lose the edit, or resurrect a task
    // whose create already reached the server. The new op queues
    // behind it and flush re-scans and sends it in the same run,
    // translated to the server id once the create lands.
    const same = before.filter(
      (m) => m.userId === mutation.userId && m.entity === mutation.entity && m.entityId === mutation.entityId,
    );
    const foldable = same.filter((m) => !this.inFlight.has(m.id));
    const others = before.filter((m) => !foldable.includes(m));
    let folded: OfflineMutation[] = [];
    for (const entry of [...foldable, mutation]) folded = coalesce(folded, entry);
    this.items = [...others, ...folded];
    try {
      await this.store.save(this.items);
      this.storageError = null;
    } catch (error) {
      this.items = before;
      this.storageError = error instanceof Error ? error.message : 'Offline storage unavailable.';
      this.lastError = this.storageError;
      this.emit();
      throw error instanceof OfflineStorageError ? error : new OfflineStorageError(this.storageError);
    }
    this.emit();
    return mutation;
  }

  async flush(
    send: (mutation: OfflineMutation) => Promise<SendResult>,
    now = Date.now(),
    opts?: { ownerId?: string },
  ) {
    if (this.syncing) return this.status();
    const ownerId = opts?.ownerId ?? this.ownerId;
    const generation = this.generation;
    this.syncing = true; this.emit();
    const attempted = new Map<string, number>();
    try {
      for (;;) {
        if (generation !== this.generation) break;
        const candidate = [...this.items]
          .sort((a, b) => a.createdAt - b.createdAt)
          .find((m) => m.nextRetryAt <= now
            && (!ownerId || m.userId === ownerId)
            && attempted.get(m.id) !== m.updatedAt);
        if (!candidate) break;
        attempted.set(candidate.id, candidate.updatedAt);
        // Translate an offline-created id to the server id learned
        // from its create, so queued edits/deletes hit the real row.
        const mapped = candidate.op !== 'create' ? this.syncedIds.get(candidate.entityId) : undefined;
        const item = mapped ? { ...candidate, entityId: mapped } : candidate;
        if (mapped) {
          this.items = this.items.map((m) => (m.id === candidate.id ? item : m));
        }
        this.inFlight.add(candidate.id);
        let saveFailed = false;
        try {
          const result = await send(structuredClone(item));
          if (generation !== this.generation) break;
          this.items = this.items.filter((m) => m.id !== candidate.id);
          const serverId = result && typeof result === 'object' ? result.serverId : undefined;
          if (candidate.op === 'create' && serverId && serverId !== candidate.entityId) {
            this.syncedIds.set(candidate.entityId, serverId);
            this.items = this.items.map((m) => (
              m.entity === candidate.entity && m.entityId === candidate.entityId
                ? { ...m, entityId: serverId }
                : m
            ));
          }
          this.lastSyncedAt = Date.now(); this.lastError = null;
        } catch (error) {
          if (generation !== this.generation) break;
          const status = (error as { status?: number })?.status;
          const message = error instanceof Error ? error.message : 'sync_failed';
          if (status && PERMANENT_STATUSES.has(status)) {
            this.items = this.items.filter((m) => m.id !== candidate.id);
            const title = typeof candidate.payload.title === 'string' && candidate.payload.title.trim()
              ? candidate.payload.title.trim()
              : 'Task';
            this.deadLetters = [...this.deadLetters, {
              id: candidate.id, userId: candidate.userId, entity: candidate.entity,
              entityId: candidate.entityId, op: candidate.op, title,
              error: message, status, at: Date.now(),
            }].slice(-10);
            this.lastError = message;
            try {
              await this.store.saveDeadLetters?.(this.deadLetters);
            } catch (saveError) {
              this.storageError = saveError instanceof Error ? saveError.message : 'Offline storage unavailable.';
            }
          } else {
            const attempts = candidate.attempts + 1;
            this.lastError = message;
            this.items = this.items.map((m) => m.id === candidate.id
              ? { ...m, attempts, nextRetryAt: now + backoffMs(attempts), lastError: message } : m);
            saveFailed = await this.persist(generation);
            break;
          }
        } finally {
          this.inFlight.delete(candidate.id);
        }
        if (saveFailed) break;
        if (await this.persist(generation)) break;
      }
    } finally {
      this.syncing = false;
      if (generation === this.generation) await this.persist(generation);
      this.emit();
    }
    return this.status();
  }

  /** Returns true when persisting failed (caller stops flushing). */
  private async persist(generation: number): Promise<boolean> {
    if (generation !== this.generation) return true;
    try {
      await this.store.save(this.items);
      if (this.storageError) this.storageError = null;
      this.emit();
      return false;
    } catch (error) {
      this.storageError = error instanceof Error ? error.message : 'Offline storage unavailable.';
      this.lastError = this.storageError;
      this.emit();
      return true;
    }
  }

  async clearDeadLetters() {
    this.deadLetters = [];
    try { await this.store.saveDeadLetters?.([]); } catch { /* surfaced on next save */ }
    this.emit();
  }

  /** Drop in-memory state without touching the store. */
  dropInMemory() {
    this.generation += 1;
    this.items = [];
    this.deadLetters = [];
    this.syncedIds.clear();
    this.inFlight.clear();
    this.lastError = null;
    this.storageError = null;
    this.emit();
  }

  /** Purge in-memory + persisted queue and dead letters. */
  async clear() {
    this.dropInMemory();
    await this.store.save([]);
    await this.store.saveDeadLetters?.([]);
    this.emit();
  }
}
