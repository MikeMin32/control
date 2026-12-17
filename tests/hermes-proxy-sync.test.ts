/**
 * Hermes server-to-server proxy API. Uses the isolated test database.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient, ProxyKind } from "@prisma/client";
import bcrypt from "bcryptjs";
import { middleware } from "../src/middleware";
import { NextRequest } from "next/server";

const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!url || !url.includes("vmcontrol_test")) {
  throw new Error(
    "Refusing to run Hermes sync tests without a vmcontrol_test database URL",
  );
}

const prisma = new PrismaClient({ datasources: { db: { url } } });
const TOKEN = "hermes-sync-test-token";

async function reset() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "Subscription",
      "HermesProxyDraft",
      "ActivityEvent",
      "ClosureChecklistItem",
      "ClosureChecklist",
      "SetupChecklistItem",
      "SetupChecklist",
      "DolphinProxyAssignment",
      "ProxyAssignment",
      "Proxy",
      "MachineMigration",
      "DolphinAccount",
      "Machine",
      "Company",
      "Server",
      "ChecklistTemplateItem",
      "ChecklistTemplate",
      "Session",
      "LoginAttempt",
      "User",
      "AppSettings"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.appSettings.create({
    data: { id: 1, displayTimezone: "Europe/Kyiv" },
  });
}

async function actor() {
  return prisma.user.create({
    data: {
      email: `hermes-${Date.now()}@example.com`,
      passwordHash: await bcrypt.hash("test-password-xx", 4),
    },
  });
}

function authHeaders(token: string | null, extra?: Record<string, string>) {
  const headers = new Headers(extra);
  if (token !== null) headers.set("authorization", `Bearer ${token}`);
  return headers;
}

describe("Hermes proxy sync API", () => {
  beforeAll(async () => {
    process.env.HERMES_SYNC_TOKEN = TOKEN;
    await prisma.$connect();
  });

  beforeEach(async () => {
    process.env.HERMES_SYNC_TOKEN = TOKEN;
    await reset();
  });

  afterAll(async () => {
    delete process.env.HERMES_SYNC_TOKEN;
    await prisma.$disconnect();
  });

  it("lets the integration path through without a session cookie", () => {
    const res = middleware(
      new NextRequest("http://127.0.0.1:3001/api/integrations/hermes/proxies"),
    );
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).not.toBe(307);

    const login = middleware(
      new NextRequest("http://127.0.0.1:3001/machines"),
    );
    expect(login.status).toBe(307);
    expect(login.headers.get("location")).toContain("/login");
  });

  it("rejects a missing or wrong token even when Sec-Fetch-Site is absent or present", async () => {
    const { GET } = await import(
      "../src/app/api/integrations/hermes/proxies/route"
    );
    const url = "http://127.0.0.1:3001/api/integrations/hermes/proxies";

    const missing = await GET(new Request(url));
    expect(missing.status).toBe(401);

    const wrong = await GET(
      new Request(url, {
        headers: authHeaders("nope", { "sec-fetch-site": "cross-site" }),
      }),
    );
    expect(wrong.status).toBe(401);

    const cookieOnly = await GET(
      new Request(url, {
        headers: { cookie: "vmcontrol_session=not-a-session" },
      }),
    );
    expect(cookieOnly.status).toBe(401);

    delete process.env.HERMES_SYNC_TOKEN;
    const closed = await GET(
      new Request(url, { headers: authHeaders(TOKEN) }),
    );
    expect(closed.status).toBe(401);
    process.env.HERMES_SYNC_TOKEN = TOKEN;
  });

  it("lists VM proxies and updates only the renewal date", async () => {
    const { GET } = await import(
      "../src/app/api/integrations/hermes/proxies/route"
    );
    const { PATCH } = await import(
      "../src/app/api/integrations/hermes/proxies/[id]/route"
    );
    const { createProxy } = await import("../src/lib/services/proxies");
    const { createDolphinAccount } = await import("../src/lib/services/dolphin");
    const { createMachine } = await import("../src/lib/services/machines");
    const user = await actor();
    const dolphin = await createDolphinAccount(
      { accountName: "BuySrc" },
      user.id,
    );
    const server = await prisma.server.create({ data: { name: "pve1" } });
    const machine = await createMachine(
      {
        vmid: 101,
        serverId: server.id,
        company: "Acme",
        displayName: "web",
        internalIp: "10.0.0.8",
        lifecycleStatus: "ACTIVE",
      },
      user.id,
    );
    const assigned = await createProxy(
      {
        ip: "203.0.113.10",
        provider: "North",
        kind: ProxyKind.VM,
        purchaseSourceDolphinId: dolphin.id,
        country: "DE",
        renewalDate: "2026-08-01",
        monthlyCost: 15,
        notes: "desk",
      },
      user.id,
    );
    const { setProxyMachine } = await import("../src/lib/services/proxies");
    await setProxyMachine(assigned.id, machine.id, user.id);
    const open = await createProxy(
      {
        ip: "203.0.113.11",
        provider: "South",
        kind: ProxyKind.VM,
        purchaseSourceDolphinId: dolphin.id,
        renewalDate: null,
      },
      user.id,
    );
    const dolphinProxy = await createProxy(
      {
        ip: "203.0.113.12",
        provider: "DolphinCo",
        kind: ProxyKind.DOLPHIN,
        renewalDate: "2026-07-01",
      },
      user.id,
    );

    const retired = await prisma.proxy.create({
      data: { ip: "192.0.2.10", provider: "Old", kind: "VM", availability: "RETIRED" },
    });
    const cancelled = await prisma.proxy.create({
      data: { ip: "192.0.2.11", provider: "Old", kind: "VM", billingStatus: "CANCELLED" },
    });
    for (const { id } of [retired, cancelled]) {
      const denied = await PATCH(new Request("http://localhost/", {
        method: "PATCH", headers: authHeaders(TOKEN),
        body: JSON.stringify({ renewalDate: "2027-04-01" }),
      }), { params: Promise.resolve({ id }) });
      expect(denied.status).toBe(404);
    }

    const listRes = await GET(
      new Request("http://127.0.0.1:3001/api/integrations/hermes/proxies", {
        headers: authHeaders(TOKEN, { "sec-fetch-site": "cross-site" }),
      }),
    );
    expect(listRes.status).toBe(200);
    const listed = await listRes.json();
    expect(listed.map((row: { id: string }) => row.id).sort()).toEqual(
      [assigned.id, open.id].sort(),
    );
    const assignedRow = listed.find((row: { id: string }) => row.id === assigned.id);
    expect(assignedRow).toMatchObject({
      ip: "203.0.113.10",
      provider: "North",
      country: "DE",
      renewalDate: "2026-08-01",
      billingStatus: "ACTIVE",
      availability: "ASSIGNED",
      monthlyCost: 15,
      currency: "USD",
      notes: "desk",
      assignment: {
        machineId: machine.id,
        vmid: 101,
        displayName: "web",
        serverName: "pve1",
        company: "Acme",
        internalIp: "10.0.0.8",
      },
    });
    expect(typeof assignedRow.updatedAt).toBe("string");
    const openRow = listed.find((row: { id: string }) => row.id === open.id);
    expect(openRow.renewalDate).toBeNull();
    expect(openRow.assignment).toBeNull();

    const same = await PATCH(
      new Request(
        `http://127.0.0.1:3001/api/integrations/hermes/proxies/${assigned.id}`,
        {
          method: "PATCH",
          headers: authHeaders(TOKEN),
          body: JSON.stringify({ renewalDate: "2026-08-01" }),
        },
      ),
      { params: Promise.resolve({ id: assigned.id }) },
    );
    expect(same.status).toBe(200);
    expect(
      await prisma.activityEvent.count({
        where: { type: "proxy.renewal_updated" },
      }),
    ).toBe(0);

    const patched = await PATCH(
      new Request(
        `http://127.0.0.1:3001/api/integrations/hermes/proxies/${assigned.id}`,
        {
          method: "PATCH",
          headers: authHeaders(TOKEN),
          body: JSON.stringify({ renewalDate: "2026-09-15" }),
        },
      ),
      { params: Promise.resolve({ id: assigned.id }) },
    );
    expect(patched.status).toBe(200);
    const body = await patched.json();
    expect(body.renewalDate).toBe("2026-09-15");
    expect(body.billingStatus).toBe("ACTIVE");
    expect(body.availability).toBe("ASSIGNED");

    const stored = await prisma.proxy.findUniqueOrThrow({
      where: { id: assigned.id },
    });
    expect(stored.billingStatus).toBe("ACTIVE");
    expect(stored.availability).toBe("ASSIGNED");
    expect(stored.kind).toBe("VM");
    expect(stored.purchaseSourceDolphinId).toBe(dolphin.id);
    expect(stored.ip).toBe("203.0.113.10");

    const event = await prisma.activityEvent.findFirstOrThrow({
      where: { type: "proxy.renewal_updated" },
    });
    expect(event.message).toBe("Renewal date updated");
    expect(event.machineId).toBe(machine.id);
    expect(event.actorId).toBeNull();
    expect(event.metadata).toMatchObject({
      proxyId: assigned.id,
      from: "2026-08-01",
      to: "2026-09-15",
      note: "Renewed in Hermes",
    });

    const cleared = await PATCH(
      new Request(
        `http://127.0.0.1:3001/api/integrations/hermes/proxies/${open.id}`,
        {
          method: "PATCH",
          headers: authHeaders(TOKEN, { "sec-fetch-site": "same-origin" }),
          body: JSON.stringify({ renewalDate: "2026-10-01" }),
        },
      ),
      { params: Promise.resolve({ id: open.id }) },
    );
    expect(cleared.status).toBe(200);
    const unassignedEvent = await prisma.activityEvent.findFirstOrThrow({
      where: { type: "proxy.renewal_updated", machineId: null },
    });
    expect(unassignedEvent.metadata).toMatchObject({
      from: null,
      to: "2026-10-01",
      note: "Renewed in Hermes",
    });

    const invalid = await PATCH(
      new Request(
        `http://127.0.0.1:3001/api/integrations/hermes/proxies/${assigned.id}`,
        {
          method: "PATCH",
          headers: authHeaders(TOKEN),
          body: JSON.stringify({ renewalDate: "2026-02-31" }),
        },
      ),
      { params: Promise.resolve({ id: assigned.id }) },
    );
    expect(invalid.status).toBe(400);

    const extra = await PATCH(
      new Request(
        `http://127.0.0.1:3001/api/integrations/hermes/proxies/${assigned.id}`,
        {
          method: "PATCH",
          headers: authHeaders(TOKEN),
          body: JSON.stringify({
            renewalDate: "2026-11-01",
            billingStatus: "CANCELLED",
          }),
        },
      ),
      { params: Promise.resolve({ id: assigned.id }) },
    );
    expect(extra.status).toBe(400);
    expect(
      (await prisma.proxy.findUniqueOrThrow({ where: { id: assigned.id } }))
        .billingStatus,
    ).toBe("ACTIVE");

    const missingKind = await PATCH(
      new Request(
        `http://127.0.0.1:3001/api/integrations/hermes/proxies/${dolphinProxy.id}`,
        {
          method: "PATCH",
          headers: authHeaders(TOKEN),
          body: JSON.stringify({ renewalDate: "2026-12-01" }),
        },
      ),
      { params: Promise.resolve({ id: dolphinProxy.id }) },
    );
    expect(missingKind.status).toBe(404);
    expect(
      (await prisma.proxy.findUniqueOrThrow({ where: { id: dolphinProxy.id } }))
        .renewalDate,
    ).not.toBeNull();

    const missing = await PATCH(
      new Request(
        "http://127.0.0.1:3001/api/integrations/hermes/proxies/00000000-0000-4000-8000-000000000000",
        {
          method: "PATCH",
          headers: authHeaders(TOKEN),
          body: JSON.stringify({ renewalDate: null }),
        },
      ),
      {
        params: Promise.resolve({
          id: "00000000-0000-4000-8000-000000000000",
        }),
      },
    );
    expect(missing.status).toBe(404);
  });

  it("assigns a VM proxy with the overview rules and can edit the date", async () => {
    const { createProxy, setProxyMachine, updateProxyRenewalDate } =
      await import("../src/lib/services/proxies");
    const { createMachine } = await import("../src/lib/services/machines");
    const { createDolphinAccount } = await import("../src/lib/services/dolphin");
    const user = await actor();
    const dolphin = await createDolphinAccount({ accountName: "Buy" }, user.id);
    const server = await prisma.server.create({ data: { name: "pve1" } });
    const first = await createMachine(
      { vmid: 201, serverId: server.id, lifecycleStatus: "ACTIVE" },
      user.id,
    );
    const second = await createMachine(
      { vmid: 202, serverId: server.id, lifecycleStatus: "ACTIVE" },
      user.id,
    );
    const proxy = await createProxy(
      {
        ip: "203.0.113.20",
        provider: "North",
        kind: ProxyKind.VM,
        purchaseSourceDolphinId: dolphin.id,
        renewalDate: "2026-05-01",
      },
      user.id,
    );
    await setProxyMachine(proxy.id, first.id, user.id);
    await setProxyMachine(proxy.id, second.id, user.id);

    const open = await prisma.proxyAssignment.findMany({
      where: { proxyId: proxy.id, endedAt: null },
    });
    expect(open).toHaveLength(1);
    expect(open[0]?.machineId).toBe(second.id);
    const previous = await prisma.proxyAssignment.findFirst({
      where: { proxyId: proxy.id, machineId: first.id, endedAt: { not: null } },
    });
    expect(previous).not.toBeNull();

    await updateProxyRenewalDate(proxy.id, "2026-06-02", user.id);
    const event = await prisma.activityEvent.findFirstOrThrow({
      where: { type: "proxy.renewal_updated", machineId: second.id },
    });
    expect(event.metadata).toMatchObject({
      from: "2026-05-01",
      to: "2026-06-02",
    });
    expect(event.metadata).not.toMatchObject({ note: "Renewed in Hermes" });

    const dolphinProxy = await createProxy(
      { ip: "203.0.113.21", provider: "D", kind: ProxyKind.DOLPHIN },
      user.id,
    );
    await expect(
      setProxyMachine(dolphinProxy.id, first.id, user.id),
    ).rejects.toMatchObject({ code: "WRONG_PROXY_KIND" });
  });

  it("creates a private draft once, edits it and completes the same UUID", async () => {
    const { POST, GET } = await import("../src/app/api/integrations/hermes/proxies/route");
    const { PATCH } = await import("../src/app/api/integrations/hermes/proxies/[id]/route");
    const { createProxy } = await import("../src/lib/services/proxies");
    const { createDolphinAccount } = await import("../src/lib/services/dolphin");
    const user = await actor();
    const id = "77777777-1111-4111-8111-111111111111";
    const body = { id, reminderName: "VM 77", renewalDate: "2027-01-12" };
    const request = (method: string, data: unknown, token = TOKEN) =>
      new Request("http://localhost/", { method, headers: authHeaders(token), body: JSON.stringify(data) });
    expect((await POST(request("POST", body, "bad"))).status).toBe(401);
    for (const bad of [{ reminderName: "203.0.113.8" }, { ip: "203.0.113.10" },
      { renewalDate: "2026-02-30" }]) {
      expect((await POST(request("POST", { ...body, ...bad }))).status).toBe(400);
    }
    let createdAt: string | null = null;
    for (let i = 0; i < 2; i++) {
      const response = await POST(request("POST", body));
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ ...body, draft: true });
      const saved = await prisma.hermesProxyDraft.findUniqueOrThrow({ where: { id } });
      const stamp = saved.updatedAt.toISOString();
      if (createdAt === null) createdAt = stamp;
      else expect(stamp).toBe(createdAt);
    }
    expect(await prisma.hermesProxyDraft.count()).toBe(1);
    expect(await prisma.proxy.count()).toBe(0);
    const ctx = { params: Promise.resolve({ id }) };
    const before = await prisma.hermesProxyDraft.findUniqueOrThrow({ where: { id } });
    const patch = (data: unknown) => PATCH(request("PATCH", data), ctx);
    expect((await patch({ renewalDate: "2027-04-05" })).status).toBe(200);
    expect((await patch({ reminderName: "Work 77" })).status).toBe(200);
    const list = () => GET(new Request("http://localhost/", { headers: authHeaders(TOKEN) }))
      .then((r) => r.json());
    expect(await list()).toMatchObject([{ id, reminderName: "Work 77", renewalDate: "2027-04-05" }]);
    const source = await createDolphinAccount({ accountName: "source" }, user.id);
    const details = {
      draftId: id, ip: "192.0.2.1", provider: "Provider", reminderName: "Work 77",
      renewalDate: "2027-04-05", purchaseSourceDolphinId: source.id,
    };
    await expect(createProxy({ ...details, draftRevision: before.updatedAt.toISOString() },
      user.id)).rejects.toThrow("Draft changed");
    const draft = await prisma.hermesProxyDraft.findUniqueOrThrow({ where: { id } });
    const input = { ...details, draftRevision: draft.updatedAt.toISOString() };
    await expect(createProxy({ ...input, purchaseSourceDolphinId: null }, user.id)).rejects.toThrow();
    expect((await createProxy(input, user.id)).id).toBe(id);
    expect(await prisma.hermesProxyDraft.count()).toBe(0);
    expect((await POST(request("POST", body))).status).toBe(409);
    expect((await patch({ reminderName: "Final 77" })).status).toBe(200);
    expect(await list()).toMatchObject([{ id, reminderName: "Final 77", availability: "AVAILABLE" }]);
  });
});
