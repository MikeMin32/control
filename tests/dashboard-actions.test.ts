import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { loadDashboard } from "../src/lib/dashboard";
import { renewProxyDate } from "../src/lib/services/proxies";
import {
  addMonths,
  calendarToday,
  clampDayToMonth,
  dayMarkerCount,
  inRenewalWindow,
  matchesDateWindow,
  monthGrid,
  shiftIso,
} from "../src/lib/calendar";
import { compareMissingLast, naturalCompare, readChoice, readDateWindow } from "../src/lib/table-query";

const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!url || !url.includes("vmcontrol_test")) {
  throw new Error("Refusing to run without a vmcontrol_test database URL");
}
const prisma = new PrismaClient({ datasources: { db: { url } } });

describe("renewal calendar dates", () => {
  it("builds a Monday-first grid and keeps leap day", () => {
    const cells = monthGrid("2024-02-01");
    expect(cells).toHaveLength(42);
    expect(cells[0]).toBe("2024-01-29");
    expect(new Date("2024-01-29T00:00:00.000Z").getUTCDay()).toBe(1);
    expect(cells).toContain("2024-02-29");
    expect(monthGrid("2026-12-01")[0]).toBe("2026-11-30");
  });

  it("does not shift a date-only value across the business timezone", () => {
    expect(calendarToday("Europe/Kyiv", new Date("2026-12-17T22:30:00.000Z"))).toBe("2026-12-18");
    expect(shiftIso("2024-02-29", 1)).toBe("2024-03-01");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-01");
    expect(clampDayToMonth("2024-01-31", "2024-02-01")).toBe("2024-02-29");
  });

  it("uses a half-open forward window and keeps overdue rows", () => {
    expect(inRenewalWindow(0, 7)).toBe(true);
    expect(inRenewalWindow(6, 7)).toBe(true);
    expect(inRenewalWindow(7, 7)).toBe(false);
    expect(inRenewalWindow(-3, 7)).toBe(true);
    expect(inRenewalWindow(null, 7)).toBe(false);
    expect(matchesDateWindow("2026-12-24", "2026-12-18", "7")).toBe(true);
    expect(matchesDateWindow("2026-12-25", "2026-12-18", "7")).toBe(false);
    expect(matchesDateWindow("2026-12-17", "2026-12-18", "7")).toBe(false);
    expect(matchesDateWindow("2026-12-17", "2026-12-18", "overdue")).toBe(true);
    expect(matchesDateWindow(null, "2026-12-18", "none")).toBe(true);
    expect(matchesDateWindow("2026-12-18", "2026-12-18", "none")).toBe(false);
  });

  it("caps category dots at three and counts the overflow", () => {
    expect(dayMarkerCount(0)).toEqual({ dots: 0, overflow: 0 });
    expect(dayMarkerCount(3)).toEqual({ dots: 3, overflow: 0 });
    expect(dayMarkerCount(5)).toEqual({ dots: 3, overflow: 2 });
  });
});

describe("table sorting and filters", () => {
  it("sorts names and VM numbers naturally and keeps missing dates last", () => {
    expect(["VM 10", "VM 2", "VM 1"].sort(naturalCompare)).toEqual(["VM 1", "VM 2", "VM 10"]);
    const dates = ["2026-12-28", null, "2026-12-01"];
    const asc = [...dates].sort((a, b) => compareMissingLast(a, b, "asc"));
    const desc = [...dates].sort((a, b) => compareMissingLast(a, b, "desc"));
    expect(asc).toEqual(["2026-12-01", "2026-12-28", null]);
    expect(desc).toEqual(["2026-12-28", "2026-12-01", null]);
  });

  it("rejects unknown filter values", () => {
    expect(readChoice("nope", ["ACTIVE", "PAUSED"] as const, "ACTIVE")).toBe("ACTIVE");
    expect(readChoice("PAUSED", ["ACTIVE", "PAUSED"] as const, "ACTIVE")).toBe("PAUSED");
    expect(readDateWindow("soon")).toBe("");
    expect(readDateWindow("14")).toBe("14");
  });
});

