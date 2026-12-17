import { Prisma, type PrismaClient } from "@prisma/client";

import { importHermesRow, type ImportRow } from "./subscriptions";

export async function readInventory(db: PrismaClient): Promise<{
  proxyIds: string[];
  draftIds: string[];
  counts: { proxies: number; drafts: number; activityEvents: number };
}> {
  const [proxies, drafts, activityEvents] = await Promise.all([
    db.proxy.findMany({ select: { id: true } }),
    db.hermesProxyDraft.findMany({ select: { id: true } }),
    db.activityEvent.count(),
  ]);
  return {
    proxyIds: proxies.map((row) => row.id),
    draftIds: drafts.map((row) => row.id),
    counts: { proxies: proxies.length, drafts: drafts.length, activityEvents },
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
