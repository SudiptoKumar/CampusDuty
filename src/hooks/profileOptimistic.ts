// Pure optimistic-update helpers for useUpdateProfile.
// Keys the server patch ignores (see profilePatchBody) must not be
// optimistically applied either, or the UI would show a value the
// server never stored (e.g. email).
const SERVER_IGNORED_KEYS = new Set([
  'id', 'user_id', 'created_at', 'updated_at',
  'last_visit_date', 'visit_streak', 'total_visits',
  'is_shadow_banned', 'is_soft_deleted', 'email',
]);

export function applyProfileUpdate<T extends Record<string, unknown>>(
  previous: T | null | undefined,
  updates: Record<string, unknown>,
): T | null | undefined {
  if (!previous) return previous;
  const next: Record<string, unknown> = { ...previous };
  for (const [key, value] of Object.entries(updates)) {
    if (SERVER_IGNORED_KEYS.has(key)) continue;
    next[key] = value;
  }
  return next as T;
}

// Revert only the keys this mutation changed, and only while they still
// hold the optimistic value. A newer toggle of the same key (or a toggle
// of a different key) that landed meanwhile must not be clobbered.
export function revertProfileUpdate<T extends Record<string, unknown>>(
  current: T | null | undefined,
  previous: T | null | undefined,
  updates: Record<string, unknown>,
): T | null | undefined {
  if (!current || !previous) return current;
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(updates)) {
    if (SERVER_IGNORED_KEYS.has(key)) continue;
    if (Object.is(current[key], value)) next[key] = previous[key];
  }
  return next as T;
}
