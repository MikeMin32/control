var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/lib/db.ts
var db_exports = {};
__export(db_exports, {
  prisma: () => prisma
});
import { PrismaClient } from "@prisma/client";
var globalForPrisma, prisma;
var init_db = __esm({
  "src/lib/db.ts"() {
    "use strict";
    globalForPrisma = globalThis;
    prisma = globalForPrisma.prisma ?? new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"]
    });
    if (process.env.NODE_ENV !== "production") {
      globalForPrisma.prisma = prisma;
    }
  }
});

// src/lib/errors.ts
var AppError;
var init_errors = __esm({
  "src/lib/errors.ts"() {
    "use strict";
    AppError = class extends Error {
      constructor(message, code = "APP_ERROR", status = 400) {
        super(message);
        this.code = code;
        this.status = status;
        this.name = "AppError";
      }
    };
  }
});

// src/lib/activity.ts
var init_activity = __esm({
  "src/lib/activity.ts"() {
    "use strict";
  }
});

// src/lib/services/reminder-name.ts
var init_reminder_name = __esm({
  "src/lib/services/reminder-name.ts"() {
    "use strict";
    init_errors();
  }
});

// src/lib/utils.ts
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
function formatCalendarDate(value) {
  if (!value) return "\u2014";
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  const y = value.getUTCFullYear();
  const m = String(value.getUTCMonth() + 1).padStart(2, "0");
  const d = String(value.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
var init_utils = __esm({
  "src/lib/utils.ts"() {
    "use strict";
  }
});

// src/lib/services/proxies.ts
import {
  ProxyAvailability,
  ProxyKind
} from "@prisma/client";
function parseRenewalDate(value) {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new AppError(
      "Renewal date must be YYYY-MM-DD or null",
      "INVALID_DATE",
      400
    );
  }
  const match = RENEWAL_DATE_RE.exec(value);
  if (!match) {
    throw new AppError(
      "Renewal date must be YYYY-MM-DD or null",
      "INVALID_DATE",
      400
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100) {
    throw new AppError(
      "Renewal date must be YYYY-MM-DD or null",
      "INVALID_DATE",
      400
    );
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new AppError(
      "Renewal date must be YYYY-MM-DD or null",
      "INVALID_DATE",
      400
    );
  }
  return parsed;
}
var RENEWAL_DATE_RE;
var init_proxies = __esm({
  "src/lib/services/proxies.ts"() {
    "use strict";
    init_db();
    init_reminder_name();
    init_errors();
    init_activity();
    init_utils();
    RENEWAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  }
});

// src/lib/services/subscriptions.ts
import {
  Prisma
} from "@prisma/client";
function cleanName(value) {
  const name = value.trim();
  if (!name || name.length > 120) {
    throw new AppError("Name must be 1\u2013120 characters.");
  }
  return name;
}
function reminderMode(value) {
  const mode = value ?? "global";
  if (!REMINDER_MODES2.has(mode)) throw new AppError("Unknown reminder mode.");
  return mode;
}
async function importHermesRow(row) {
  if (!Number.isInteger(row.hermesItemId) || row.hermesItemId <= 0) {
    return { outcome: "invalid", reason: "Missing Hermes id" };
  }
  let name = "";
  try {
    name = cleanName(row.displayName);
  } catch (err) {
    return { outcome: "invalid", reason: err instanceof Error ? err.message : "Invalid name" };
  }
  let date;
  try {
    date = parseRenewalDate(row.expirationDate);
  } catch (err) {
    return { outcome: "invalid", reason: err instanceof Error ? err.message : "Invalid date" };
  }
  const existing = await prisma.subscription.findFirst({
    where: { externalSource: "hermes", hermesItemId: row.hermesItemId }
  });
  if (existing) {
    const stored = existing.expirationDate ? formatCalendarDate(existing.expirationDate) : null;
    const incoming = date ? formatCalendarDate(date) : null;
    if (existing.displayName !== name || stored !== incoming || existing.status !== row.status) {
      return {
        outcome: "conflict",
        id: existing.id,
        reason: "Stored subscription differs. Both versions were kept; nothing was overwritten."
      };
    }
    return { outcome: "already-linked", id: existing.id };
  }
  const created = await prisma.subscription.create({
    data: {
      displayName: name,
      category: row.category,
      status: row.status,
      expirationDate: date,
      notes: row.notes?.trim() || null,
      provider: row.provider?.trim() || null,
      planName: row.planName?.trim() || null,
      reminderMode: reminderMode(row.reminderMode),
      externalSource: "hermes",
      hermesItemId: row.hermesItemId,
      archivedAt: row.status === "ARCHIVED" ? /* @__PURE__ */ new Date() : null
    }
  });
  return { outcome: "created", id: created.id };
}
var REMINDER_MODES2;
var init_subscriptions = __esm({
  "src/lib/services/subscriptions.ts"() {
    "use strict";
    init_db();
    init_errors();
    init_activity();
    init_proxies();
    init_utils();
    REMINDER_MODES2 = /* @__PURE__ */ new Set(["global", "custom", "none"]);
  }
});

// src/lib/services/subscription-rehearsal-apply.ts
var subscription_rehearsal_apply_exports = {};
__export(subscription_rehearsal_apply_exports, {
  applyPlannedImports: () => applyPlannedImports,
  readInventory: () => readInventory
});
import { Prisma as Prisma2 } from "@prisma/client";
async function readInventory(db) {
  const [proxies, drafts, activityEvents] = await Promise.all([
    db.proxy.findMany({ select: { id: true } }),
    db.hermesProxyDraft.findMany({ select: { id: true } }),
    db.activityEvent.count()
  ]);
  return {
    proxyIds: proxies.map((row) => row.id),
    draftIds: drafts.map((row) => row.id),
    counts: { proxies: proxies.length, drafts: drafts.length, activityEvents }
  };
}
function failureCode(err) {
  if (err instanceof Prisma2.PrismaClientKnownRequestError) return err.code;
  if (err instanceof Prisma2.PrismaClientValidationError) return "validation";
  return "unexpected";
}
async function applyPlannedImports(rows) {
  const outcomes = { created: 0, "already-linked": 0, conflict: 0, invalid: 0 };
  const failures = {};
  for (const row of rows) {
    try {
      const result = await importHermesRow(row);
      outcomes[result.outcome] += 1;
    } catch (err) {
      const code = failureCode(err);
      failures[code] = (failures[code] ?? 0) + 1;
    }
  }
  return { outcomes, failures };
}
var init_subscription_rehearsal_apply = __esm({
  "src/lib/services/subscription-rehearsal-apply.ts"() {
    "use strict";
    init_subscriptions();
  }
});

// scripts/rehearse-subscription-import.ts
import { execFileSync } from "node:child_process";
import path2 from "node:path";
import { fileURLToPath } from "node:url";

// src/lib/services/subscription-rehearsal.ts
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
var require2 = createRequire(import.meta.url);
var PRODUCTION_SQLITE = "/var/lib/hermes-relay/hermes.db";
var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
var REMINDER_MODES = /* @__PURE__ */ new Set(["global", "custom", "none"]);
var CATEGORIES = [
  "SERVER",
  "DOLPHIN",
  "DEVICE",
  "DOMAIN",
  "GENERIC",
  "OTHER",
  "PROXY_RECORD"
];
var CATEGORY_BY_TYPE = {
  server: "SERVER",
  device: "DEVICE",
  domain: "DOMAIN",
  subscription: "GENERIC",
  other: "OTHER",
  proxy: "PROXY_RECORD"
};
var STATUS_BY_HERMES = {
  active: "ACTIVE",
  paused: "PAUSED",
  archived: "ARCHIVED"
};
function assertRehearsalDatabase(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Refusing an unreadable database URL");
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error("Refusing a non-PostgreSQL database URL");
  }
  const host = parsed.hostname;
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "rehearsal-pg") {
    throw new Error("Refusing a database host outside the rehearsal");
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!name.includes("rehearsal") || name === "vmcontrol" || name === "postgres") {
    throw new Error("Refusing a database name outside the rehearsal");
  }
}
function resolveImportSqlite(filePath, production = false) {
  if (!production) return assertRehearsalSqlite(filePath);
  if (!path.isAbsolute(filePath)) {
    throw new Error("Refusing a relative Hermes database path");
  }
  const lexical = path.resolve(filePath);
  if (!fs.existsSync(lexical)) {
    throw new Error("Hermes database does not exist");
  }
  return fs.realpathSync(lexical);
}
function assertRehearsalSqlite(filePath) {
  if (!path.isAbsolute(filePath)) {
    throw new Error("Refusing a relative Hermes database path");
  }
  const lexical = path.resolve(filePath);
  if (lexical === PRODUCTION_SQLITE) {
    throw new Error("Refusing the production Hermes database");
  }
  if (!lexical.split(path.sep).includes("rehearsal")) {
    throw new Error("Refusing a database path outside the rehearsal directory");
  }
  if (!fs.existsSync(lexical)) {
    throw new Error("Rehearsal database copy does not exist");
  }
  const resolved = fs.realpathSync(lexical);
  if (resolved === PRODUCTION_SQLITE) {
    throw new Error("Refusing the production Hermes database");
  }
  if (!resolved.split(path.sep).includes("rehearsal")) {
    throw new Error("Refusing a database path outside the rehearsal directory");
  }
  return resolved;
}
function text(value) {
  if (value === null || value === void 0) return null;
  return String(value);
}
function validDate(value) {
  if (value === null) return true;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}
