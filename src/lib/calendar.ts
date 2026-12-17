/** Calendar-day helpers. Expiration dates are date-only and are not shifted by timezone. */

export function calendarToday(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function daysUntil(todayIso: string, dateIso: string | null): number | null {
  if (!dateIso) return null;
  const start = Date.parse(`${todayIso}T00:00:00Z`);
  const end = Date.parse(`${dateIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.round((end - start) / 86_400_000);
}

export type RenewalTone =
  | "expired"
  | "today"
  | "tomorrow"
  | "soon"
  | "week"
  | "later"
  | "unknown";

export function renewalTone(days: number | null): RenewalTone {
  if (days === null) return "unknown";
  if (days < 0) return "expired";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= 3) return "soon";
  if (days <= 7) return "week";
  return "later";
}

export function remainingLabel(days: number | null): string {
  if (days === null) return "No date";
  if (days < 0) {
    const n = Math.abs(days);
    return n === 1 ? "1 day overdue" : `${n} days overdue`;
  }
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days === 1 ? "Tomorrow" : `In ${days} days`;
}

export function inDashboardWindow(days: number | null): boolean {
  return days !== null && days <= 7;
}

export type ServerUrgency = "calm" | "soon" | "urgent" | "expired" | "unknown";

/** More than 7 days is calm, 3–7 is soon, under 3 is urgent. */
export function serverUrgency(days: number | null): ServerUrgency {
  if (days === null) return "unknown";
  if (days < 0) return "expired";
  if (days < 3) return "urgent";
  if (days <= 7) return "soon";
  return "calm";
}

export function serverDaysLabel(days: number | null): string {
  if (days === null) return "No expiration date";
  if (days < 0) return "Expired";
  if (days === 0) return "Today";
  if (days === 1) return "1 day left";
  return `${days} days left`;
}

export function machineCountLabel(count: number): string {
  return count === 1 ? "1 virtual machine" : `${count} virtual machines`;
}

/** Overdue dates stay visible. The forward end is exclusive: 7 days is today through day 6. */
export function inRenewalWindow(days: number | null, period: number): boolean {
  return days !== null && days < period;
}

export type DateWindow = "" | "overdue" | "today" | "7" | "14" | "30" | "none";

export function matchesDateWindow(iso: string | null, today: string, window: DateWindow): boolean {
  if (!window) return true;
  if (!iso) return window === "none";
  const days = daysUntil(today, iso);
  if (days === null) return false;
  if (window === "none") return false;
  if (window === "overdue") return days < 0;
  if (window === "today") return days === 0;
  return days >= 0 && days < Number(window);
}

export function isoDate(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shiftIso(iso: string, days: number): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return isoDate(year, month, day + days);
}

export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function addMonths(month: string, count: number): string {
  const [year, monthNumber] = month.slice(0, 7).split("-").map(Number);
  return isoDate(year, monthNumber + count, 1);
}

/** Monday-first 6-week grid. Date-only, so the business timezone cannot shift a day. */
export function monthGrid(month: string): string[] {
  const [year, monthNumber] = month.slice(0, 7).split("-").map(Number);
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const start = new Date(first);
  start.setUTCDate(1 - lead);
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + index);
    return isoDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
  });
}

export function clampDayToMonth(day: string, month: string): string {
  const dayNumber = Number(day.slice(8, 10));
  const [year, monthNumber] = month.slice(0, 7).split("-").map(Number);
  const last = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return isoDate(year, monthNumber, Math.min(dayNumber, last));
}

export function dayMarkerCount(total: number): { dots: number; overflow: number } {
  return { dots: Math.min(3, Math.max(0, total)), overflow: Math.max(0, total - 3) };
}

/** Default renewal date from the approved dialog: the same calendar day, one month ahead, clamped. */
export function suggestedRenewalDate(currentIso: string | null, todayIso: string): string {
  const base = (currentIso ?? todayIso).slice(0, 10);
  const [year, month, day] = base.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1, day));
  cursor.setUTCMonth(cursor.getUTCMonth() + 2, 0);
  cursor.setUTCDate(Math.min(day, cursor.getUTCDate()));
  const y = cursor.getUTCFullYear();
  const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
  const d = String(cursor.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
