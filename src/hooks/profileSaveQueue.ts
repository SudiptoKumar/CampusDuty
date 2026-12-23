// Sequential, merging profile autosave queue.
//
// Burst-filling Edit Profile fired one PATCH per field blur in
// parallel; responses landed out of order and a stale save could
// overwrite a newer field (bio ended empty in DB). This queue
// debounces a burst into merged updates, sends them one at a time,
// and always sends the last value per field.
export interface ProfileSaveQueue<T> {
  enqueue: (updates: Record<string, unknown>) => Promise<T>;
}

export function createProfileSaveQueue<T>(
  send: (updates: Record<string, unknown>) => Promise<T>,
  debounceMs = 300,
): ProfileSaveQueue<T> {
  let pending: Record<string, unknown> = {};
  let waiters: Array<{ resolve: (v: T) => void; reject: (e: unknown) => void }> = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;

  const flush = () => {
    timer = null;
    if (inFlight) return; // re-flushed when the current send settles
    if (Object.keys(pending).length === 0) return;
    const batch = pending;
    const batchWaiters = waiters;
    pending = {};
    waiters = [];
    inFlight = send(batch)
      .then((result) => batchWaiters.forEach((w) => w.resolve(result)))
      .catch((error) => batchWaiters.forEach((w) => w.reject(error)))
      .finally(() => {
        inFlight = null;
        if (Object.keys(pending).length > 0) flush();
      });
  };

  return {
    enqueue(updates) {
      pending = { ...pending, ...updates }; // last value wins
      const promise = new Promise<T>((resolve, reject) => {
        waiters.push({ resolve, reject });
      });
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
      return promise;
    },
  };
}
