// Shared by every Campus page module; keep this free of DOM access so Node tests can import it.
const numberFormat = new Intl.NumberFormat('de-DE');
const berlinDateTime = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  dateStyle: 'short',
  timeStyle: 'short',
});
const berlinTime = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const berlinStamp = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  minute: '2-digit',
});

function toDate(value) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(n) {
  if (n == null || n === '') return '–';
  const v = Number(n);
  return Number.isFinite(v) ? numberFormat.format(v) : '–';
}

export const num = fmt;

export function fmtPercent(value, maximumFractionDigits = 1) {
  if (value == null || value === '') return '–';
  const v = Number(value);
  if (!Number.isFinite(v)) return '–';
  return v.toLocaleString('de-DE', { maximumFractionDigits }) + ' %';
}

export function formatBerlinDateTime(value) {
  const date = toDate(value);
  return date ? berlinDateTime.format(date) : '–';
}

export const fmtDateTime = formatBerlinDateTime;

export function when(value) {
  const formatted = formatBerlinDateTime(value);
  return formatted === '–' ? 'unbekannt' : `${formatted} (Berlin)`;
}

export function formatBerlinTime(value) {
  const date = toDate(value);
  return date ? berlinTime.format(date) : '–';
}

export function stamp(value) {
  const date = toDate(value);
  return date ? berlinStamp.format(date) : '–';
}

export function formatRelativeTime(value, now = Date.now()) {
  if (value == null || value === '') return '–';
  const ts = typeof value === 'number' ? value : value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(ts)) return '–';
  const seconds = (now - ts) / 1000;
  if (seconds < 0) return formatBerlinDateTime(ts);
  if (seconds < 90) return 'gerade eben';
  if (seconds < 3600) return `vor ${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `vor ${Math.round(seconds / 3600)} h`;
  return formatBerlinDateTime(ts);
}

export const ago = formatRelativeTime;

export function fmtBlocks(count, { compact = false } = {}) {
  if (count == null || count === '') return '–';
  const v = Number(count);
  if (!Number.isFinite(v)) return '–';
  if (compact && Math.abs(v) >= 1_000_000) {
    return `${(v / 1_000_000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} Mio.`;
  }
  if (compact && Math.abs(v) >= 10_000) {
    return `${(v / 1_000).toLocaleString('de-DE', { maximumFractionDigits: 1 })}k`;
  }
  return numberFormat.format(Math.round(v));
}

export function fmtDuration(seconds) {
  if (seconds == null || seconds === '') return '–';
  const s = Number(seconds);
  if (!Number.isFinite(s) || s < 0) return '–';
  if (s < 60) return `${Math.max(1, Math.round(s))} s`;
  if (s < 3600) return `${Math.max(1, Math.ceil(s / 60))} min`;
  const hours = Math.ceil(s / 3600);
  if (hours < 48) return `${hours} Std.`;
  const days = Math.floor(hours / 24);
  const rem = hours % 24;
  return rem ? `${days} Tage ${rem} Std.` : `${days} Tage`;
}

export function fmtRate(value, unit = 'Blöcke/s', maximumFractionDigits = 1) {
  if (value == null || value === '') return '–';
  const v = Number(value);
  if (!Number.isFinite(v)) return '–';
  return `${v.toLocaleString('de-DE', { maximumFractionDigits })} ${unit}`;
}
