export function cleanDisplayName(value?: string | null): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

export function firstName(value?: string | null, fallback = 'there'): string {
  const clean = cleanDisplayName(value);
  if (!clean || clean.toLowerCase() === 'student') return fallback;
  return clean.split(' ')[0];
}

export function displayNameFromSources(
  ...sources: Array<string | null | undefined>
): string {
  for (const source of sources) {
    const clean = cleanDisplayName(source);
    if (clean && clean.toLowerCase() !== 'student') return clean;
  }
  return '';
}

export function nameInitials(value?: string | null, fallback = 'CD'): string {
  const clean = cleanDisplayName(value);
  if (!clean) return fallback;
  const parts = clean.split(/[\s@.]+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || fallback
  );
}
