import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { privacyName } from "@/lib/privacy";
import { formatDate } from "@/lib/utils";

export default async function ActivityPage() {
  const user = await getSessionUser();
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const events = await prisma.activityEvent.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, type: true, message: true, createdAt: true, metadata: true },
  });
  const privacy = Boolean(user?.privacyMode);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="page-title">Activity log</h1>
        <p className="page-subtitle">Recent changes recorded by VM Control.</p>
      </div>
      <div className="rounded-[14px] border border-line bg-surface">
        {events.length === 0 ? (
          <p className="p-6 text-sm text-muted">No activity yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {events.map((event) => (
              <li key={event.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>{privacy ? privacyName(event.message) : event.message}</span>
                <span className="shrink-0 text-xs text-muted">
                  {sourceOf(event.metadata)} · {formatDate(event.createdAt, settings?.displayTimezone || "Europe/Kyiv")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function sourceOf(metadata: unknown): string {
  if (metadata && typeof metadata === "object" && "source" in metadata) {
    return (metadata as { source?: string }).source === "hermes" ? "Telegram" : "VM Control";
  }
  return "VM Control";
}
