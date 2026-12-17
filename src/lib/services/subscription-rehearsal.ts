/**
 * Plans a Hermes subscription import and prints counts only.
 * Linked inventory proxies and drafts are skipped. Server and Dolphin
 * foreign keys are never proposed.
 */

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import type { ImportRow } from "./subscriptions";

type SqliteStatement = {
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
};

type SqliteDatabase = {
  prepare: (sql: string) => SqliteStatement;
  close: () => void;
};

const require = createRequire(import.meta.url);

const PRODUCTION_SQLITE = "/var/lib/hermes-relay/hermes.db";
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const REMINDER_MODES = new Set(["global", "custom", "none"]);
const CATEGORIES = [
  "SERVER",
  "DOLPHIN",
  "DEVICE",
  "DOMAIN",
  "GENERIC",
  "OTHER",
  "PROXY_RECORD",
] as const;

const CATEGORY_BY_TYPE = {
  server: "SERVER",
  device: "DEVICE",
  domain: "DOMAIN",
  subscription: "GENERIC",
  other: "OTHER",
  proxy: "PROXY_RECORD",
} as const;

const STATUS_BY_HERMES = {
  active: "ACTIVE",
  paused: "PAUSED",
  archived: "ARCHIVED",
} as const;

export type HermesRehearsalItem = {
  id: number;
  itemType: string;
  displayName: string;
  expirationDate: string | null;
  status: string;
  notes: string | null;
  reminderMode: string | null;
  externalSource: string | null;
  externalId: string | null;
};

export type DolphinFact = {
  accountName: string;
  retired: boolean;
  linkedToMachine: boolean;
  purchaseSource: boolean;
  currentConnection: boolean;
};

export type RehearsalPlan = {
  activeNonProxy: number;
  linkedProxiesSkipped: {
    activeInventory: number;
    activeDraft: number;
    archivedInventory: number;
    other: number;
    missingTarget: number;
  };
  hermesOnlyProxyRecords: { active: number; paused: number; archived: number };
  nonProxyImports: { active: number; paused: number; archived: number };
  importsByCategory: Record<(typeof CATEGORIES)[number], number>;
  importCount: number;
  invalid: { blankName: number; unknownType: number; badDate: number; badStatus: number };
  reminderModeDefaulted: number;
  duplicateNameGroups: number;
  duplicateNameGroupsWithMultipleActive: number;
  duplicateHermesIds: number;
  serverAssociations: {
    vmControlServers: number;
    hermesServerRows: number;
    uniqueNameMatches: number;
    ambiguousNameMatches: number;
    unmatchedHermesServers: number;
    linksWritten: 0;
  };
  dolphinNameMatches: { unique: number; ambiguous: number; linksWritten: 0 };
  blockers: string[];
};

