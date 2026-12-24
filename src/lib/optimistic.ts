import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Shared optimistic-list plumbing for every list hook (subjects,
 * teachers, tasks, notes, grades, marketplace, calendar events,
 * shared links, classroom posts/comments/reactions/bookmarks).
 *
 * Root cause this fixes: mutations used to only invalidate on
 * success, so the visible list stayed stale until the refetch
 * landed (and looked unchanged if that refetch was slow, raced a
 * second tap, or the sheet closed first). Rapid toggles also ran
 * their read-then-write server calls in parallel, so two taps
 * could both read the same "existing" row and both insert/delete.
 *
 * Contract for callers:
 * - onMutate: `const ctx = await beginOptimistic(qc, [key], seqKey)`
 *   then `applyOptimistic(qc, key, updater)`; return ctx.
 * - onError: `rollbackOptimistic(qc, ctx)` (skipped when a newer
 *   mutation for the same item already applied its own optimistic
 *   state, so an old failure cannot clobber the newer tap).
 * - onSettled: return `invalidateLists(qc, [key])` so the mutation
 *   stays pending until the refetch settles instead of reporting
 *   success against stale data. Toggle mutations pass their ctx
 *   and only the latest tap invalidates (see settleToggle).
 * - Toggle server work goes through `enqueueSerial` so taps hit
 *   the server in tap order, each reading the previous tap's
 *   result, while the optimistic UI still updates instantly.
 */

export interface OptimisticContext {
  snapshot: [QueryKey, unknown][];
  seqKey?: string;
  seq?: number;
}

type Row = { id: string };

const latestSeq = new Map<string, number>();

export function nextSeq(seqKey: string): number {
  const seq = (latestSeq.get(seqKey) ?? 0) + 1;
  latestSeq.set(seqKey, seq);
  return seq;
}

export function isLatestSeq(seqKey: string | undefined, seq: number | undefined): boolean {
  if (!seqKey || seq === undefined) return true;
  return latestSeq.get(seqKey) === seq;
}

export async function beginOptimistic(
  queryClient: QueryClient,
  keys: QueryKey[],
  seqKey?: string,
): Promise<OptimisticContext> {
  const seq = seqKey ? nextSeq(seqKey) : undefined;
  // Stop in-flight refetches first: a refetch that started before
  // the tap would otherwise land after the optimistic update and
  // flicker the list back to the pre-tap state.
  await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
  const snapshot: [QueryKey, unknown][] = [];
  for (const queryKey of keys) {
    snapshot.push(...queryClient.getQueriesData({ queryKey }));
  }
  return { snapshot, seqKey, seq };
}

/** Apply an updater to every cached list under a key prefix. */
export function applyOptimistic<T extends Row>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  updater: (list: T[]) => T[],
): void {
  queryClient.setQueriesData<T[]>({ queryKey }, (old) =>
    Array.isArray(old) ? updater(old) : old,
  );
}

/**
 * Like applyOptimistic, but the updater sees each query key.
 * Filtered lists (marketplace by category, calendar by month)
 * must only receive a row when it belongs in that filter,
 * otherwise a create flashes into the wrong list until refetch.
 */
export function applyOptimisticToQueries<T extends Row>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  updater: (key: QueryKey, list: T[]) => T[],
): void {
  for (const [key, data] of queryClient.getQueriesData<T[]>({ queryKey })) {
    if (Array.isArray(data)) {
      queryClient.setQueryData<T[]>(key, updater(key, data));
    }
  }
}

export function rollbackOptimistic(
  queryClient: QueryClient,
  context: OptimisticContext | undefined,
): void {
  if (!context) return;
  // A newer tap on the same item owns the cache now; restoring
  // this older snapshot would undo it. The newer mutation's
  // settle invalidation reconciles with the server instead.
  if (!isLatestSeq(context.seqKey, context.seq)) return;
  for (const [queryKey, data] of context.snapshot) {
    queryClient.setQueryData(queryKey, data);
  }
}

