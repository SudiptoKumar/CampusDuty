import { addDays, endOfMonth, format, startOfDay, startOfMonth } from 'date-fns';

export type AgendaDateFilter = 'yesterday'|'today'|'tomorrow'|'next7'|'thisMonth'|'nextMonth'|'all';
export const AGENDA_DATE_FILTERS: {id:AgendaDateFilter;label:string}[] = [
  {id:'yesterday',label:'Yesterday'},{id:'today',label:'Today'},{id:'tomorrow',label:'Tomorrow'},
  {id:'next7',label:'Next 7 days'},{id:'thisMonth',label:'This month'},{id:'nextMonth',label:'Next month'},{id:'all',label:'All'},
];
export function matchesAgendaDateFilter(dateKey:string, filter:AgendaDateFilter, now=new Date()) {
  if (filter==='all') return true;
  const day=startOfDay(now); const key=format(day,'yyyy-MM-dd');
  if (filter==='today') return dateKey===key;
  if (filter==='yesterday') return dateKey===format(addDays(day,-1),'yyyy-MM-dd');
  if (filter==='tomorrow') return dateKey===format(addDays(day,1),'yyyy-MM-dd');
  if (filter==='next7') return dateKey>=key && dateKey<=format(addDays(day,6),'yyyy-MM-dd');
  const monthStart=filter==='thisMonth'?startOfMonth(day):startOfMonth(addDays(endOfMonth(day),1));
  return dateKey>=format(monthStart,'yyyy-MM-dd') && dateKey<=format(endOfMonth(monthStart),'yyyy-MM-dd');
}
export function weekDays(now=new Date()) { const start=addDays(startOfDay(now),-startOfDay(now).getDay()); return Array.from({length:7},(_,i)=>addDays(start,i)); }

/**
 * Agenda deep link (/agenda?date=yyyy-MM-dd) filter: the exact
 * day filter when one exists, otherwise the narrowest range
 * filter that still contains the linked date.
 */
export function agendaFilterForDate(dateKey: string, now = new Date()): AgendaDateFilter {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return 'all';
  for (const filter of ['yesterday', 'today', 'tomorrow', 'next7', 'thisMonth', 'nextMonth'] as const) {
    if (matchesAgendaDateFilter(dateKey, filter, now)) return filter;
  }
  return 'all';
}
export function isAgendaDateFilter(value: string | null): value is AgendaDateFilter {
  return AGENDA_DATE_FILTERS.some((f) => f.id === value);
}

/**
 * Attachment budget, mirroring the server (api/_lib/validate.ts).
 * Attachments travel inline as base64 data URLs inside a
 * 524288-byte request body, so the honest cap is about 350 KB of
 * raw files in total, not 512 KB per file.
 */
export const MAX_ATTACHMENT_TOTAL_BYTES = 350 * 1024;
export const MAX_ATTACHMENT_ENCODED_CHARS = 450_000;

export interface AttachmentLike { name: string; url: string; type: string; size: number }

/** Encoded size of a raw file once it becomes a base64 data URL. */
export function encodedDataUrlChars(rawBytes: number, mime = 'application/pdf'): number {
  return `data:${mime};base64,`.length + 4 * Math.ceil(rawBytes / 3);
}

/** Decoded byte length of a data URL, or null when not a data URL. */
export function dataUrlDecodedBytes(url: string): { mime: string; bytes: number } | null {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!match) return null;
  const b64 = match[2];
  if (b64.length % 4 !== 0) return null;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return { mime: match[1], bytes: (b64.length / 4) * 3 - padding };
}

/**
 * True when adding `candidate` to `existing` stays inside the raw
 * total and the encoded data-URL budget. Candidate size/url are
 * the actual stored values (after any image shrink), so the check
 * is on what will really be sent, not the original file size.
 */
export function attachmentsWithinBudget(
  existing: AttachmentLike[], candidate: AttachmentLike,
): boolean {
  const all = [...existing, candidate];
  if (all.reduce((sum, a) => sum + a.size, 0) > MAX_ATTACHMENT_TOTAL_BYTES) return false;
  const encoded = all
    .filter((a) => a.url.startsWith('data:'))
    .reduce((sum, a) => sum + a.url.length, 0);
  return encoded <= MAX_ATTACHMENT_ENCODED_CHARS;
}
