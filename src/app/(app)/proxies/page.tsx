import { Suspense } from "react";
import { prisma } from "@/lib/db";
import { calendarToday } from "@/lib/calendar";
import { ProxiesView } from "@/components/proxies/proxies-view";
import {
  listProxies,
  listUnresolvedCancellations,
} from "@/lib/services/proxies";
import { listActiveDolphinAccounts } from "@/lib/services/dolphin";
import { listAssignableMachines } from "@/lib/services/machines";
import { formatCalendarDate, serializeProxy } from "@/lib/utils";

export default async function ProxiesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; new?: string }>;
}) {
  const sp = await searchParams;
  const tab = sp.tab === "dolphin" ? "dolphin" : "vm";
  const kind = tab === "dolphin" ? "DOLPHIN" : "VM";

  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const [proxies, pendingCancellations, dolphins, machines, drafts] = await Promise.all([
    listProxies({ kind }),
    listUnresolvedCancellations(),
    listActiveDolphinAccounts(),
    listAssignableMachines(),
    tab === "vm"
      ? prisma.hermesProxyDraft.findMany({ orderBy: { updatedAt: "desc" } })
      : [],
  ]);

  const pendingForTab = pendingCancellations.filter((p) => p.kind === kind);

  return (
    <Suspense>
    <ProxiesView
      today={calendarToday(settings?.displayTimezone || "Europe/Kyiv")}
      tab={tab}
      proxies={proxies.map(serializeProxy)}
      pendingCancellations={pendingForTab.map(serializeProxy)}
      dolphins={dolphins}
      machines={machines}
      drafts={drafts.map((row) => ({
        id: row.id,
        reminderName: row.reminderName,
        renewalDate: row.renewalDate ? formatCalendarDate(row.renewalDate) : null,
        updatedAt: row.updatedAt.toISOString(),
      }))}
      startAdd={sp.new === "1"}
    />
    </Suspense>
  );
}
