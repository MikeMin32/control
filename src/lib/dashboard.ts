import type { ProxyAvailability, Subscription, SubscriptionCategory } from "@prisma/client";
import { prisma } from "./db";
import {
  calendarToday,
  daysUntil,
  inDashboardWindow,
  remainingLabel,
  renewalTone,
  type RenewalTone,
} from "./calendar";
import { formatCalendarDate, formatCalendarDateLong } from "./utils";

export type RenewalItem = {
  id: string;
  href: string;
  kind: "proxy" | "subscription" | "server" | "dolphin";
  title: string;
  subtitle: string;
  date: string | null;
  dateLabel: string;
  days: number | null;
  label: string;
  tone: RenewalTone;
};

export type DashboardData = {
  generatedAt: string;
  timezone: string;
  hermesConfigured: boolean;
  vms: { total: number; active: number; other: number };
  proxies: { total: number; assigned: number; available: number };
  dolphin: { total: number; linked: number; unlinked: number };
  subscriptions: { total: number; active: number; paused: number };
  renewals: { total: number; items: RenewalItem[] };
  servers: {
    id: string;
    name: string;
    dateLabel: string;
    subscriptionId: string;
  }[];
  dolphins: {
    id: string;
    name: string;
    plan: string;
    cycle: string;
    dateLabel: string;
    subscriptionId: string;
  }[];
  activity: {
    id: string;
    type: string;
    message: string;
    createdAt: string;
    source: string;
  }[];
};

function renewalFrom(
  id: string,
  href: string,
  kind: RenewalItem["kind"],
  title: string,
  subtitle: string,
  date: Date | null,
  today: string,
): RenewalItem | null {
  const iso = date ? formatCalendarDate(date) : null;
  const days = daysUntil(today, iso);
  if (!inDashboardWindow(days)) return null;
  return {
    id,
    href,
    kind,
    title,
    subtitle,
    date: iso,
    dateLabel: formatCalendarDateLong(date),
    days,
    label: remainingLabel(days),
    tone: renewalTone(days),
  };
}

export async function loadDashboard(now = new Date()): Promise<DashboardData> {
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const timezone = settings?.displayTimezone || "Europe/Kyiv";
  const today = calendarToday(timezone, now);

  const [
    vmGroups,
    proxyGroups,
    dolphinGroups,
    subscriptionGroups,
    proxies,
    subscriptions,
    sideSubscriptions,
    activity,
  ] = await Promise.all([
    prisma.machine.groupBy({
      by: ["lifecycleStatus"],
      where: { archivedAt: null },
      _count: { _all: true },
    }),
    prisma.proxy.groupBy({
      by: ["availability"],
      where: { kind: "VM", availability: { not: "RETIRED" } },
      _count: { _all: true },
    }),
    prisma.dolphinAccount.groupBy({
      by: ["machineId"],
      where: { retiredAt: null },
      _count: { _all: true },
    }),
    prisma.subscription.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    prisma.proxy.findMany({
      where: {
        kind: "VM",
        billingStatus: "ACTIVE",
        availability: { in: ["AVAILABLE", "ASSIGNED"] },
        renewalDate: { not: null },
      },
      select: {
        id: true,
        reminderName: true,
        ip: true,
        renewalDate: true,
        assignments: {
          where: { endedAt: null },
          select: { machine: { select: { vmid: true } } },
          take: 1,
        },
      },
    }),
    prisma.subscription.findMany({
      where: { status: "ACTIVE", expirationDate: { not: null } },
      select: {
        id: true,
        displayName: true,
        category: true,
        planName: true,
        expirationDate: true,
      },
    }),
    prisma.subscription.findMany({
      where: {
        category: { in: ["SERVER", "DOLPHIN"] },
        status: { in: ["ACTIVE", "PAUSED"] },
      },
      select: {
        id: true,
        displayName: true,
        category: true,
        planName: true,
        billingCycle: true,
        expirationDate: true,
      },
    }),
    prisma.activityEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, type: true, message: true, createdAt: true, metadata: true },
    }),
  ]);

  const vmTotal = vmGroups.reduce((sum, row) => sum + row._count._all, 0);
  const vmActive = vmGroups.find((row) => row.lifecycleStatus === "ACTIVE")?._count._all ?? 0;
  const proxyCount = (availability: ProxyAvailability) =>
    proxyGroups.find((row) => row.availability === availability)?._count._all ?? 0;
  const dolphinTotal = dolphinGroups.reduce((sum, row) => sum + row._count._all, 0);
  const dolphinLinked = dolphinGroups
    .filter((row) => row.machineId)
    .reduce((sum, row) => sum + row._count._all, 0);
  const subCount = (status: string) =>
    subscriptionGroups.find((row) => row.status === status)?._count._all ?? 0;

  const renewals = [
    ...proxies.flatMap((proxy) => {
      const vmid = proxy.assignments[0]?.machine.vmid;
      const title = proxy.reminderName?.trim() || (vmid ? `VM ${vmid}` : "Proxy");
      const row = renewalFrom(
        proxy.id,
        "/proxies",
        "proxy",
        title,
        vmid ? `Proxy · VM ${vmid}` : "Proxy",
        proxy.renewalDate,
        today,
      );
      return row ? [row] : [];
    }),
    ...subscriptions.flatMap((subscription) => {
      const row = renewalFrom(
        subscription.id,
        `/subscriptions?id=${subscription.id}`,
        renewalKind(subscription.category),
        subscription.displayName,
        categoryLabel(subscription.category, subscription.planName),
        subscription.expirationDate,
        today,
      );
      return row ? [row] : [];
    }),
  ].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.title.localeCompare(b.title));

  return {
    generatedAt: now.toISOString(),
    timezone,
    hermesConfigured: Boolean(process.env.HERMES_SYNC_TOKEN),
    vms: { total: vmTotal, active: vmActive, other: vmTotal - vmActive },
    proxies: {
      total: proxyCount("ASSIGNED") + proxyCount("AVAILABLE"),
      assigned: proxyCount("ASSIGNED"),
      available: proxyCount("AVAILABLE"),
    },
    dolphin: {
      total: dolphinTotal,
      linked: dolphinLinked,
      unlinked: dolphinTotal - dolphinLinked,
    },
    subscriptions: {
      total: subscriptionGroups.reduce((sum, row) => sum + row._count._all, 0),
      active: subCount("ACTIVE"),
      paused: subCount("PAUSED"),
    },
    renewals: { total: renewals.length, items: renewals.slice(0, 7) },
    servers: sideSubscriptions
      .filter((row) => row.category === "SERVER")
      .sort(byExpiration)
      .map((row) => ({
        id: row.id,
        name: row.displayName,
        dateLabel: row.expirationDate
          ? formatCalendarDateLong(row.expirationDate)
          : "No expiration date",
        subscriptionId: row.id,
      })),
    dolphins: sideSubscriptions
      .filter((row) => row.category === "DOLPHIN")
      .sort(byExpiration)
      .map((row) => ({
        id: row.id,
        name: row.displayName,
        plan: row.planName || "No plan",
        cycle: row.billingCycle || "No cycle",
        dateLabel: row.expirationDate
          ? formatCalendarDateLong(row.expirationDate)
          : "No expiration date",
        subscriptionId: row.id,
      })),
    activity: activity.map((event) => ({
      id: event.id,
      type: event.type,
      message: event.message,
      createdAt: event.createdAt.toISOString(),
      source: activitySource(event.metadata),
    })),
  };
}

