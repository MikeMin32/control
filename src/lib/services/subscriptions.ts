import {
  Prisma,
  type SubscriptionCategory,
  type SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { logActivity } from "../activity";
import { parseRenewalDate } from "./proxies";
import { formatCalendarDate } from "../utils";

const REMINDER_MODES = new Set(["global", "custom", "none"]);

export type SubscriptionWrite = {
  displayName: string;
  category: SubscriptionCategory;
  provider?: string | null;
  planName?: string | null;
  status?: SubscriptionStatus;
  expirationDate?: string | null;
  billingCycle?: string | null;
  price?: number | null;
  currency?: string | null;
  notes?: string | null;
  startsOn?: string | null;
  autoRenew?: boolean | null;
  reminderMode?: string;
  hermesItemId?: number | null;
  externalSource?: string | null;
  serverId?: string | null;
  dolphinAccountId?: string | null;
};

function cleanName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 120) {
    throw new AppError("Name must be 1–120 characters.");
  }
  return name;
}

function reminderMode(value: string | undefined): string {
  const mode = value ?? "global";
  if (!REMINDER_MODES.has(mode)) throw new AppError("Unknown reminder mode.");
  return mode;
}

function dataFrom(input: SubscriptionWrite) {
  return {
    displayName: cleanName(input.displayName),
    category: input.category,
    provider: input.provider?.trim() || null,
    planName: input.planName?.trim() || null,
    status: input.status ?? "ACTIVE",
    expirationDate: parseRenewalDate(input.expirationDate ?? null),
    billingCycle: input.billingCycle?.trim() || null,
    price: input.price ?? null,
    currency: input.currency?.trim() || null,
    notes: input.notes?.trim() || null,
    startsOn: parseRenewalDate(input.startsOn ?? null),
    autoRenew: input.autoRenew ?? null,
    reminderMode: reminderMode(input.reminderMode),
    hermesItemId: input.hermesItemId ?? null,
    externalSource: input.externalSource ?? null,
    serverId: input.serverId || null,
    dolphinAccountId: input.dolphinAccountId || null,
    archivedAt: input.status === "ARCHIVED" ? new Date() : null,
  } satisfies Prisma.SubscriptionUncheckedCreateInput;
}

async function assertLinkableServer(category: SubscriptionCategory, serverId: string | null) {
  if (!serverId) return;
  if (category !== "SERVER") {
    throw new AppError("Only a server subscription can be linked to an inventory server.");
  }
  const server = await prisma.server.findUnique({ where: { id: serverId } });
  if (!server || server.retiredAt) throw new AppError("Choose an existing server.");
}

export async function createSubscription(input: SubscriptionWrite, actorId: string | null) {
  const data = dataFrom(input);
  await assertLinkableServer(data.category, data.serverId);
  const created = await prisma.subscription.create({ data });
  await logActivity(prisma, {
    actorId,
    type: "subscription.created",
    message: `Created subscription ${created.displayName}`,
    metadata: { subscriptionId: created.id, source: "vm-control", category: created.category },
  });
  return created;
}

function writeFrom(current: {
  displayName: string;
  category: SubscriptionCategory;
  provider: string | null;
  planName: string | null;
  status: SubscriptionStatus;
  expirationDate: Date | null;
  billingCycle: string | null;
  price: Prisma.Decimal | null;
  currency: string | null;
  notes: string | null;
  startsOn: Date | null;
  autoRenew: boolean | null;
  reminderMode: string;
  hermesItemId: number | null;
  externalSource: string | null;
  serverId: string | null;
  dolphinAccountId: string | null;
}, patch: Partial<SubscriptionWrite> = {}): SubscriptionWrite {
  return {
    displayName: current.displayName,
    category: current.category,
    provider: current.provider,
    planName: current.planName,
    status: current.status,
    expirationDate: current.expirationDate ? formatCalendarDate(current.expirationDate) : null,
    billingCycle: current.billingCycle,
    price: current.price === null ? null : Number(current.price),
    currency: current.currency,
    notes: current.notes,
    startsOn: current.startsOn ? formatCalendarDate(current.startsOn) : null,
    autoRenew: current.autoRenew,
    reminderMode: current.reminderMode,
    hermesItemId: current.hermesItemId,
    externalSource: current.externalSource,
    serverId: current.serverId,
    dolphinAccountId: current.dolphinAccountId,
    ...patch,
  };
}

export async function renewSubscription(
  id: string,
  expirationDate: string,
  actorId: string | null,
  expectedUpdatedAt: string,
) {
  const current = await prisma.subscription.findUnique({ where: { id } });
  if (!current) throw new AppError("Subscription not found", "NOT_FOUND", 404);
  const next = expirationDate.trim();
  if (!next) throw new AppError("Choose a new expiration date.");
  return updateSubscription(
    id,
    writeFrom(current, { expirationDate: next }),
    actorId,
    expectedUpdatedAt,
  );
}