export function invalidateLists(
  queryClient: QueryClient,
  keys: QueryKey[],
): Promise<void[]> {
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/**
 * Settle handler for serialized toggles: only the last tap
 * invalidates. An earlier tap settling must not refetch while a
 * later tap is still queued, or that refetch returns the
 * intermediate state and flickers over the later optimistic one.
 */
export function settleToggle(
  queryClient: QueryClient,
  keys: QueryKey[],
  context: OptimisticContext | undefined,
): Promise<void[]> | undefined {
  if (!isLatestSeq(context?.seqKey, context?.seq)) return undefined;
  return invalidateLists(queryClient, keys);
}

export function patchById<T extends Row>(list: T[], id: string, patch: Partial<T>): T[] {
  return list.map((row) => (row.id === id ? { ...row, ...patch } : row));
}

export function removeById<T extends Row>(list: T[], id: string): T[] {
  return list.filter((row) => row.id !== id);
}

/** Replace the row with the same id, or prepend it when new. */
export function upsertById<T extends Row>(list: T[], row: T): T[] {
  return list.some((existing) => existing.id === row.id)
    ? list.map((existing) => (existing.id === row.id ? { ...existing, ...row } : existing))
    : [row, ...list];
}

/** Swap an optimistic temp row for the server row, keeping fields
 *  only the temp row had (for example a comment author). */
export function replaceTempById<T extends Row>(list: T[], tempId: string, row: T): T[] {
  if (!list.some((existing) => existing.id === tempId)) return upsertById(list, row);
  return list.map((existing) =>
    existing.id === tempId ? { ...existing, ...row } : existing,
  );
}

let tempCounter = 0;
export function tempId(prefix: string): string {
  tempCounter += 1;
  return `temp-${prefix}-${Date.now()}-${tempCounter}`;
}

const chains = new Map<string, Promise<unknown>>();
const pendingCounts = new Map<string, number>();

export function serialPending(key: string): number {
  return pendingCounts.get(key) ?? 0;
}

/**
 * Run server work for one item strictly in call order. The
 * optimistic update happens before this is awaited, so rapid
 * taps feel instant while each read-then-write sees the
 * previous tap's committed result.
 */
export function enqueueSerial<T>(key: string, work: () => Promise<T>): Promise<T> {
  pendingCounts.set(key, serialPending(key) + 1);
  const previous = chains.get(key) ?? Promise.resolve();
  const run = previous.then(work, work);
  const tracked = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(key, tracked);
  const done = () => {
    const next = serialPending(key) - 1;
    if (next <= 0) {
      pendingCounts.delete(key);
      if (chains.get(key) === tracked) chains.delete(key);
    } else {
      pendingCounts.set(key, next);
    }
  };
  run.then(done, done);
  return run;
}

/**
 * Coalescing desired-state queue for rapid toggles. Serial queue
 * sent every intermediate tap to the server (select+delete/insert
 * each), so 10 fast taps took 10 round trips and the final state
 * landed seconds late, sometimes inconsistent. Here only the
 * latest desired value per key is sent; taps arriving while a
 * send is in flight replace the pending value, and the worker
 * loops until desired == sent.
 */
const coalesced = new Map<string, {
  desired: unknown;
  sent: unknown;
  running: boolean;
  waiters: { resolve: () => void; reject: (e: unknown) => void }[];
}>();

export function enqueueDesired<T>(
  key: string,
  desired: T,
  send: (value: T) => Promise<void>,
): Promise<void> {
  let slot = coalesced.get(key);
  if (!slot) {
    slot = { desired, sent: Symbol('unset'), running: false, waiters: [] };
    coalesced.set(key, slot);
  }
  slot.desired = desired;
  const promise = new Promise<void>((resolve, reject) => {
    slot!.waiters.push({ resolve, reject });
  });
  if (!slot.running) {
    slot.running = true;
    void (async () => {
      const s = slot!;
      try {
        while (s.desired !== s.sent) {
          const value = s.desired as T;
          await send(value);
          s.sent = value;
        }
        s.waiters.forEach((w) => w.resolve());
      } catch (error) {
        s.waiters.forEach((w) => w.reject(error));
      } finally {
        coalesced.delete(key);
      }
    })();
  }
  return promise;
}
