import { describe, expect, it } from "vitest";
import { calendarToday, daysUntil, inDashboardWindow, renewalTone } from "../src/lib/calendar";

describe("calendar expiration windows", () => {
  it("keeps a date-only difference across a month boundary", () => {
    expect(daysUntil("2026-01-31", "2026-02-01")).toBe(1);
    expect(renewalTone(1)).toBe("tomorrow");
  });

  it("keeps a year boundary and the seven-day window", () => {
    expect(daysUntil("2026-12-30", "2027-01-06")).toBe(7);
    expect(inDashboardWindow(7)).toBe(true);
    expect(inDashboardWindow(8)).toBe(false);
    expect(daysUntil("2026-12-30", null)).toBeNull();
    expect(renewalTone(null)).toBe("unknown");
  });

  it("uses the requested timezone for today", () => {
    const evening = new Date("2026-12-16T22:30:00.000Z");
    expect(calendarToday("Europe/Kyiv", evening)).toBe("2026-12-17");
    expect(calendarToday("America/New_York", evening)).toBe("2026-12-16");
    expect(renewalTone(daysUntil("2026-12-17", "2026-12-16"))).toBe("expired");
    expect(renewalTone(0)).toBe("today");
  });
});
