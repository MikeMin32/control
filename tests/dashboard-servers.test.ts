/**
 * Dashboard server cards: inventory links, counts, renewal, and privacy.
 * Uses the isolated vmcontrol_test database only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { loadDashboard, redactDashboard } from "../src/lib/dashboard";
import { linkSubscriptionServer, renewSubscription, updateSubscription } from "../src/lib/services/subscriptions";
import { listMachines } from "../src/lib/services/machines";
import { serverDaysLabel, serverUrgency, suggestedRenewalDate } from "../src/lib/calendar";

const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!url || !url.includes("vmcontrol_test")) {
  throw new Error("Refusing to run without a vmcontrol_test database URL");
}

const prisma = new PrismaClient({ datasources: { db: { url } } });
const now = new Date("2026-12-17T12:00:00.000Z");

async function reset() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "Subscription", "ActivityEvent", "DolphinProxyAssignment", "ProxyAssignment",
      "Proxy", "HermesProxyDraft", "DolphinAccount", "Machine", "Server",
      "Session", "User", "AppSettings"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.appSettings.create({ data: { id: 1, displayTimezone: "Europe/Kyiv" } });
}

describe("dashboard server cards", () => {
  beforeAll(() => prisma.$connect());
  beforeEach(reset);
  afterAll(() => prisma.$disconnect());

  it("counts linked machines, leaves unlinked rows without a count, and keeps the machines filter", async () => {
    const xeon = await prisma.server.create({ data: { name: "xeon" } });
    const spare = await prisma.server.create({ data: { name: "spare" } });
    await prisma.machine.create({ data: { vmid: 101, serverId: xeon.id, lifecycleStatus: "ACTIVE" } });
    await prisma.machine.create({ data: { vmid: 102, serverId: xeon.id, lifecycleStatus: "PREPARING" } });
    await prisma.machine.create({
      data: { vmid: 103, serverId: xeon.id, lifecycleStatus: "ARCHIVED", archivedAt: now },
    });
    await prisma.machine.create({ data: { vmid: 201, serverId: spare.id, lifecycleStatus: "ACTIVE" } });

    const linked = await prisma.subscription.create({
      data: {
        displayName: "xeon",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: new Date("2026-12-28T00:00:00.000Z"),
        serverId: xeon.id,
        externalSource: "hermes",
        hermesItemId: 41,
      },
    });
    await prisma.subscription.create({
      data: {
        displayName: "unlinked shelf",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: null,
        externalSource: "hermes",
        hermesItemId: 42,
      },
    });
    await prisma.subscription.create({
      data: {
        displayName: "expired box",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: new Date("2026-12-10T00:00:00.000Z"),
      },
    });
    await prisma.subscription.create({
      data: {
        displayName: "soon box",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: new Date("2026-12-20T00:00:00.000Z"),
      },
    });
    await prisma.subscription.create({
      data: {
        displayName: "urgent box",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: new Date("2026-12-18T00:00:00.000Z"),
      },
    });

    const data = await loadDashboard(now);
    const byName = Object.fromEntries(data.servers.map((row) => [row.name, row]));
    expect(byName.xeon.vmCount).toBe(2);
    expect(byName.xeon.vmLabel).toBe("2 virtual machines");
    expect(byName.xeon.href).toBe(`/machines?serverId=${xeon.id}`);
    expect(byName.xeon.urgency).toBe("calm");
    expect(byName.xeon.daysLabel).toBe("11 days left");
    expect(byName.xeon.dateLabel).toBe("Expires Dec 28, 2026");

    expect(byName["unlinked shelf"].vmCount).toBeNull();
    expect(byName["unlinked shelf"].vmLabel).toBeNull();
    expect(byName["unlinked shelf"].href).toBeNull();
    expect(byName["unlinked shelf"].urgency).toBe("unknown");
    expect(byName["unlinked shelf"].dateLabel).toBe("No expiration date");

    expect(byName["expired box"].urgency).toBe("expired");
    expect(byName["expired box"].daysLabel).toBe("Expired");
    expect(byName["soon box"].urgency).toBe("soon");
    expect(byName["urgent box"].urgency).toBe("urgent");
    expect(byName["urgent box"].daysLabel).toBe("1 day left");

    expect(data.inventoryServers.map((server) => server.id).sort()).toEqual([spare.id]);
    const filtered = await listMachines({ serverId: xeon.id, status: "ALL" });
    expect(filtered.items.map((machine) => machine.vmid).sort()).toEqual([101, 102]);
    expect(filtered.total).toBe(2);
  });

  it("renews once, rejects a stale repeat, and keeps the Hermes link", async () => {
    const user = await prisma.user.create({
      data: { email: "renew@example.test", passwordHash: "not-a-login" },
    });
    const row = await prisma.subscription.create({
      data: {
        displayName: "xeon",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: new Date("2026-12-28T00:00:00.000Z"),
        externalSource: "hermes",
        hermesItemId: 77,
        reminderMode: "global",
      },
    });
    const renewed = await renewSubscription(row.id, "2027-02-28", user.id, row.updatedAt.toISOString());
    expect(renewed.expirationDate?.toISOString().slice(0, 10)).toBe("2027-02-28");
    expect(renewed.hermesItemId).toBe(77);
    expect(renewed.externalSource).toBe("hermes");
    expect(renewed.reminderMode).toBe("global");
    const activity = await prisma.activityEvent.findFirstOrThrow({ where: { type: "subscription.updated" } });
    expect(activity.metadata).toMatchObject({ from: "2026-12-28", to: "2027-02-28", source: "vm-control" });

    await expect(renewSubscription(row.id, "2027-03-01", user.id, row.updatedAt.toISOString())).rejects.toThrow(
      /Refresh and try again/,
    );
    const stored = await prisma.subscription.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.expirationDate?.toISOString().slice(0, 10)).toBe("2027-02-28");

    await expect(renewSubscription(row.id, "tomorrow", null, stored.updatedAt.toISOString())).rejects.toThrow(
      /YYYY-MM-DD/,
    );
    const afterFailure = await prisma.subscription.findUniqueOrThrow({ where: { id: row.id } });
    expect(afterFailure.expirationDate?.toISOString().slice(0, 10)).toBe("2027-02-28");
  });

  it("links an existing server without creating another one", async () => {
    const xeon = await prisma.server.create({ data: { name: "xeon" } });
    const other = await prisma.server.create({ data: { name: "other" } });
    const row = await prisma.subscription.create({
      data: { displayName: "shelf", category: "SERVER", status: "ACTIVE" },
    });
    const taken = await prisma.subscription.create({
      data: { displayName: "taken", category: "SERVER", status: "ACTIVE", serverId: other.id },
    });
    const linked = await linkSubscriptionServer(row.id, xeon.id, null, row.updatedAt.toISOString());
    expect(linked.serverId).toBe(xeon.id);
    expect(await prisma.server.count()).toBe(2);
    expect(await prisma.subscription.count()).toBe(2);
    await expect(
      linkSubscriptionServer(row.id, other.id, null, linked.updatedAt.toISOString()),
    ).rejects.toThrow(/already linked/);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: taken.id } })).serverId).toBe(other.id);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: row.id } })).serverId).toBe(xeon.id);
  });

  it("keeps Hermes identity when a subscription edit associates a server", async () => {
    const xeon = await prisma.server.create({ data: { name: "xeon" } });
    const row = await prisma.subscription.create({
      data: {
        displayName: "shelf",
        category: "SERVER",
        status: "ACTIVE",
        externalSource: "hermes",
        hermesItemId: 9,
        reminderMode: "global",
        price: "12.50",
      },
    });
    const updated = await updateSubscription(
      row.id,
      {
        displayName: "shelf",
        category: "SERVER",
        status: "ACTIVE",
        expirationDate: null,
        reminderMode: "global",
        serverId: xeon.id,
      },
      null,
      row.updatedAt.toISOString(),
    );
    expect(updated.serverId).toBe(xeon.id);
    expect(updated.hermesItemId).toBe(9);
    expect(updated.externalSource).toBe("hermes");
    expect(updated.price?.toString()).toBe("12.5");
    await expect(
      updateSubscription(
        row.id,
        {
          displayName: "shelf",
          category: "DOLPHIN",
          status: "ACTIVE",
          reminderMode: "global",
          serverId: xeon.id,
        },
        null,
        updated.updatedAt.toISOString(),
      ),
    ).rejects.toThrow(/Only a server subscription/);
  });

  it("hides server names in privacy mode", async () => {
    const data = await loadDashboard(now);
    data.servers = [
      {
        ...blankServer(),
        name: "xeon",
      },
    ];
    data.inventoryServers = [{ id: "server-1", name: "xeon" }];
    const hidden = redactDashboard(data, true);
    expect(hidden.servers[0].name).not.toBe("xeon");
    expect(hidden.servers[0].name.startsWith("Hidden ")).toBe(true);
    expect(hidden.inventoryServers[0].name).toBe(hidden.servers[0].name);
    expect(redactDashboard(data, false).servers[0].name).toBe("xeon");
  });
});

describe("server date labels", () => {
  it("uses singular, plural, expired, and unknown labels", () => {
    expect(serverDaysLabel(null)).toBe("No expiration date");
    expect(serverDaysLabel(-2)).toBe("Expired");
    expect(serverDaysLabel(0)).toBe("Today");
    expect(serverDaysLabel(1)).toBe("1 day left");
    expect(serverDaysLabel(11)).toBe("11 days left");
    expect(serverUrgency(11)).toBe("calm");
    expect(serverUrgency(7)).toBe("soon");
    expect(serverUrgency(3)).toBe("soon");
    expect(serverUrgency(2)).toBe("urgent");
    expect(serverUrgency(-1)).toBe("expired");
    expect(suggestedRenewalDate("2026-12-28", "2026-12-17")).toBe("2027-01-28");
    expect(suggestedRenewalDate("2026-01-31", "2026-01-01")).toBe("2026-02-28");
  });
});

function blankServer() {
  return {
    id: "sub-1",
    name: "xeon",
    dateLabel: "No expiration date",
    expirationDate: null,
    days: null,
    daysLabel: "No expiration date",
    urgency: "unknown" as const,
    subscriptionId: "sub-1",
    updatedAt: now.toISOString(),
    inventoryServerId: null,
    vmCount: null,
    vmLabel: null,
    href: null,
  };
}
