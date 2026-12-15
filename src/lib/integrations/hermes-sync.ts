import { createHash, timingSafeEqual } from "crypto";
import { ProxyKind, type Prisma } from "@prisma/client";
import { prisma } from "../db";
import { serializeDecimal, formatCalendarDate } from "../utils";

const proxyInclude = {
  assignments: {
    where: { endedAt: null },
    include: { machine: { include: { server: true } } },
    take: 1,
  },
} satisfies Prisma.ProxyInclude;

type ListedProxy = Prisma.ProxyGetPayload<{ include: typeof proxyInclude }>;

/**
 * Compare the bearer token with HERMES_SYNC_TOKEN.
 * Hash both sides so the compare stays constant-time for unequal lengths.
 * A missing token, a wrong token, or an unset server secret all fail.
 * Sec-Fetch-Site is intentionally not consulted: Hermes is not a browser.
 */
export function hermesBearerAuthorized(authorization: string | null): boolean {
  const expected = process.env.HERMES_SYNC_TOKEN ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "");
  const provided = match?.[1] ?? "";
  if (!expected || !provided) {
    const dummy = createHash("sha256").update(provided).digest();
    const locked = createHash("sha256").update(expected).digest();
    timingSafeEqual(dummy, locked);
    return false;
  }
  const actual = createHash("sha256").update(provided).digest();
  const wanted = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actual, wanted);
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export async function listVmProxiesForHermes() {
  const [rows, drafts] = await prisma.$transaction([
    prisma.proxy.findMany({
      where: {
        kind: ProxyKind.VM,
        billingStatus: "ACTIVE",
        availability: { in: ["AVAILABLE", "ASSIGNED"] },
      },
      include: proxyInclude,
      orderBy: [{ ip: "asc" }, { id: "asc" }],
    }),
    prisma.hermesProxyDraft.findMany({ orderBy: { id: "asc" } }),
  ], { isolationLevel: "RepeatableRead" });
  return [...rows.map(toHermesProxy), ...drafts.map(toDraft)];
}

export function toHermesProxy(proxy: ListedProxy) {
  const open = proxy.assignments[0] ?? null;
  return {
    id: proxy.id,
    reminderName: proxy.reminderName,
    ip: proxy.ip,
    provider: proxy.provider,
    country: proxy.country,
    renewalDate: proxy.renewalDate
      ? formatCalendarDate(proxy.renewalDate)
      : null,
    billingStatus: proxy.billingStatus,
    availability: proxy.availability,
    monthlyCost: serializeDecimal(proxy.monthlyCost),
    currency: proxy.currency,
    notes: proxy.notes,
    updatedAt: proxy.updatedAt.toISOString(),
    assignment: open
      ? {
          machineId: open.machine.id,
          vmid: open.machine.vmid,
          displayName: open.machine.displayName,
          serverName: open.machine.server.name,
          company: open.machine.company,
          internalIp: open.machine.internalIp,
        }
      : null,
  };
}

export function toDraft(draft: import("@prisma/client").HermesProxyDraft) {
  return {
    id: draft.id,
    draft: true,
    reminderName: draft.reminderName,
    renewalDate: draft.renewalDate ? formatCalendarDate(draft.renewalDate) : null,
    updatedAt: draft.updatedAt.toISOString(),
    assignment: null,
  };
}
