// Game time as m:ss. Negative times come before the horn.
export function clock(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const total = Math.abs(Math.round(seconds));
  return `${sign}${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function number(value: number): string {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rounded < 0 ? `-${digits}` : digits;
}

export function signed(value: number): string {
  return value > 0 ? `+${number(value)}` : number(value);
}

export function minute(value: number): string {
  return `${value}:00`;
}

export function percent(fraction: number | null): string {
  return fraction === null ? 'unknown' : `${Math.round(fraction * 100)}%`;
}

// "ranked all pick" as "Ranked all pick".
export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const PLAYED = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

// The day a match started, in UTC, such as 17 June 2026.
export function playedOn(iso: string): string {
  return PLAYED.format(new Date(iso));
}

const SHORT_DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

// 24 Nov 2026, in UTC.
export function shortDate(iso: string): string {
  return SHORT_DAY.format(new Date(iso));
}

const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

// 8 Dec, 10:10 UTC.
export function dateTime(iso: string): string {
  return `${DATE_TIME.format(new Date(iso))} UTC`;
}
