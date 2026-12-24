import { motion, AnimatePresence } from 'framer-motion';
import { WifiOff, BookOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { offlineQueue } from '@/lib/offline/native';
import { useAuth } from '@/features/auth/AuthProvider';
import type { OfflineQueue, SyncStatus } from '@/lib/offline/queue';

export function OfflineBanner() {
  const { isOnline } = useOnlineStatus();
  const { user } = useAuth();
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const queueRef = useRef<OfflineQueue | null>(null);
  const userId = user?.id;
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let alive = true;
    if (!userId) { setSync(null); queueRef.current = null; return; }
    void offlineQueue(userId).then((queue) => {
      if (!alive) return;
      queueRef.current = queue;
      unsubscribe = queue.subscribe(setSync);
    });
    return () => { alive = false; unsubscribe?.(); };
  }, [userId]);

  const deadLetters = sync?.deadLetters ?? [];
  const visible = !isOnline || (sync && sync.pending > 0)
    || deadLetters.length > 0 || Boolean(sync?.storageError);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="overflow-hidden"
        >
          <div className="flex flex-col items-center gap-0.5 px-4 py-2 bg-amber-500/15 text-amber-600 dark:text-amber-400 text-sm border-b border-amber-500/20">
            <div className="flex items-center justify-center gap-2">
              <WifiOff className="w-4 h-4" />
              <span>{isOnline ? 'Syncing saved changes' : "You're offline - showing cached data"}</span>
              <span className="mx-1">·</span>
              <BookOpen className="w-3.5 h-3.5" />
              <span className="text-xs">{sync && sync.pending > 0 ? `${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting to sync` : 'Planner available offline'}</span>{sync?.syncing && <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-label="Syncing" />}
            </div>
            {sync?.storageError && (
              <p className="text-xs font-medium" role="alert">{sync.storageError}</p>
            )}
            {deadLetters.map((dead) => (
              <p key={dead.id} className="text-xs font-medium" role="alert">
                Could not sync &ldquo;{dead.title}&rdquo; - it was not saved on the server.
              </p>
            ))}
            {deadLetters.length > 0 && (
              <button
                type="button"
                className="min-h-11 px-3 text-xs font-semibold underline"
                onClick={() => { void queueRef.current?.clearDeadLetters(); }}
              >
                Dismiss
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
