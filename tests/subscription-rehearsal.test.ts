/**
 * Rehearsal planner. The database section uses vmcontrol_test only.
 * Reports must not contain fixture names.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { applyPlannedImports, readInventory } from "../src/lib/services/subscription-rehearsal-apply";
import {
  assertRehearsalDatabase,
  assertRehearsalSqlite,
  planSubscriptionImport,
  resolveImportSqlite,
  readHermesItems,
  type HermesRehearsalItem,
} from "../src/lib/services/subscription-rehearsal";

const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!url || !url.includes("vmcontrol_test")) {
  throw new Error("Refusing to run without a vmcontrol_test database URL");
}

const prisma = new PrismaClient({ datasources: { db: { url } } });
const SECRET = "Customer Must Not Print";
const SECRET_IP = "203.0.113.44";

function item(overrides: Partial<HermesRehearsalItem> & Pick<HermesRehearsalItem, "id" | "itemType">): HermesRehearsalItem {
  return {
    displayName: `row-${overrides.id}`,
    expirationDate: "2026-12-20",
    status: "active",
    notes: null,
    reminderMode: "global",
    externalSource: null,
    externalId: null,
    ...overrides,
  };
}

describe("rehearsal guards", () => {
  it("refuses production database targets", () => {
    expect(() => assertRehearsalDatabase("postgresql://u:p@db:5432/vmcontrol")).toThrow(/Refusing/);
    expect(() =>
      assertRehearsalDatabase("postgresql://vmcontrol:vmcontrol@127.0.0.1:5434/vmcontrol_test"),
    ).toThrow(/Refusing/);
    expect(() => assertRehearsalDatabase("postgresql://u:p@127.0.0.1:5432/vmcontrol")).toThrow(
      /Refusing/,
    );
    expect(() =>
      assertRehearsalDatabase("postgresql://u:p@rehearsal-pg:5432/vmcontrol_rehearsal"),
    ).not.toThrow();
    expect(() => assertRehearsalSqlite("/var/lib/hermes-relay/hermes.db")).toThrow(
      /production Hermes database/,
    );
    expect(() => assertRehearsalSqlite("/tmp/hermes.db")).toThrow(/outside the rehearsal/);
    const copy = path.join(os.tmpdir(), `hermes-import-${process.pid}.db`);
    fs.writeFileSync(copy, "");
    expect(() => resolveImportSqlite(copy)).toThrow(/outside the rehearsal/);
    expect(resolveImportSqlite(copy, true)).toBe(fs.realpathSync(copy));
    fs.unlinkSync(copy);
  });

  it("runs the plain Node bundle without tsx", () => {
    const check = spawnSync("node", ["scripts/build-importer.mjs", "--check"], { encoding: "utf8" });
    expect(check.status).toBe(0);
    const refused = spawnSync("node", ["scripts/importer/assert-rehearsal-database.mjs"], {
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/vmcontrol" },
    });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toMatch(/Refusing/);
  });
});

describe("subscription rehearsal plan", () => {
  it("accounts for the production-shaped inventory without copying names into the report", () => {
    const proxyIds = Array.from({ length: 28 }, (_, index) => `proxy-${index}`);
    const draftIds = ["draft-1"];
    const items: HermesRehearsalItem[] = [];
    let id = 1;
    for (let index = 0; index < 17; index += 1) {
      items.push(
        item({
          id: id++,
          itemType: "proxy",
          status: "active",
          externalSource: "vm-control",
          externalId: proxyIds[index],
          displayName: `proxy-${index}`,
        }),
      );
    }
    items.push(
      item({
        id: id++,
        itemType: "proxy",
        status: "active",
        externalSource: "vm-control",
        externalId: draftIds[0],
        displayName: "draft-proxy",
      }),
    );
    for (let index = 0; index < 11; index += 1) {
      items.push(
        item({
          id: id++,
          itemType: "proxy",
          status: "archived",
          externalSource: "vm-control",
          externalId: proxyIds[17 + index],
        }),
      );
    }
    for (let index = 0; index < 32; index += 1) {
      items.push(
        item({
          id: id++,
          itemType: "proxy",
          status: "archived",
          displayName: index < 2 ? "shared-archived-proxy" : `archived-proxy-${index}`,
          notes: SECRET_IP,
        }),
      );
    }
    for (let index = 0; index < 10; index += 1) {
      items.push(item({ id: id++, itemType: "device", displayName: index < 2 ? "shared-device" : `device-${index}`, status: index === 1 ? "archived" : "active" }));
    }
    for (let index = 0; index < 11; index += 1) {
      items.push(item({ id: id++, itemType: "domain" }));
    }
    items.push(item({ id: id++, itemType: "server", displayName: "Secret Server One" }));
    items.push(item({ id: id++, itemType: "server", displayName: "Secret Server Two" }));
    items.push(item({ id: id++, itemType: "subscription", displayName: SECRET, expirationDate: null }));
    items.push(item({ id: id++, itemType: "other" }));

    const { plan, imports } = planSubscriptionImport({
      items,
      inventoryProxyIds: proxyIds,
      draftIds,
    });

    expect(items).toHaveLength(86);
    expect(plan.activeNonProxy).toBe(24);
    expect(plan.linkedProxiesSkipped).toEqual({
      activeInventory: 17,
      activeDraft: 1,
      archivedInventory: 11,
      other: 0,
      missingTarget: 0,
    });
    expect(plan.hermesOnlyProxyRecords).toEqual({ active: 0, paused: 0, archived: 32 });
    expect(plan.nonProxyImports).toEqual({ active: 24, paused: 0, archived: 1 });
    expect(plan.importsByCategory).toEqual({
      SERVER: 2,
      DOLPHIN: 0,
      DEVICE: 10,
      DOMAIN: 11,
      GENERIC: 1,
      OTHER: 1,
      PROXY_RECORD: 32,
    });
    expect(plan.importCount).toBe(57);
    expect(plan.duplicateNameGroups).toBe(2);
    expect(plan.duplicateNameGroupsWithMultipleActive).toBe(0);
    expect(plan.importsByCategory.SERVER).toBe(2);
    expect(plan.importsByCategory.DOLPHIN).toBe(0);
    expect(plan.blockers).toEqual([]);
    expect(imports.every((row) => row.category !== "DOLPHIN")).toBe(true);
    expect(imports.some((row) => row.hermesItemId === 1)).toBe(false);
    const encoded = JSON.stringify(plan);
    expect(encoded).not.toContain(SECRET);
    expect(encoded).not.toContain(SECRET_IP);
    expect(encoded).not.toContain("Secret Server");
  });

  it("reads a rehearsal sqlite copy and does not open the production path", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rehearsal-"));
    const rehearsal = path.join(dir, "rehearsal");
    fs.mkdirSync(rehearsal);
    const file = path.join(rehearsal, "hermes.db");
    const specifier = "node:sqlite";
    const loaded = createRequire(import.meta.url)(specifier) as {
      DatabaseSync: new (file: string) => {
        exec(sql: string): void;
        prepare(sql: string): { run(...args: unknown[]): void };
        close(): void;
      };
    };
    const db = new loaded.DatabaseSync(file);
    db.exec(
      "CREATE TABLE expiration_items (id INTEGER, item_type TEXT, display_name TEXT, expiration_date TEXT, status TEXT, notes TEXT, reminder_mode TEXT, external_source TEXT, external_id TEXT)",
    );
    db.exec("CREATE TABLE sent_reminders (id INTEGER)");
    db.prepare(
      "INSERT INTO expiration_items (id, item_type, display_name, expiration_date, status) VALUES (?, ?, ?, ?, ?)",
    ).run(1, "device", SECRET, null, "active");
    db.close();
    const items = readHermesItems(file);
    expect(items).toHaveLength(1);
    expect(items[0]?.itemType).toBe("device");
    const outside = path.join(os.tmpdir(), "hermes.db");
    fs.writeFileSync(outside, "");
    expect(() => assertRehearsalSqlite(outside)).toThrow(/outside the rehearsal/);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  });
});

describe("rehearsal apply", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });
  beforeEach(async () => {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "Subscription", "ActivityEvent", "DolphinProxyAssignment", "ProxyAssignment",
        "Proxy", "HermesProxyDraft", "DolphinAccount", "Machine", "Server",
        "Session", "User", "AppSettings"
      RESTART IDENTITY CASCADE;
    `);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("imports unlinked rows once and leaves inventory links empty", async () => {
    const dolphin = await prisma.dolphinAccount.create({
      data: { accountName: SECRET, walletAddress: "wallet" },
    });
    const proxy = await prisma.proxy.create({
      data: {
        ip: SECRET_IP,
        provider: "North",
        kind: "VM",
        purchaseSourceDolphinId: dolphin.id,
        renewalDate: new Date("2026-12-16T00:00:00.000Z"),
        availability: "ASSIGNED",
        billingStatus: "ACTIVE",
        reminderName: SECRET,
      },
    });
    const draft = await prisma.hermesProxyDraft.create({
      data: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", reminderName: SECRET },
    });
    await prisma.server.create({ data: { name: "Secret Server" } });
    const items: HermesRehearsalItem[] = [
      item({
        id: 1,
        itemType: "proxy",
        externalSource: "vm-control",
        externalId: proxy.id,
        displayName: SECRET,
      }),
      item({
        id: 2,
        itemType: "proxy",
        externalSource: "vm-control",
        externalId: draft.id,
        displayName: SECRET,
      }),
      item({ id: 3, itemType: "proxy", status: "archived", displayName: "archived-only" }),
      item({ id: 4, itemType: "device", displayName: SECRET }),
      item({ id: 5, itemType: "server", displayName: "Secret Server" }),
    ];
    const inventory = await readInventory(prisma);
    expect(inventory.counts).toMatchObject({ proxies: 1, drafts: 1 });
    const planned = planSubscriptionImport({
      items,
      inventoryProxyIds: inventory.proxyIds,
      draftIds: inventory.draftIds,
    });
    expect(JSON.stringify(planned.plan)).not.toContain(SECRET);
    expect(JSON.stringify(planned.plan)).not.toContain(SECRET_IP);
    expect(planned.imports).toHaveLength(3);

    const first = await applyPlannedImports(planned.imports);
    const second = await applyPlannedImports(planned.imports);
    expect(first.outcomes).toEqual({ created: 3, "already-linked": 0, conflict: 0, invalid: 0 });
    expect(second.outcomes).toEqual({ created: 0, "already-linked": 3, conflict: 0, invalid: 0 });
    expect(first.failures).toEqual({});
    expect(await prisma.subscription.count()).toBe(3);
    expect(await prisma.subscription.count({ where: { serverId: { not: null } } })).toBe(0);
    expect(await prisma.subscription.count({ where: { dolphinAccountId: { not: null } } })).toBe(0);
    expect(await prisma.proxy.count()).toBe(1);
    expect(await prisma.hermesProxyDraft.count()).toBe(1);
    expect(await prisma.activityEvent.count()).toBe(0);
  });
});
