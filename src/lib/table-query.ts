import type { DateWindow } from "./calendar";

export function readChoice<T extends string>(value: string | null | undefined, allowed: readonly T[], fallback: T): T {
  return allowed.find((item) => item === value) ?? fallback;
}

export function readDateWindow(value: string | null | undefined): DateWindow {
  return readChoice(value, ["", "overdue", "today", "7", "14", "30", "none"] as const, "");
}

export function readDirection(value: string | null | undefined): "asc" | "desc" {
  return value === "desc" ? "desc" : "asc";
}

export function naturalCompare(left: string, right: string): number {
  return left.localeCompare(right, "en", { numeric: true, sensitivity: "base" });
}

/** Missing dates stay last whether the populated dates run ascending or descending. */
export function compareMissingLast(
  left: string | null | undefined,
  right: string | null | undefined,
  direction: "asc" | "desc",
): number {
  const a = left?.trim() ? left : null;
  const b = right?.trim() ? right : null;
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const sign = direction === "asc" ? 1 : -1;
  return sign * a.localeCompare(b);
}

export function compareText(left: string, right: string, direction: "asc" | "desc"): number {
  const sign = direction === "asc" ? 1 : -1;
  return sign * naturalCompare(left, right);
}
