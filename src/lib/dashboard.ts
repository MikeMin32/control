import type { ProxyAvailability, Subscription, SubscriptionCategory } from "@prisma/client";
import { prisma } from "./db";
import {
  calendarToday,
  daysUntil,
  inDashboardWindow,
  inRenewalWindow,
  machineCountLabel,
  remainingLabel,
  renewalTone,
  serverDaysLabel,
  serverUrgency,
  type RenewalTone,
  type ServerUrgency,
} from "./calendar";
import { privacyName } from "./privacy";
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

export type RenewalCategory = "proxy" | "server" | "dolphin" | "domain" | "device" | "subscription" | "other";

export type RenewalEvent = {
  id: string;
  source: "proxy" | "subscription";
  href: string;
  category: RenewalCategory;
  title: string;
  subtitle: string;
  date: string;
  dateLabel: string;
  days: number;
  label: string;
  tone: RenewalTone;
  updatedAt: string;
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
  events: RenewalEvent[];
  servers: {
    id: string;
    name: string;
    dateLabel: string;
    expirationDate: string | null;
    days: number | null;
    daysLabel: string;
    urgency: ServerUrgency;
    subscriptionId: string;
    updatedAt: string;
    inventoryServerId: string | null;
    vmCount: number | null;
    vmLabel: string | null;
    href: string | null;
  }[];
  inventoryServers: { id: string; name: string }[];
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
    machineCounts,
    inventoryServers,
    linkedServers,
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
        updatedAt: true,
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
        updatedAt: true,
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
        serverId: true,
        updatedAt: true,
      },
    }),
    prisma.activityEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, type: true, message: true, createdAt: true, metadata: true },
    }),
    prisma.machine.groupBy({
      by: ["serverId"],
      where: { archivedAt: null },
      _count: { _all: true },
    }),
    prisma.server.findMany({
      where: { retiredAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.subscription.findMany({
      where: { serverId: { not: null } },
      select: { serverId: true },
    }),
  ]);

  const vmCountByServer = new Map(machineCounts.map((row) => [row.serverId, row._count._all]));
  const takenServerIds = new Set(linkedServers.map((row) => row.serverId).filter((id): id is string => Boolean(id)));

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

  const events: RenewalEvent[] = [
    ...proxies.flatMap((proxy) => {
      const iso = proxy.renewalDate ? formatCalendarDate(proxy.renewalDate) : null;
      const days = daysUntil(today, iso);
      if (!iso || days === null) return [];
      const vmid = proxy.assignments[0]?.machine.vmid;
      const title = proxy.reminderName?.trim() || (vmid ? `VM ${vmid}` : "Proxy");
      return [{
        id: proxy.id,
        source: "proxy" as const,
        href: "/proxies",
        category: "proxy" as const,
        title,
        subtitle: vmid ? `Proxy · VM ${vmid}` : "Proxy",
        date: iso,
        dateLabel: formatCalendarDateLong(proxy.renewalDate),
        days,
        label: remainingLabel(days),
        tone: renewalTone(days),
        updatedAt: proxy.updatedAt.toISOString(),
      }];
    }),
    ...subscriptions.flatMap((subscription) => {
      const iso = subscription.expirationDate ? formatCalendarDate(subscription.expirationDate) : null;
      const days = daysUntil(today, iso);
      if (!iso || days === null) return [];
      return [{
        id: subscription.id,
        source: "subscription" as const,
        href: `/subscriptions?id=${subscription.id}`,
        category: renewalCategory(subscription.category),
        title: subscription.displayName,
        subtitle: categoryLabel(subscription.category, subscription.planName),
        date: iso,
        dateLabel: formatCalendarDateLong(subscription.expirationDate),
        days,
        label: remainingLabel(days),
        tone: renewalTone(days),
        updatedAt: subscription.updatedAt.toISOString(),
      }];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const windowed = events.filter((event) => inRenewalWindow(event.days, 7));
  const renewals = windowed.map((event) => renewalFrom(
    event.id,
    event.href,
    event.category === "server" || event.category === "dolphin" || event.category === "proxy" ? event.category : "subscription",
    event.title,
    event.subtitle,
    new Date(`${event.date}T00:00:00.000Z`),
    today,
  )).filter((item): item is RenewalItem => item !== null);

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
    events,
    servers: sideSubscriptions
      .filter((row) => row.category === "SERVER")
      .sort(byExpiration)
      .map((row) => {
        const iso = row.expirationDate ? formatCalendarDate(row.expirationDate) : null;
        const days = daysUntil(today, iso);
        const linked = row.serverId;
        const vmCount = linked ? vmCountByServer.get(linked) ?? 0 : null;
        return {
          id: row.id,
          name: row.displayName,
          dateLabel: iso ? `Expires ${formatCalendarDateLong(row.expirationDate)}` : "No expiration date",
          expirationDate: iso,
          days,
          daysLabel: serverDaysLabel(days),
          urgency: serverUrgency(days),
          subscriptionId: row.id,
          updatedAt: row.updatedAt.toISOString(),
          inventoryServerId: linked,
          vmCount,
          vmLabel: vmCount === null ? null : machineCountLabel(vmCount),
          href: linked ? `/machines?serverId=${linked}` : null,
        };
      }),
    inventoryServers: inventoryServers
      .filter((server) => !takenServerIds.has(server.id))
      .map((server) => ({ id: server.id, name: server.name })),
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

function renewalCategory(category: SubscriptionCategory): RenewalCategory {
  switch (category) {
    case "SERVER":
      return "server";
    case "DOLPHIN":
      return "dolphin";
    case "DEVICE":
      return "device";
    case "DOMAIN":
      return "domain";
    case "PROXY_RECORD":
      return "proxy";
    case "GENERIC":
      return "subscription";
    default:
      return "other";
  }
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
        renewalDate: { lt: horizon },
      },
    }),
    prisma.subscription.count({
      where: { status: "ACTIVE", expirationDate: { lt: horizon } },
    }),
  ]);
  return proxies + subscriptions;
}

export function redactDashboard(data: DashboardData, privacy: boolean): DashboardData {
  if (!privacy) return data;
  return {
    ...data,
    renewals: {
      ...data.renewals,
      items: data.renewals.items.map((item) => ({
        ...item,
        title: privacyName(item.title),
        subtitle: privacyName(item.subtitle),
      })),
    },
    events: data.events.map((event) => ({
      ...event,
      title: privacyName(event.title),
      subtitle: privacyName(event.subtitle),
    })),
    servers: data.servers.map((server) => ({ ...server, name: privacyName(server.name) })),
    inventoryServers: data.inventoryServers.map((server) => ({
      ...server,
      name: privacyName(server.name),
    })),
    dolphins: data.dolphins.map((account) => ({
      ...account,
      name: privacyName(account.name),
      plan: privacyName(account.plan),
      cycle: privacyName(account.cycle),
    })),
    activity: data.activity.map((event) => ({ ...event, message: privacyName(event.message) })),
  };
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