export function assertRehearsalDatabase(url: string): void {
  let parsed: URL;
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

export function assertRehearsalSqlite(filePath: string): string {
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

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

function validDate(value: string | null): boolean {
  if (value === null) return true;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function nameMatchCounts(left: readonly string[], right: readonly string[]) {
  const groups = new Map<string, number>();
  for (const name of right) {
    const key = normalize(name);
    if (!key) continue;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  let unique = 0;
  let ambiguous = 0;
  let unmatched = 0;
  for (const name of left) {
    const count = groups.get(normalize(name)) ?? 0;
    if (count === 1) unique += 1;
    else if (count > 1) ambiguous += 1;
    else unmatched += 1;
  }
  return { unique, ambiguous, unmatched };
}

function openReadonly(filePath: string): SqliteDatabase {
  const resolved = assertRehearsalSqlite(filePath);
  const specifier = "node:sqlite";
  const loaded = require(specifier) as {
    DatabaseSync: new (file: string, options?: { readOnly?: boolean }) => SqliteDatabase;
  };
  return new loaded.DatabaseSync(resolved, { readOnly: true });
}

export function readHermesItems(filePath: string): HermesRehearsalItem[] {
  const db = openReadonly(filePath);
  try {
    const rows = db
      .prepare(
        `SELECT id, item_type, display_name, expiration_date, status, notes,
                reminder_mode, external_source, external_id
         FROM expiration_items
         ORDER BY id`,
      )
      .all();
    return rows.map((row) => ({
      id: Number(row.id),
      itemType: text(row.item_type)?.trim().toLowerCase() ?? "",
      displayName: text(row.display_name) ?? "",
      expirationDate: text(row.expiration_date),
      status: text(row.status)?.trim().toLowerCase() ?? "",
      notes: text(row.notes),
      reminderMode: text(row.reminder_mode),
      externalSource: text(row.external_source),
      externalId: text(row.external_id),
    }));
  } finally {
    db.close();
  }
}

export function readSqliteCounts(filePath: string): {
  expirationItems: number;
  sentReminders: number;
} {
  const db = openReadonly(filePath);
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row.name));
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

export function planSubscriptionImport(input: {
  items: readonly HermesRehearsalItem[];
  inventoryProxyIds: readonly string[];
  draftIds: readonly string[];
  serverNames: readonly string[];
  dolphins: readonly DolphinFact[];
}): { plan: RehearsalPlan; imports: ImportRow[] } {
  const proxies = new Set(input.inventoryProxyIds);
  const drafts = new Set(input.draftIds);
  const imports: ImportRow[] = [];
  const importsByCategory = Object.fromEntries(CATEGORIES.map((category) => [category, 0])) as Record<
    (typeof CATEGORIES)[number],
    number
  >;
  const linked = {
    activeInventory: 0,
    activeDraft: 0,
    archivedInventory: 0,
    other: 0,
    missingTarget: 0,
  };
  const hermesOnly = { active: 0, paused: 0, archived: 0 };
  const nonProxy = { active: 0, paused: 0, archived: 0 };
  const invalid = { blankName: 0, unknownType: 0, badDate: 0, badStatus: 0 };
  let activeNonProxy = 0;
  let reminderModeDefaulted = 0;
  const seenIds = new Set<number>();
  let duplicateHermesIds = 0;
  const nameGroups = new Map<string, { total: number; active: number }>();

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

    const linkedProxy =
      item.itemType === "proxy" &&
      item.externalSource === "vm-control" &&
      Boolean(item.externalId);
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
    const category = CATEGORY_BY_TYPE[item.itemType as keyof typeof CATEGORY_BY_TYPE];
    if (!category) {
      invalid.unknownType += 1;
      continue;
    }
    const status = STATUS_BY_HERMES[item.status as keyof typeof STATUS_BY_HERMES];
    if (!status) {
      invalid.badStatus += 1;
      continue;
    }
    if (!validDate(item.expirationDate)) {
      invalid.badDate += 1;
      continue;
    }
    let reminderMode = item.reminderMode ?? "global";
    if (!REMINDER_MODES.has(reminderMode)) {
      reminderMode = "global";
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
      reminderMode,
    });
  }

  let duplicateNameGroups = 0;
  let duplicateNameGroupsWithMultipleActive = 0;
  for (const group of nameGroups.values()) {
    if (group.total > 1) duplicateNameGroups += 1;
    if (group.active > 1) duplicateNameGroupsWithMultipleActive += 1;
  }

  const serverRows = input.items.filter((item) => item.itemType === "server");
  const servers = nameMatchCounts(
    serverRows.map((item) => item.displayName),
    input.serverNames,
  );
  const dolphinMatches = nameMatchCounts(
    input.items.filter((item) => item.itemType !== "proxy").map((item) => item.displayName),
    input.dolphins.map((account) => account.accountName),
  );
  const blockers: string[] = [];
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
      serverAssociations: {
        vmControlServers: input.serverNames.length,
        hermesServerRows: serverRows.length,
        uniqueNameMatches: servers.unique,
        ambiguousNameMatches: servers.ambiguous,
        unmatchedHermesServers: servers.unmatched,
        linksWritten: 0,
      },
      dolphinNameMatches: {
        unique: dolphinMatches.unique,
        ambiguous: dolphinMatches.ambiguous,
        linksWritten: 0,
      },
      blockers,
    },
    imports,
  };
}
