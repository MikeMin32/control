"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  CreditCard,
  Globe,
  Monitor,
  Plus,
  RefreshCw,
  Server,
  Share2,
  Play,
} from "lucide-react";
import type { DashboardData, RenewalItem } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

const TONE: Record<RenewalItem["tone"], string> = {
  expired: "bg-[#fde8e8] text-[#9b3b3b]",
  today: "bg-[#fde8e8] text-[#9b3b3b]",
  tomorrow: "bg-[#fff1df] text-[#9a5b16]",
  soon: "bg-[#fff6d8] text-[#8a6a12]",
  week: "bg-[#eef1f0] text-[#687175]",
  later: "bg-[#eef1f0] text-[#687175]",
  unknown: "bg-[#eef1f0] text-[#687175]",
};

export function DashboardView({ data }: { data: DashboardData }) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);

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
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenu((open) => !open)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-mint px-3 text-sm font-medium text-mint-text"
            >
              <Plus className="h-4 w-4" />
              Add new
            </button>
            {menu ? (
              <div className="absolute right-0 z-20 mt-2 w-48 rounded-xl border border-line bg-surface p-1 shadow-soft">
                <AddLink href="/machines?new=1" label="Virtual machine" />
                <AddLink href="/proxies?new=1" label="Proxy" />
                <AddLink href="/dolphin?new=1" label="Dolphin profile" />
                <AddLink href="/subscriptions?new=1" label="Subscription" />
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Summary href="/machines" icon={Monitor} tint="bg-[#e7f6ee] text-[#1f7a4d]" title="Virtual machines" value={data.vms.total} parts={[{ dot: "bg-[#2f9e5f]", text: `${data.vms.active} active` }, { dot: "bg-[#9aa39c]", text: `${data.vms.other} other` }]} />
        <Summary href="/proxies" icon={Share2} tint="bg-[#e7f0fb] text-[#2458a6]" title="Proxies" value={data.proxies.total} parts={[{ dot: "bg-[#2458a6]", text: `${data.proxies.assigned} assigned` }, { dot: "bg-[#9aa39c]", text: `${data.proxies.available} available` }]} />
        <Summary href="/dolphin" icon={Globe} tint="bg-[#f3e9fb] text-[#6d3d91]" title="Dolphin profiles" value={data.dolphin.total} parts={[{ dot: "bg-[#6d3d91]", text: `${data.dolphin.linked} linked` }, { dot: "bg-[#9aa39c]", text: `${data.dolphin.unlinked} unlinked` }]} />
        <Summary href="/subscriptions" icon={CreditCard} tint="bg-[#fff1e4] text-[#9a5416]" title="Subscriptions" value={data.subscriptions.total} parts={[{ dot: "bg-[#e07a2f]", text: `${data.subscriptions.active} active` }, { dot: "bg-[#9aa39c]", text: `${data.subscriptions.paused} paused` }]} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]">
        <section className="rounded-[14px] border border-line bg-surface px-4 py-3.5 shadow-soft">
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[17px] font-semibold">Upcoming renewals</h2>
              <span className="rounded-full bg-mint-soft px-2 py-0.5 text-xs font-medium text-mint-text">{data.renewals.total}</span>
            </div>
            <Link href="/subscriptions?view=upcoming" className="text-sm font-medium text-[#1f7a4d]">View all</Link>
          </div>
          {data.renewals.items.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">No renewals in the next 7 days.</p>
          ) : (
            <ul>
              {data.renewals.items.map((item) => (
                <li key={`${item.kind}-${item.id}`} className="border-t border-line first:border-t-0">
                  <Link href={item.href} className="grid grid-cols-1 items-center gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
                    <span className="flex min-w-0 items-center gap-3">
                      <RenewalIcon kind={item.kind} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{item.title}</span>
                        <span className="block truncate text-xs text-muted">{item.subtitle}</span>
                      </span>
                    </span>
                    <span className="text-sm text-muted sm:text-right">{item.dateLabel}</span>
                    <span className={cn("w-fit rounded-full px-2.5 py-0.5 text-xs font-medium", TONE[item.tone])}>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="grid gap-4">
          <SideCard title="Servers" empty={data.servers.length === 0} emptyText="No servers yet.">
            {data.servers.map((server) => (
              <SideLink key={server.id} href={server.subscriptionId ? `/subscriptions?id=${server.subscriptionId}` : `/subscriptions?server=${server.id}`} icon={<Server className="h-4 w-4 text-muted" />} title={server.name} meta={`${server.vmCount} VMs`} date={server.dateLabel} />
            ))}
          </SideCard>
          <SideCard title="Dolphin accounts" empty={data.dolphins.length === 0} emptyText="No Dolphin accounts yet.">
            {data.dolphins.map((account) => (
              <SideLink key={account.id} href={account.subscriptionId ? `/subscriptions?id=${account.subscriptionId}` : `/subscriptions?dolphin=${account.id}`} icon={<Globe className="h-4 w-4 text-[#6d3d91]" />} title={account.name} meta={`${account.plan} · ${account.cycle}`} date={account.dateLabel} />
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

function AddLink({ href, label }: { href: string; label: string }) {
  return <Link href={href} className="block rounded-lg px-3 py-2 text-sm hover:bg-sidebar">{label}</Link>;
}

function RenewalIcon({ kind }: { kind: RenewalItem["kind"] }) {
  const Icon = kind === "proxy" ? Share2 : kind === "server" ? Server : kind === "dolphin" ? Globe : CreditCard;
  const tint = kind === "dolphin" ? "bg-[#f3e9fb] text-[#6d3d91]" : kind === "proxy" ? "bg-[#e7f0fb] text-[#2458a6]" : "bg-mint-soft text-[#1f7a4d]";
  return (
    <span className={cn("inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", tint)}>
      <Icon className="h-4 w-4" />
    </span>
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
