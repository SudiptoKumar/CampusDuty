// Stage 1.1 P0: clear every user-scoped cache/state on logout and
// account switch so user B never sees user A data offline.
export const LEGACY_PRIVATE_CACHES = [
  "study-data-cache",
  "supabase-cache",
  "storage-cache",
] as const;

const USER_STORAGE_KEYS = [
  "campus-duty-storage",
  "campus-duty-primary-color",
  "pending-import-token",
  "pending-import-code",
  "pending-import-result",
  "classroom_last_visit",
];

export async function clearUserState(): Promise<void> {
  try {
    for (const key of USER_STORAGE_KEYS) localStorage.removeItem(key);
    // Zustand persisted stores + unread markers are user-scoped.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && (key.startsWith("campus-duty-") && key !== "campus-duty-theme"
        || key.includes("unread") || key.startsWith("sb-"))) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.clear();
  } catch { /* storage unavailable */ }
  try {
    if ("caches" in window) {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => (LEGACY_PRIVATE_CACHES as readonly string[]).includes(n)
            || n.includes("supabase") || n.includes("study-data"))
          .map((n) => caches.delete(n)),
      );
    }
  } catch { /* Cache Storage unavailable */ }
}