function normalize(value) {
  return value.trim().toLowerCase();
}
function openReadonly(filePath, production = false) {
  const resolved = resolveImportSqlite(filePath, production);
  const specifier = "node:sqlite";
  const loaded = require2(specifier);
  return new loaded.DatabaseSync(resolved, { readOnly: true });
}
function readHermesItems(filePath, production = false) {
  const db = openReadonly(filePath, production);
  try {
    const rows = db.prepare(
      `SELECT id, item_type, display_name, expiration_date, status, notes,
                reminder_mode, external_source, external_id
         FROM expiration_items
         ORDER BY id`
    ).all();
    return rows.map((row) => ({
      id: Number(row.id),
      itemType: text(row.item_type)?.trim().toLowerCase() ?? "",
      displayName: text(row.display_name) ?? "",
      expirationDate: text(row.expiration_date),
      status: text(row.status)?.trim().toLowerCase() ?? "",
      notes: text(row.notes),
      reminderMode: text(row.reminder_mode),
      externalSource: text(row.external_source),
      externalId: text(row.external_id)
    }));
  } finally {
    db.close();
  }
}
function readSqliteCounts(filePath, production = false) {
  const db = openReadonly(filePath, production);
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => String(row.name));
    if (!tables.includes("expiration_items") || !tables.includes("sent_reminders")) {
      throw new Error("Rehearsal copy is missing the expiration tables");
    }
    const items = db.prepare("SELECT COUNT(*) AS n FROM expiration_items").all()[0];
    const reminders = db.prepare("SELECT COUNT(*) AS n FROM sent_reminders").all()[0];
    return { expirationItems: Number(items?.n), sentReminders: Number(reminders?.n) };
  } finally {
    db.close();
  }
}
function planSubscriptionImport(input) {
  const proxies = new Set(input.inventoryProxyIds);
  const drafts = new Set(input.draftIds);
  const imports = [];
  const importsByCategory = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
  const linked = {
    activeInventory: 0,
    activeDraft: 0,
    archivedInventory: 0,
    other: 0,
    missingTarget: 0
  };
  const hermesOnly = { active: 0, paused: 0, archived: 0 };
  const nonProxy = { active: 0, paused: 0, archived: 0 };
  const invalid = { blankName: 0, unknownType: 0, badDate: 0, badStatus: 0 };
  let activeNonProxy = 0;
  let reminderModeDefaulted = 0;
  const seenIds = /* @__PURE__ */ new Set();
  let duplicateHermesIds = 0;
  const nameGroups = /* @__PURE__ */ new Map();
  for (const item of input.items) {
    if (seenIds.has(item.id)) duplicateHermesIds += 1;
    seenIds.add(item.id);
    const key = normalize(item.displayName);
    if (key) {
      const group = nameGroups.get(key) ?? { total: 0, active: 0 };
      group.total += 1;
      if (item.status === "active") group.active += 1;
      nameGroups.set(key, group);
    }
    if (item.itemType !== "proxy" && item.status === "active") activeNonProxy += 1;
    const linkedProxy = item.itemType === "proxy" && item.externalSource === "vm-control" && Boolean(item.externalId);
    if (linkedProxy) {
      const target = item.externalId ?? "";
      const knownProxy = proxies.has(target);
      const knownDraft = drafts.has(target);
      if (!knownProxy && !knownDraft) {
        linked.missingTarget += 1;
      } else if (item.status === "active" && knownProxy) {
        linked.activeInventory += 1;
      } else if (item.status === "active" && knownDraft) {
        linked.activeDraft += 1;
      } else if (item.status === "archived" && knownProxy) {
        linked.archivedInventory += 1;
      } else {
        linked.other += 1;
      }
      continue;
    }
    if (!item.displayName.trim() || item.displayName.trim().length > 120) {
      invalid.blankName += 1;
      continue;
    }
    const category = CATEGORY_BY_TYPE[item.itemType];
    if (!category) {
      invalid.unknownType += 1;
      continue;
    }
    const status = STATUS_BY_HERMES[item.status];
    if (!status) {
      invalid.badStatus += 1;
      continue;
    }
    if (!validDate(item.expirationDate)) {
      invalid.badDate += 1;
      continue;
    }
    let reminderMode2 = item.reminderMode ?? "global";
    if (!REMINDER_MODES.has(reminderMode2)) {
      reminderMode2 = "global";
      reminderModeDefaulted += 1;
    }
    if (category === "PROXY_RECORD") {
      if (status === "ACTIVE") hermesOnly.active += 1;
      else if (status === "PAUSED") hermesOnly.paused += 1;
      else hermesOnly.archived += 1;
    } else if (status === "ACTIVE") nonProxy.active += 1;
    else if (status === "PAUSED") nonProxy.paused += 1;
    else nonProxy.archived += 1;
    importsByCategory[category] += 1;
    imports.push({
      hermesItemId: item.id,
      displayName: item.displayName.trim(),
      category,
      expirationDate: item.expirationDate,
      status,
      notes: item.notes,
      reminderMode: reminderMode2
    });
  }
  let duplicateNameGroups = 0;
  let duplicateNameGroupsWithMultipleActive = 0;
  for (const group of nameGroups.values()) {
    if (group.total > 1) duplicateNameGroups += 1;
    if (group.active > 1) duplicateNameGroupsWithMultipleActive += 1;
  }
  const blockers = [];
  if (invalid.blankName || invalid.unknownType || invalid.badDate || invalid.badStatus) {
    blockers.push("invalid-rows");
  }
  if (linked.missingTarget) blockers.push("missing-link-target");
  if (duplicateHermesIds) blockers.push("duplicate-hermes-ids");
  return {
    plan: {
      activeNonProxy,
      linkedProxiesSkipped: linked,
      hermesOnlyProxyRecords: hermesOnly,
      nonProxyImports: nonProxy,
      importsByCategory,
      importCount: imports.length,
      invalid,
      reminderModeDefaulted,
      duplicateNameGroups,
      duplicateNameGroupsWithMultipleActive,
      duplicateHermesIds,
      blockers
    },
    imports
  };
}

