// Datas e fusos horários sem dependências externas.
// "Data civil" = texto AAAA-MM-DD; "hora" = HH:mm. Instantes são sempre UTC (Date / ISO).

export const DEFAULT_TZ = "America/Sao_Paulo";
export const WEEK_STARTS_ON = 0; // domingo, como no calendário brasileiro

export function isValidTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export interface Parts { year: number; month: number; day: number; hour: number; minute: number; second: number }

/** Relógio de parede de um instante em um fuso. */
export function zonedParts(instant: Date | number | string, tz: string): Parts {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(new Date(instant))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour % 24, minute: out.minute, second: out.second };
}

/** Diferença (ms) entre o relógio de parede do fuso e o UTC naquele instante. */
function offsetMs(utcMs: number, tz: string): number {
  const p = zonedParts(utcMs, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Converte data + hora de parede em um fuso para o instante UTC correspondente. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - offsetMs(guess, tz);
  const second = guess - offsetMs(first, tz);   // corrige quando o deslocamento muda no intervalo
  return new Date(second);
}

export function localDate(instant: Date | number | string, tz: string): string {
  const p = zonedParts(instant, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function localTime(instant: Date | number | string, tz: string): string {
  const p = zonedParts(instant, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function todayIn(tz: string, now: Date = new Date()): string {
  return localDate(now, tz);
}

export function startOfDayUtc(date: string, tz: string): Date {
  return zonedToUtc(date, "00:00", tz);
}

// --- aritmética de data civil (independe de fuso) ---------------------------
const civil = (date: string) => { const [y, m, d] = date.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const fromCivil = (ms: number) => { const x = new Date(ms); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };

export function addDays(date: string, n: number): string { return fromCivil(civil(date) + n * 86400000); }
export function diffDays(a: string, b: string): number { return Math.round((civil(a) - civil(b)) / 86400000); }
export function weekdayOf(date: string): number { return new Date(civil(date)).getUTCDay(); }
export function monthStart(date: string): string { return `${date.slice(0, 7)}-01`; }
export function addMonths(date: string, n: number): string {
  const [y, m] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}-01`;
}
export function startOfWeek(date: string): string {
  return addDays(date, -((weekdayOf(date) - WEEK_STARTS_ON + 7) % 7));
}
export function weekDays(date: string): string[] {
  const s = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}
/** 6 semanas (42 dias) que cobrem o mês de `date`. */
export function monthGrid(date: string): string[] {
  const s = startOfWeek(monthStart(date));
  return Array.from({ length: 42 }, (_, i) => addDays(s, i));
}

// --- formatação -----------------------------------------------------------
const civilNoon = (date: string) => new Date(civil(date) + 12 * 3600000);
export function formatCivil(date: string, opts: Intl.DateTimeFormatOptions, locale = "pt-BR"): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(civilNoon(date));
}
export function formatTime(instant: Date | string, tz: string, locale = "pt-BR"): string {
  return new Intl.DateTimeFormat(locale, { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant));
}
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h > 0) return m ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return `${m} min`;
  return `${s} s`;
}
/** "UTC−3" / "GMT-3" curto do fuso em um instante. */
export function tzShortName(tz: string, instant: Date = new Date(), locale = "pt-BR"): string {
  return new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: "short" }).formatToParts(instant)
    .find((p) => p.type === "timeZoneName")?.value ?? tz;
}