describe("dashboard renewal events", () => {
  beforeAll(() => prisma.$connect());
  beforeEach(async () => {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "Subscription", "ActivityEvent", "DolphinProxyAssignment", "ProxyAssignment",
        "Proxy", "HermesProxyDraft", "DolphinAccount", "Machine", "Server",
        "Session", "User", "AppSettings"
      RESTART IDENTITY CASCADE;
    `);
    await prisma.appSettings.create({ data: { id: 1, displayTimezone: "Europe/Kyiv" } });
  });
  afterAll(() => prisma.$disconnect());

  it("keeps dated active records, drops retired, archived and undated rows, and does not limit the calendar to seven days", async () => {
    const dolphin = await prisma.dolphinAccount.create({ data: { accountName: "source" } });
    const soon = await prisma.proxy.create({
      data: {
        ip: "203.0.113.10",
        provider: "Example",
        kind: "VM",
        billingStatus: "ACTIVE",
        availability: "AVAILABLE",
        renewalDate: new Date("2026-12-20T00:00:00.000Z"),
        purchaseSourceDolphinId: dolphin.id,
      },
    });
    await prisma.proxy.create({
      data: {
        ip: "203.0.113.11",
        provider: "Example",
        kind: "VM",
        billingStatus: "ACTIVE",
        availability: "RETIRED",
        renewalDate: new Date("2026-12-20T00:00:00.000Z"),
        purchaseSourceDolphinId: dolphin.id,
      },
    });
    await prisma.proxy.create({
      data: {
        ip: "203.0.113.12",
        provider: "Example",
        kind: "VM",
        billingStatus: "ACTIVE",
        availability: "AVAILABLE",
        renewalDate: null,
        purchaseSourceDolphinId: dolphin.id,
      },
    });
    const later = await prisma.subscription.create({
      data: {
        displayName: "edge",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: new Date("2027-01-20T00:00:00.000Z"),
        externalSource: "hermes",
        hermesItemId: 9,
      },
    });
    await prisma.subscription.create({
      data: { displayName: "old", category: "DEVICE", status: "ARCHIVED", expirationDate: new Date("2026-12-19T00:00:00.000Z") },
    });
    await prisma.subscription.create({
      data: { displayName: "undated", category: "DOMAIN", status: "ACTIVE", expirationDate: null },
    });

    const data = await loadDashboard(new Date("2026-12-18T12:00:00.000Z"));
    const ids = data.events.map((event) => event.id).sort();
    expect(ids).toEqual([later.id, soon.id].sort());
    expect(data.events.find((event) => event.id === soon.id)?.category).toBe("proxy");
    expect(data.events.find((event) => event.id === later.id)?.category).toBe("server");
    expect(data.renewals.items.map((item) => item.id)).toEqual([soon.id]);
    expect(data.events.filter((event) => event.id === soon.id)).toHaveLength(1);
  });

  it("rejects a stale proxy renewal and keeps the Hermes-visible date path", async () => {
    const dolphin = await prisma.dolphinAccount.create({ data: { accountName: "source" } });
    const proxy = await prisma.proxy.create({
      data: {
        ip: "203.0.113.20",
        provider: "Example",
        kind: "VM",
        billingStatus: "ACTIVE",
        availability: "ASSIGNED",
        renewalDate: new Date("2026-12-20T00:00:00.000Z"),
        purchaseSourceDolphinId: dolphin.id,
      },
    });
    await expect(renewProxyDate(proxy.id, "tomorrow", null, proxy.updatedAt.toISOString())).rejects.toThrow(/renewal date/i);
    const renewed = await renewProxyDate(proxy.id, "2027-01-20", null, proxy.updatedAt.toISOString());
    expect(renewed.renewalDate?.toISOString().slice(0, 10)).toBe("2027-01-20");
    await expect(renewProxyDate(proxy.id, "2027-02-01", null, proxy.updatedAt.toISOString())).rejects.toThrow(/Refresh and try again/);
    const stored = await prisma.proxy.findUniqueOrThrow({ where: { id: proxy.id } });
    expect(stored.renewalDate?.toISOString().slice(0, 10)).toBe("2027-01-20");
    const activity = await prisma.activityEvent.findFirstOrThrow({ where: { type: "proxy.renewal_updated" } });
    expect(activity.metadata).toMatchObject({ proxyId: proxy.id, from: "2026-12-20", to: "2027-01-20" });
  });
});
