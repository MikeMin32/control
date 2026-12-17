/**
 * Central subscriptions, import, and dashboard counts.
 * Uses the isolated vmcontrol_test database only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { importHermesRow } from "../src/lib/services/subscriptions";
import { loadDashboard } from "../src/lib/dashboard";
import { GET, POST } from "../src/app/api/integrations/hermes/subscriptions/route";
import { PATCH } from "../src/app/api/integrations/hermes/subscriptions/[id]/route";

const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!url || !url.includes("vmcontrol_test")) {
  throw new Error("Refusing to run without a vmcontrol_test database URL");
}

const prisma = new PrismaClient({ datasources: { db: { url } } });
const TOKEN = "hermes-sync-test-token";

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

function request(method: string, body?: unknown, token = TOKEN) {
  return new Request("http://127.0.0.1/api/integrations/hermes/subscriptions", {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("central subscriptions", () => {
  beforeAll(async () => {
    process.env.HERMES_SYNC_TOKEN = TOKEN;
    await prisma.$connect();
  });
  beforeEach(reset);
  afterAll(async () => {
    delete process.env.HERMES_SYNC_TOKEN;
    await prisma.$disconnect();
  });

  it("imports a Hermes row once and preserves an unknown date", async () => {
    const first = await importHermesRow({
      hermesItemId: 4,
      displayName: "Shelf",
      category: "SERVER",
      expirationDate: null,
      status: "ACTIVE",
    });
    const second = await importHermesRow({
      hermesItemId: 4,
      displayName: "Shelf",
      category: "SERVER",
      expirationDate: null,
      status: "ACTIVE",
    });
    expect(first.outcome).toBe("created");
    expect(second.outcome).toBe("already-linked");
    expect(await prisma.subscription.count()).toBe(1);
    const row = await prisma.subscription.findFirstOrThrow();
    expect(row.expirationDate).toBeNull();
  });

  it("reports a conflict and keeps the stored row", async () => {
    await importHermesRow({
      hermesItemId: 8,
      displayName: "Mail",
      category: "DOMAIN",
      expirationDate: "2026-12-20",
      status: "ACTIVE",
    });
    const conflict = await importHermesRow({
      hermesItemId: 8,
      displayName: "Mail",
      category: "DOMAIN",
      expirationDate: "2027-01-01",
      status: "ACTIVE",
    });
    expect(conflict.outcome).toBe("conflict");
    const row = await prisma.subscription.findFirstOrThrow();
    expect(row.expirationDate?.toISOString().slice(0, 10)).toBe("2026-12-20");
  });

  it("does not duplicate an already synchronized proxy", async () => {
    const dolphin = await prisma.dolphinAccount.create({
      data: { accountName: "Team", walletAddress: "wallet" },
    });
    await prisma.proxy.create({
      data: {
        ip: "203.0.113.10",
        provider: "North",
        kind: "VM",
        purchaseSourceDolphinId: dolphin.id,
        renewalDate: new Date("2026-12-16T00:00:00.000Z"),
        availability: "AVAILABLE",
        billingStatus: "ACTIVE",
        reminderName: "DE 04",
      },
    });
    const data = await loadDashboard(new Date("2026-12-16T10:00:00.000Z"));
    expect(data.proxies.available).toBe(1);
    expect(data.renewals.total).toBe(1);
    expect(data.renewals.items[0]?.label).toBe("Today");
    expect(await prisma.subscription.count()).toBe(0);
  });

  it("shows server and dolphin subscriptions without inventory links", async () => {
    const server = await prisma.server.create({ data: { name: "Inventory Xeon" } });
    await prisma.machine.create({
      data: { vmid: 101, displayName: "web", serverId: server.id, lifecycleStatus: "ACTIVE" },
    });
    await prisma.dolphinAccount.create({
      data: { accountName: "Inventory Dolphin", walletAddress: "wallet" },
    });
    await prisma.subscription.create({
      data: {
        displayName: "Shelf",
        category: "SERVER",
        expirationDate: new Date("2026-12-20T00:00:00.000Z"),
      },
    });
    await prisma.subscription.create({
      data: {
        displayName: "Same name",
        category: "DOMAIN",
        expirationDate: new Date("2026-12-21T00:00:00.000Z"),
      },
    });
    await prisma.subscription.create({
      data: {
        displayName: "Same name",
        category: "DOLPHIN",
        planName: "Team",
        billingCycle: "Monthly",
        expirationDate: new Date("2026-12-18T00:00:00.000Z"),
      },
    });
    const data = await loadDashboard(new Date("2026-12-16T10:00:00.000Z"));
    expect(data.vms).toEqual({ total: 1, active: 1, other: 0 });
    expect(data.dolphin).toEqual({ total: 1, linked: 0, unlinked: 1 });
    expect(data.servers.map((row) => row.name)).toEqual(["Shelf"]);
    expect(data.dolphins[0]).toMatchObject({ name: "Same name", plan: "Team", cycle: "Monthly" });
    expect(data.renewals.items.map((item) => item.kind)).toEqual(["dolphin", "server", "subscription"]);
    expect(await prisma.subscription.count({ where: { serverId: { not: null } } })).toBe(0);
    expect(await prisma.subscription.count({ where: { dolphinAccountId: { not: null } } })).toBe(0);
  });

  it("imports identical names as separate subscriptions and repeats cleanly", async () => {
    const first = await importHermesRow({
      hermesItemId: 21,
      displayName: "Same",
      category: "DEVICE",
      expirationDate: "2026-12-20",
      status: "ACTIVE",
    });
    const second = await importHermesRow({
      hermesItemId: 22,
      displayName: "Same",
      category: "DOMAIN",
      expirationDate: null,
      status: "ARCHIVED",
    });
    const repeated = await importHermesRow({
      hermesItemId: 22,
      displayName: "Same",
      category: "DOMAIN",
      expirationDate: null,
      status: "ARCHIVED",
    });
    expect(first.outcome).toBe("created");
    expect(second.outcome).toBe("created");
    expect(repeated.outcome).toBe("already-linked");
    expect(await prisma.subscription.count()).toBe(2);
    expect(await prisma.subscription.count({ where: { serverId: { not: null } } })).toBe(0);
  });

  it("creates from Telegram idempotently and rejects a stale update", async () => {
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const body = {
      id,
      displayName: "Mail",
      category: "DOMAIN",
      expirationDate: "2026-12-20",
    };
    const created = await POST(request("POST", body));
    const again = await POST(request("POST", body));
    expect(created.status).toBe(201);
    expect(again.status).toBe(201);
    expect(await prisma.subscription.count()).toBe(1);
    const listed = await GET(request("GET"));
    const rows = await listed.json();
    const stale = await PATCH(request("PATCH", { expirationDate: "2027-01-01", updatedAt: "2000-01-01T00:00:00.000Z" }), {
      params: Promise.resolve({ id }),
    });
    expect(stale.status).toBe(409);
    const current = await prisma.subscription.findUniqueOrThrow({ where: { id } });
    expect(current.expirationDate?.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(rows[0].id).toBe(id);
  });
});