function renewalKind(category: SubscriptionCategory): RenewalItem["kind"] {
  if (category === "SERVER") return "server";
  if (category === "DOLPHIN") return "dolphin";
  if (category === "PROXY_RECORD") return "proxy";
  return "subscription";
}

function byExpiration<T extends { expirationDate: Date | null; displayName: string }>(
  left: T,
  right: T,
): number {
  const leftDate = left.expirationDate ? formatCalendarDate(left.expirationDate) : "9999-99-99";
  const rightDate = right.expirationDate ? formatCalendarDate(right.expirationDate) : "9999-99-99";
  return leftDate.localeCompare(rightDate) || left.displayName.localeCompare(right.displayName);
}

function categoryLabel(category: SubscriptionCategory, planName?: string | null): string {
  const base = (() => {
    switch (category) {
      case "SERVER":
        return "Server";
      case "DOLPHIN":
        return "Dolphin";
      case "DEVICE":
        return "Device";
      case "DOMAIN":
        return "Domain";
      case "PROXY_RECORD":
        return "Proxy";
      case "GENERIC":
        return "Subscription";
      default:
        return "Other";
    }
  })();
  return planName ? `${base} · ${planName}` : base;
}

function activitySource(metadata: unknown): string {
  if (metadata && typeof metadata === "object" && "source" in metadata) {
    const source = (metadata as { source?: unknown }).source;
    if (source === "hermes") return "Telegram";
    if (source === "vm-control") return "VM Control";
  }
  return "VM Control";
}

export async function countUpcomingRenewals(now = new Date()): Promise<number> {
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const today = calendarToday(settings?.displayTimezone || "Europe/Kyiv", now);
  const horizon = new Date(`${today}T00:00:00.000Z`);
  horizon.setUTCDate(horizon.getUTCDate() + 7);
  const [proxies, subscriptions] = await Promise.all([
    prisma.proxy.count({
      where: {
        kind: "VM",
        billingStatus: "ACTIVE",
        availability: { in: ["AVAILABLE", "ASSIGNED"] },
        renewalDate: { lte: horizon },
      },
    }),
    prisma.subscription.count({
      where: { status: "ACTIVE", expirationDate: { lte: horizon } },
    }),
  ]);
  return proxies + subscriptions;
}

export function toHermesSubscription(row: Subscription) {
  return {
    id: row.id,
    displayName: row.displayName,
    category: row.category,
    provider: row.provider,
    planName: row.planName,
    status: row.status,
    expirationDate: row.expirationDate ? formatCalendarDate(row.expirationDate) : null,
    billingCycle: row.billingCycle,
    reminderMode: row.reminderMode,
    notes: row.notes,
    hermesItemId: row.hermesItemId,
    updatedAt: row.updatedAt.toISOString(),
    serverId: row.serverId,
    dolphinAccountId: row.dolphinAccountId,
  };
}