export async function linkSubscriptionServer(
  id: string,
  serverId: string | null,
  actorId: string | null,
  expectedUpdatedAt: string,
) {
  const current = await prisma.subscription.findUnique({ where: { id } });
  if (!current) throw new AppError("Subscription not found", "NOT_FOUND", 404);
  if (current.category !== "SERVER") {
    throw new AppError("Only a server subscription can be linked to an inventory server.");
  }
  const nextServer = serverId?.trim() || null;
  if (nextServer) {
    await assertLinkableServer(current.category, nextServer);
    const taken = await prisma.subscription.findFirst({
      where: { serverId: nextServer, NOT: { id } },
      select: { id: true },
    });
    if (taken) throw new AppError("That server is already linked to another subscription.");
  }
  try {
    return await updateSubscription(
      id,
      writeFrom(current, { serverId: nextServer }),
      actorId,
      expectedUpdatedAt,
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError("That server is already linked to another subscription.");
    }
    throw err;
  }
}

export async function updateSubscription(
  id: string,
  input: SubscriptionWrite,
  actorId: string | null,
  expectedUpdatedAt?: string | null,
) {
  const current = await prisma.subscription.findUnique({ where: { id } });
  if (!current) throw new AppError("Subscription not found", "NOT_FOUND", 404);
  if (
    expectedUpdatedAt &&
    current.updatedAt.toISOString() !== new Date(expectedUpdatedAt).toISOString()
  ) {
    throw new AppError("Subscription changed. Refresh and try again.", "CONFLICT", 409);
  }
  const next = dataFrom(writeFrom(current, input));
  if (next.serverId && (next.serverId !== current.serverId || next.category !== "SERVER")) {
    await assertLinkableServer(next.category, next.serverId);
  }
  let updated;
  try {
    updated = await prisma.subscription.update({
      where: { id },
      data: {
        ...next,
        archivedAt:
          next.status === "ARCHIVED"
            ? current.archivedAt ?? new Date()
            : null,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new AppError("That server is already linked to another subscription.");
    }
    throw err;
  }
  await logActivity(prisma, {
    actorId,
    type: "subscription.updated",
    message: `Updated subscription ${updated.displayName}`,
    metadata: {
      subscriptionId: id,
      source: actorId ? "vm-control" : "hermes",
      from: current.expirationDate ? formatCalendarDate(current.expirationDate) : null,
      to: updated.expirationDate ? formatCalendarDate(updated.expirationDate) : null,
    },
  });
  return updated;
}

export async function setSubscriptionStatus(
  id: string,
  status: SubscriptionStatus,
  actorId: string | null,
  expectedUpdatedAt?: string | null,
) {
  const current = await prisma.subscription.findUnique({ where: { id } });
  if (!current) throw new AppError("Subscription not found", "NOT_FOUND", 404);
  if (
    expectedUpdatedAt &&
    current.updatedAt.toISOString() !== new Date(expectedUpdatedAt).toISOString()
  ) {
    throw new AppError("Subscription changed. Refresh and try again.", "CONFLICT", 409);
  }
  const updated = await prisma.subscription.update({
    where: { id },
    data: {
      status,
      archivedAt: status === "ARCHIVED" ? current.archivedAt ?? new Date() : null,
    },
  });
  await logActivity(prisma, {
    actorId,
    type: `subscription.${status.toLowerCase()}`,
    message: `${status === "ARCHIVED" ? "Archived" : "Updated"} subscription ${updated.displayName}`,
    metadata: { subscriptionId: id, source: actorId ? "vm-control" : "hermes", status },
  });
  return updated;
}

export type ImportOutcome =
  | "created"
  | "already-linked"
  | "conflict"
  | "invalid";

export type ImportRow = {
  hermesItemId: number;
  displayName: string;
  category: SubscriptionCategory;
  expirationDate: string | null;
  status: SubscriptionStatus;
  notes?: string | null;
  provider?: string | null;
  planName?: string | null;
  reminderMode?: string;
};

export async function importHermesRow(row: ImportRow): Promise<{
  outcome: ImportOutcome;
  id?: string;
  reason?: string;
}> {
  if (!Number.isInteger(row.hermesItemId) || row.hermesItemId <= 0) {
    return { outcome: "invalid", reason: "Missing Hermes id" };
  }
  let name = "";
  try {
    name = cleanName(row.displayName);
  } catch (err) {
    return { outcome: "invalid", reason: err instanceof Error ? err.message : "Invalid name" };
  }
  let date: Date | null;
  try {
    date = parseRenewalDate(row.expirationDate);
  } catch (err) {
    return { outcome: "invalid", reason: err instanceof Error ? err.message : "Invalid date" };
  }
  const existing = await prisma.subscription.findFirst({
    where: { externalSource: "hermes", hermesItemId: row.hermesItemId },
  });
  if (existing) {
    const stored = existing.expirationDate ? formatCalendarDate(existing.expirationDate) : null;
    const incoming = date ? formatCalendarDate(date) : null;
    if (existing.displayName !== name || stored !== incoming || existing.status !== row.status) {
      return {
        outcome: "conflict",
        id: existing.id,
        reason: "Stored subscription differs. Both versions were kept; nothing was overwritten.",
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
      archivedAt: row.status === "ARCHIVED" ? new Date() : null,
    },
  });
  return { outcome: "created", id: created.id };
}