// scripts/rehearse-subscription-import.ts
function repoRoot() {
  const here = path2.dirname(fileURLToPath(import.meta.url));
  return path2.basename(here) === "importer" ? path2.resolve(here, "../..") : path2.resolve(here, "..");
}
var ROOT = repoRoot();
function mark(step) {
  process.stderr.write(`importer: ${step}
`);
}
function commit() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return "unknown";
  }
}
function flag(name) {
  return process.argv.includes(name);
}
function option(name) {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : void 0;
  if (!value || value.startsWith("--")) {
    throw new Error(`Refusing to run without ${name}`);
  }
  return value;
}
async function fingerprint(db, kind) {
  const rows = kind === "proxy" ? await db.$queryRaw`
          SELECT md5(COALESCE(string_agg(
            id::text || ':' || COALESCE("renewalDate"::text, '') || ':' ||
            "availability"::text || ':' || "billingStatus"::text,
            '|' ORDER BY id
          ), '')) AS digest
          FROM "Proxy"
        ` : await db.$queryRaw`
          SELECT md5(COALESCE(string_agg(
            id::text || ':' || COALESCE("renewalDate"::text, '') || ':' ||
            COALESCE("reminderName", ''),
            '|' ORDER BY id
          ), '')) AS digest
          FROM "HermesProxyDraft"
        `;
  return rows[0]?.digest ?? "";
}
var connected;
async function main() {
  mark("start");
  const mode = flag("--apply") ? "apply" : flag("--dry-run") ? "dry-run" : "";
  if (!mode || flag("--apply") && flag("--dry-run")) {
    throw new Error("Refusing to run without exactly one of --dry-run or --apply");
  }
  const sqlitePath = option("--sqlite");
  const production = flag("--production");
  if (!production) assertRehearsalDatabase(process.env.DATABASE_URL ?? "");
  else if (!/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? "")) {
    throw new Error("Refusing an unreadable database URL");
  }
  const env = process.env;
  if (!env.NODE_ENV) env.NODE_ENV = "production";
  mark("sqlite");
  const sqliteBefore = readSqliteCounts(sqlitePath, production);
  const items = readHermesItems(sqlitePath, production);
  mark("postgres");
  const { prisma: prisma2 } = await Promise.resolve().then(() => (init_db(), db_exports));
  connected = prisma2;
  const { applyPlannedImports: applyPlannedImports2, readInventory: readInventory2 } = await Promise.resolve().then(() => (init_subscription_rehearsal_apply(), subscription_rehearsal_apply_exports));
  mark("inventory");
  const inventory = await readInventory2(prisma2);
  const planned = planSubscriptionImport({
    items,
    inventoryProxyIds: inventory.proxyIds,
    draftIds: inventory.draftIds
  });
  const proxyBefore = await fingerprint(prisma2, "proxy");
  const draftBefore = await fingerprint(prisma2, "draft");
  const activityBefore = inventory.counts.activityEvents;
  let outcomes = null;
  let failures = {};
  if (mode === "apply") {
    if (planned.plan.blockers.length > 0) {
      throw new Error("Refusing to apply because the plan has blockers");
    }
    const applied = await applyPlannedImports2(planned.imports);
    outcomes = applied.outcomes;
    failures = applied.failures;
  }
  const sqliteAfter = readSqliteCounts(sqlitePath, production);
  const after = await readInventory2(prisma2);
  const [subscriptions, subscriptionsWithServer, subscriptionsWithDolphin] = await Promise.all([
    prisma2.subscription.count(),
    prisma2.subscription.count({ where: { serverId: { not: null } } }),
    prisma2.subscription.count({ where: { dolphinAccountId: { not: null } } })
  ]);
  const proxyAfter = await fingerprint(prisma2, "proxy");
  const draftAfter = await fingerprint(prisma2, "draft");
  await prisma2.$disconnect();
  const printed = {
    mode,
    implementationCommit: commit(),
    hermes: sqliteAfter,
    inventory: {
      proxies: after.counts.proxies,
      drafts: after.counts.drafts
    },
    plan: planned.plan,
    outcomes,
    failures,
    subscriptions,
    subscriptionsWithServer,
    subscriptionsWithDolphin,
    activityEventsDelta: after.counts.activityEvents - activityBefore,
    proxiesUnchanged: proxyBefore === proxyAfter && after.counts.proxies === inventory.counts.proxies,
    draftsUnchanged: draftBefore === draftAfter && after.counts.drafts === inventory.counts.drafts,
    sqliteUnchanged: sqliteBefore.expirationItems === sqliteAfter.expirationItems && sqliteBefore.sentReminders === sqliteAfter.sentReminders
  };
  const encoded = JSON.stringify(printed);
  if (/"displayName"|"accountName"|"notes"|"externalId"|"ip"/.test(encoded)) {
    throw new Error("Refusing to print a report that contains record fields");
  }
  mark("report");
  console.log(JSON.stringify(printed, null, 2));
  if (!printed.proxiesUnchanged || !printed.draftsUnchanged || !printed.sqliteUnchanged || printed.subscriptionsWithServer !== 0 || printed.subscriptionsWithDolphin !== 0 || printed.activityEventsDelta !== 0 || Object.keys(failures).length > 0) {
    process.exitCode = 1;
  }
}
main().catch((err) => {
  const message = err instanceof Error ? err.message : "";
  if (message.startsWith("Refusing") || message.startsWith("Rehearsal")) {
    console.error(message);
  } else {
    console.error("Rehearsal failed before it could print a sanitized report");
  }
  process.exitCode = 1;
}).finally(async () => {
  mark("closing");
  await connected?.$disconnect().catch(() => void 0);
  mark("exit");
  process.exit(process.exitCode ?? 0);
});
