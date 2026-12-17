import { Suspense } from "react";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { calendarToday } from "@/lib/calendar";
import { formatCalendarDate } from "@/lib/utils";
import { SubscriptionsView } from "@/components/subscriptions/subscriptions-view";

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await getSessionUser();
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const [rows, servers, dolphins] = await Promise.all([
    prisma.subscription.findMany({ orderBy: { displayName: "asc" } }),
    prisma.server.findMany({ where: { retiredAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.dolphinAccount.findMany({
      where: { retiredAt: null },
      orderBy: { accountName: "asc" },
      select: { id: true, accountName: true },
    }),
  ]);
  return (
    <Suspense>
    <SubscriptionsView
      today={calendarToday(settings?.displayTimezone || "Europe/Kyiv")}
      privacy={Boolean(user?.privacyMode)}
      servers={servers}
      dolphins={dolphins.map((row) => ({ id: row.id, name: row.accountName }))}
      initial={{
        view: sp.view,
        id: sp.id,
        new: sp.new,
        server: sp.server,
        dolphin: sp.dolphin,
        category: sp.category,
        date: /^\d{4}-\d{2}-\d{2}$/.test(sp.date || "") ? sp.date : undefined,
      }}
      rows={rows.map((row) => ({
        id: row.id,
        displayName: row.displayName,
        category: row.category,
        provider: row.provider,
        planName: row.planName,
        status: row.status,
        expirationDate: row.expirationDate ? formatCalendarDate(row.expirationDate) : null,
        billingCycle: row.billingCycle,
        notes: row.notes,
        reminderMode: row.reminderMode,
        updatedAt: row.updatedAt.toISOString(),
        serverId: row.serverId,
        dolphinAccountId: row.dolphinAccountId,
      }))}
    />
    </Suspense>
  );
}
