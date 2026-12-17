import { Prisma, type PrismaClient } from "@prisma/client";

import type { DolphinFact } from "./subscription-rehearsal";
import { importHermesRow, type ImportRow } from "./subscriptions";

export async function readInventory(db: PrismaClient): Promise<{
  proxyIds: string[];
  draftIds: string[];
  serverNames: string[];
  dolphins: DolphinFact[];
  counts: {
    proxies: number;
    drafts: number;
    servers: number;
    dolphinAccounts: number;
    dolphinRetired: number;
    dolphinLinkedToMachine: number;
    dolphinPurchaseSources: number;
    dolphinCurrentConnections: number;
    dolphinNeitherPurchaseNorConnection: number;
    activityEvents: number;
  };
}> {
  const [proxies, drafts, servers, dolphins, activityEvents] = await Promise.all([
    db.proxy.findMany({ select: { id: true } }),
    db.hermesProxyDraft.findMany({ select: { id: true } }),
    db.server.findMany({ select: { name: true } }),
    db.dolphinAccount.findMany({
      select: {
        accountName: true,
        retiredAt: true,
        machineId: true,
        purchaseSourceProxies: { select: { id: true } },
        proxyAssignments: { where: { endedAt: null }, select: { id: true } },
      },
    }),
    db.activityEvent.count(),
  ]);
  const facts: DolphinFact[] = dolphins.map((account) => ({
    accountName: account.accountName,
    retired: account.retiredAt !== null,
    linkedToMachine: account.machineId !== null,
    purchaseSource: account.purchaseSourceProxies.length > 0,
    currentConnection: account.proxyAssignments.length > 0,
  }));
  return {
    proxyIds: proxies.map((row) => row.id),
    draftIds: drafts.map((row) => row.id),
    serverNames: servers.map((row) => row.name),
    dolphins: facts,
    counts: {
      proxies: proxies.length,
      drafts: drafts.length,
      servers: servers.length,
      dolphinAccounts: facts.length,
      dolphinRetired: facts.filter((account) => account.retired).length,
      dolphinLinkedToMachine: facts.filter((account) => account.linkedToMachine).length,
      dolphinPurchaseSources: facts.filter((account) => account.purchaseSource).length,
      dolphinCurrentConnections: facts.filter((account) => account.currentConnection).length,
      dolphinNeitherPurchaseNorConnection: facts.filter(
        (account) => !account.purchaseSource && !account.currentConnection,
      ).length,
      activityEvents,
    },
  };
}

function failureCode(err: unknown): string {
  if (err instanceof Prisma.PrismaClientKnownRequestError) return err.code;
  if (err instanceof Prisma.PrismaClientValidationError) return "validation";
  return "unexpected";
}

export async function applyPlannedImports(rows: readonly ImportRow[]): Promise<{
  outcomes: { created: number; "already-linked": number; conflict: number; invalid: number };
  failures: Record<string, number>;
}> {
  const outcomes = { created: 0, "already-linked": 0, conflict: 0, invalid: 0 };
  const failures: Record<string, number> = {};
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
