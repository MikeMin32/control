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
