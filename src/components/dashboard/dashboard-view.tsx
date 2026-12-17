"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useRouter } from "next/navigation";
import {
  CreditCard,
  Globe,
  Monitor,
  RefreshCw,
  Share2,
  Play,
} from "lucide-react";
import type { DashboardData } from "@/lib/dashboard";
import { calendarToday } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { ServerSection } from "./server-section";
import { QuickActions } from "./quick-actions";
import { RenewalSection } from "./renewal-section";

export function DashboardView({ data }: { data: DashboardData }) {
  const router = useRouter();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-semibold leading-none tracking-tight text-ink">Dashboard</h1>
          <p className="mt-2 text-sm text-muted">Last updated {relative(data.generatedAt)}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Refresh"
            onClick={() => router.refresh()}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-muted hover:text-ink"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <QuickActions />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Summary href="/machines" icon={Monitor} tint="bg-[#e7f6ee] text-[#1f7a4d]" title="Virtual machines" value={data.vms.total} parts={[{ dot: "bg-[#2f9e5f]", text: `${data.vms.active} active` }, { dot: "bg-[#9aa39c]", text: `${data.vms.other} other` }]} />
        <Summary href="/proxies" icon={Share2} tint="bg-[#e7f0fb] text-[#2458a6]" title="Proxies" value={data.proxies.total} parts={[{ dot: "bg-[#2458a6]", text: `${data.proxies.assigned} assigned` }, { dot: "bg-[#9aa39c]", text: `${data.proxies.available} available` }]} />
        <Summary href="/dolphin" icon={Globe} tint="bg-[#f3e9fb] text-[#6d3d91]" title="Dolphin profiles" value={data.dolphin.total} parts={[{ dot: "bg-[#6d3d91]", text: `${data.dolphin.linked} linked` }, { dot: "bg-[#9aa39c]", text: `${data.dolphin.unlinked} unlinked` }]} />
        <Summary href="/subscriptions" icon={CreditCard} tint="bg-[#fff1e4] text-[#9a5416]" title="Subscriptions" value={data.subscriptions.total} parts={[{ dot: "bg-[#e07a2f]", text: `${data.subscriptions.active} active` }, { dot: "bg-[#9aa39c]", text: `${data.subscriptions.paused} paused` }]} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]">
        <Suspense fallback={<section className="rounded-[14px] border border-line bg-surface px-4 py-10 text-sm text-muted shadow-soft">Loading renewals…</section>}>
          <RenewalSection events={data.events} today={calendarToday(data.timezone)} />
        </Suspense>
        <div className="grid gap-4">
          <ServerSection servers={data.servers} inventoryServers={data.inventoryServers} today={calendarToday(data.timezone)} />
          <SideCard title="Dolphin accounts" empty={data.dolphins.length === 0} emptyText="No Dolphin accounts yet.">
            {data.dolphins.map((account) => (
              <SideLink key={account.id} href={`/subscriptions?id=${account.subscriptionId}`} icon={<Globe className="h-4 w-4 text-[#6d3d91]" />} title={account.name} meta={`${account.plan} · ${account.cycle}`} date={account.dateLabel} />
            ))}
          </SideCard>
        </div>
      </div>

      <section className="rounded-[14px] border border-line bg-surface px-4 py-3.5 shadow-soft">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-[17px] font-semibold">Recent activity</h2>
          <Link href="/activity" className="text-sm font-medium text-[#1f7a4d]">View all</Link>
        </div>
        {data.activity.length === 0 ? (
          <p className="py-6 text-sm text-muted">No activity yet.</p>
        ) : (
          <ul>
            {data.activity.map((event) => (
              <li key={event.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-mint-soft text-[#1f7a4d]">
                  <Play className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{event.message}</span>
                <span className="shrink-0 text-xs text-muted">{relative(event.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Summary({ href, icon: Icon, tint, title, value, parts }: {
  href: string;
  icon: typeof Monitor;
  tint: string;
  title: string;
  value: number;
  parts: { dot: string; text: string }[];
}) {
  return (
    <Link href={href} className="rounded-[14px] border border-line bg-surface p-4 shadow-soft transition hover:border-line-strong">
      <span className="flex items-center gap-2">
        <span className={cn("inline-flex h-8 w-8 items-center justify-center rounded-lg", tint)}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="text-sm text-muted">{title}</span>
      </span>
      <div className="mt-3 text-[34px] font-semibold leading-none tracking-tight">{value}</div>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
        {parts.map((part) => (
          <span key={part.text} className="inline-flex items-center gap-1.5">
            <span className={cn("h-1.5 w-1.5 rounded-full", part.dot)} />
            {part.text}
          </span>
        ))}
      </div>
    </Link>
  );
}

function SideCard({ title, empty, emptyText, children }: {
  title: string;
  empty: boolean;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[14px] border border-line bg-surface px-4 py-3.5 shadow-soft">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <span className="text-xs text-muted">Expires</span>
      </div>
      {empty ? <p className="py-4 text-sm text-muted">{emptyText}</p> : children}
    </section>
  );
}

function SideLink({ href, icon, title, meta, date }: {
  href: string;
  icon: React.ReactNode;
  title: string;
  meta: string;
  date: string;
}) {
  const dated = !date.startsWith("No ");
  return (
    <Link href={href} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sidebar">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted">{meta}</span>
      </span>
      <span className={cn("shrink-0 text-xs", dated ? "text-[#1f7a4d]" : "text-muted")}>{date}</span>
    </Link>
  );
}

function relative(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
