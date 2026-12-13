/**
 * IANA-timezone schedule math with explicit DST rules:
 *  - nonexistent local start (spring-forward gap) → first valid instant after the gap
 *  - ambiguous local time (fall-back overlap) → the EARLIER occurrence
 *  - one occurrence per local scheduled date; overnight windows end on the next local date
 * Stores/returns real UTC instants.
 */
export type Recurrence = "daily" | "weekdays" | "weekends" | "custom" | "once";

export type ScheduleRule = {
  timezone: string;
  startLocal: string; // "HH:MM"
  endLocal: string; // "HH:MM"
  recurrence: Recurrence;
  weekdays: number[]; // 0=Sun..6=Sat (custom)
  onceDate?: string | null; // YYYY-MM-DD
  endDate?: string | null; // YYYY-MM-DD inclusive
};

export type Occurrence = { localDate: string; windowStart: Date; windowEnd: Date; startAdjusted: boolean };

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" });
    fmtCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    fmt(tz).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export type LocalParts = { y: number; m: number; d: number; hh: number; mm: number; ss: number; weekday: number };
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localParts(t: Date | number, tz: string): LocalParts {
  const parts = fmt(tz).formatToParts(typeof t === "number" ? new Date(t) : t);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { y: +get("year"), m: +get("month"), d: +get("day"), hh: +get("hour") % 24, mm: +get("minute"), ss: +get("second"), weekday: WD[get("weekday")]! };
}

/** offset(t) = local wall clock (as if UTC) minus t, in ms */
function offsetAt(t: number, tz: string): number {
  const p = localParts(t, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(t / 1000) * 1000;
}

export function localToUtc(date: string, time: string, tz: string): { at: Date; adjusted: boolean } {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const offsets = new Set([offsetAt(wall - 86_400_000, tz), offsetAt(wall, tz), offsetAt(wall + 86_400_000, tz)]);
  const valid: number[] = [];
  for (const o of offsets) {
    const t = wall - o;
    const p = localParts(t, tz);
    if (p.y === y && p.m === m && p.d === d && p.hh === hh && p.mm === mm) valid.push(t);
  }
  if (valid.length) return { at: new Date(Math.min(...valid)), adjusted: false }; // ambiguous → earlier
  // Nonexistent (gap): find the transition instant = first valid local instant after the gap.
  let lo = wall - Math.max(...offsets) - 3 * 3_600_000;
  let hi = wall - Math.min(...offsets) + 3 * 3_600_000;
  const before = offsetAt(lo, tz);
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (offsetAt(mid, tz) === before) lo = mid;
    else hi = mid;
  }
  return { at: new Date(Math.ceil(hi / 60_000) * 60_000), adjusted: true };
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function runsOn(rule: ScheduleRule, date: string): boolean {
  if (rule.endDate && date > rule.endDate) return false;
  const wd = weekdayOf(date);
  switch (rule.recurrence) {
    case "daily":
      return true;
    case "weekdays":
      return wd >= 1 && wd <= 5;
    case "weekends":
      return wd === 0 || wd === 6;
    case "custom":
      return rule.weekdays.includes(wd);
    case "once":
      return rule.onceDate === date;
  }
}

export function occurrenceFor(rule: ScheduleRule, localDate: string): Occurrence {
  const start = localToUtc(localDate, rule.startLocal, rule.timezone);
  const overnight = rule.endLocal <= rule.startLocal;
  const end = localToUtc(overnight ? addDays(localDate, 1) : localDate, rule.endLocal, rule.timezone);
  return { localDate, windowStart: start.at, windowEnd: end.at, startAdjusted: start.adjusted };
}

export function localDateOf(t: Date, tz: string): string {
  const p = localParts(t, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Next n occurrences whose window has not ended yet. */
export function nextOccurrences(rule: ScheduleRule, now: Date, n = 5, horizonDays = 400): Occurrence[] {
  const out: Occurrence[] = [];
  let date = addDays(localDateOf(now, rule.timezone), -1);
  for (let i = 0; i < horizonDays && out.length < n; i++, date = addDays(date, 1)) {
    if (!runsOn(rule, date)) continue;
    const occ = occurrenceFor(rule, date);
    if (occ.windowEnd.getTime() > now.getTime()) out.push(occ);
  }
  return out;
}

/** Occurrences (yesterday/today) whose window is open now, and recently expired ones. */
export function dueOccurrences(rule: ScheduleRule, now: Date): { open: Occurrence[]; expired: Occurrence[] } {
  const today = localDateOf(now, rule.timezone);
  const open: Occurrence[] = [];
  const expired: Occurrence[] = [];
  for (const date of [addDays(today, -1), today]) {
    if (!runsOn(rule, date)) continue;
    const occ = occurrenceFor(rule, date);
    if (occ.windowStart <= now && now < occ.windowEnd) open.push(occ);
    else if (occ.windowEnd <= now) expired.push(occ);
  }
  return { open, expired };
}

export function describeRule(rule: ScheduleRule): string {
  const days: Record<Recurrence, string> = {
    daily: "Every day",
    weekdays: "Weekdays",
    weekends: "Weekends",
    custom: rule.weekdays.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ") || "No days",
    once: rule.onceDate ? `Once on ${rule.onceDate}` : "Once",
  };
  const t = (s: string) => {
    const [h, m] = s.split(":").map(Number) as [number, number];
    const ap = h >= 12 ? "PM" : "AM";
    const hh = h % 12 === 0 ? 12 : h % 12;
    return m ? `${hh}:${String(m).padStart(2, "0")} ${ap}` : `${hh} ${ap}`;
  };
  return `${days[rule.recurrence]} ${t(rule.startLocal)}–${t(rule.endLocal)}${rule.endLocal <= rule.startLocal ? " (overnight)" : ""}`;
}
