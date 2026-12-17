/**
 * Dry-run or apply the Hermes subscription import against an isolated database.
 *
 * The report contains counts only. Linked inventory proxies and drafts are
 * not imported, and server or Dolphin foreign keys are not written.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { PrismaClient } from "@prisma/client";

import {
  assertRehearsalDatabase,
  planSubscriptionImport,
  readHermesItems,
  readSqliteCounts,
} from "../src/lib/services/subscription-rehearsal";

function repoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.basename(here) === "importer" ? path.resolve(here, "../..") : path.resolve(here, "..");
}

const ROOT = repoRoot();

function mark(step: string): void {
  process.stderr.write(`importer: ${step}\n`);
}

function commit(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function flag(name: string): boolean {
  return process.argv.includes(name);
}

function option(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith("--")) {
    throw new Error(`Refusing to run without ${name}`);
  }
  return value;
}

async function fingerprint(db: PrismaClient, kind: "proxy" | "draft"): Promise<string> {
  const rows =
    kind === "proxy"
      ? await db.$queryRaw<Array<{ digest: string }>>`
          SELECT md5(COALESCE(string_agg(
            id::text || ':' || COALESCE("renewalDate"::text, '') || ':' ||
            "availability"::text || ':' || "billingStatus"::text,
            '|' ORDER BY id
          ), '')) AS digest
          FROM "Proxy"
        `
      : await db.$queryRaw<Array<{ digest: string }>>`
          SELECT md5(COALESCE(string_agg(
            id::text || ':' || COALESCE("renewalDate"::text, '') || ':' ||
            COALESCE("reminderName", ''),
            '|' ORDER BY id
          ), '')) AS digest
          FROM "HermesProxyDraft"
        `;
  return rows[0]?.digest ?? "";
}

let connected: { $disconnect(): Promise<void> } | undefined;

async function main() {
  mark("start");
  const mode = flag("--apply") ? "apply" : flag("--dry-run") ? "dry-run" : "";
  if (!mode || (flag("--apply") && flag("--dry-run"))) {
    throw new Error("Refusing to run without exactly one of --dry-run or --apply");
  }
  const sqlitePath = option("--sqlite");
  const production = flag("--production");
  if (!production) assertRehearsalDatabase(process.env.DATABASE_URL ?? "");
  else if (!/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? "")) {
    throw new Error("Refusing an unreadable database URL");
  }
  const env = process.env as Record<string, string | undefined>;
  if (!env.NODE_ENV) env.NODE_ENV = "production";

  mark("sqlite");
  const sqliteBefore = readSqliteCounts(sqlitePath, production);
  const items = readHermesItems(sqlitePath, production);
  mark("postgres");
  const { prisma } = await import("../src/lib/db");
  connected = prisma;
  const { applyPlannedImports, readInventory } = await import(
    "../src/lib/services/subscription-rehearsal-apply"
  );
  mark("inventory");
  const inventory = await readInventory(prisma);
  const planned = planSubscriptionImport({
    items,
    inventoryProxyIds: inventory.proxyIds,
    draftIds: inventory.draftIds,
  });
  const proxyBefore = await fingerprint(prisma, "proxy");
  const draftBefore = await fingerprint(prisma, "draft");
  const activityBefore = inventory.counts.activityEvents;

  let outcomes: {
    created: number;
    "already-linked": number;
    conflict: number;
    invalid: number;
  } | null = null;
  let failures: Record<string, number> = {};
  if (mode === "apply") {
    if (planned.plan.blockers.length > 0) {
      throw new Error("Refusing to apply because the plan has blockers");
    }
    const applied = await applyPlannedImports(planned.imports);
    outcomes = applied.outcomes;
    failures = applied.failures;
  }

  const sqliteAfter = readSqliteCounts(sqlitePath, production);
  const after = await readInventory(prisma);
  const [subscriptions, subscriptionsWithServer, subscriptionsWithDolphin] = await Promise.all([
    prisma.subscription.count(),
    prisma.subscription.count({ where: { serverId: { not: null } } }),
    prisma.subscription.count({ where: { dolphinAccountId: { not: null } } }),
  ]);
  const proxyAfter = await fingerprint(prisma, "proxy");
  const draftAfter = await fingerprint(prisma, "draft");
  await prisma.$disconnect();

  const printed = {
    mode,
    implementationCommit: commit(),
    hermes: sqliteAfter,
    inventory: {
      proxies: after.counts.proxies,
      drafts: after.counts.drafts,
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
    sqliteUnchanged:
      sqliteBefore.expirationItems === sqliteAfter.expirationItems &&
      sqliteBefore.sentReminders === sqliteAfter.sentReminders,
  };
  const encoded = JSON.stringify(printed);
  if (/"displayName"|"accountName"|"notes"|"externalId"|"ip"/.test(encoded)) {
    throw new Error("Refusing to print a report that contains record fields");
  }
  mark("report");
  console.log(JSON.stringify(printed, null, 2));
  if (
    !printed.proxiesUnchanged ||
    !printed.draftsUnchanged ||
    !printed.sqliteUnchanged ||
    printed.subscriptionsWithServer !== 0 ||
    printed.subscriptionsWithDolphin !== 0 ||
    printed.activityEventsDelta !== 0 ||
    Object.keys(failures).length > 0
  ) {
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : "";
    if (message.startsWith("Refusing") || message.startsWith("Rehearsal")) {
      console.error(message);
    } else {
      console.error("Rehearsal failed before it could print a sanitized report");
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    mark("closing");
    await connected?.$disconnect().catch(() => undefined);
    mark("exit");
    process.exit(process.exitCode ?? 0);
  });
