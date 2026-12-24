// Normalize a stored time value into the "HH:MM" shape an
// <input type="time"> accepts. Stored values reach the client as
// "HH:MM", "HH:MM:SS", an ISO timestamp, or occasionally "h:MM AM";
// slicing the first five characters turned the last two into an
// invalid value, so the edit form showed blank start/end times and
// saving then wiped the stored times to null.
export function normalizeTimeInput(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text) return '';

  const meridiem = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp])\.?[Mm]\.?$/);
  if (meridiem) {
    let hours = Number(meridiem[1]) % 12;
    if (meridiem[3].toLowerCase() === 'p') hours += 12;
    return `${String(hours).padStart(2, '0')}:${meridiem[2]}`;
  }

  // ISO timestamp: take the time part after "T" (or a space).
  const iso = text.match(/[T ](\d{1,2}):(\d{2})/);
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(text)) {
    return `${iso[1].padStart(2, '0')}:${iso[2]}`;
  }

  const plain = text.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (plain) {
    const hours = Number(plain[1]);
    const minutes = Number(plain[2]);
    if (hours > 23 || minutes > 59) return '';
    return `${String(hours).padStart(2, '0')}:${plain[2]}`;
  }

  return '';
}
