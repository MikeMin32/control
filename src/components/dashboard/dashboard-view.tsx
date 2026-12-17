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
} from "lucide-react";
import type { DashboardData, RenewalItem } from "@/lib/dashboard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const TONE: Record<RenewalItem["tone"], string> = {
  expired: "bg-[#fce8e8] text-[#8a3030]",
  today: "bg-[#fce8e8] text-[#8a3030]",
  tomorrow: "bg-[#fff1e0] text-[#8a4b12]",
  soon: "bg-[#fff6d8] text-[#7a5b10]",
  week: "bg-sidebar text-muted",
  later: "bg-sidebar text-muted",
  unknown: "bg-sidebar text-muted",
};

export function DashboardView({ data }: { data: DashboardData }) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-semibold tracking-tight text-ink">Dashboard</h1>
          <p className="text-sm text-muted">Last updated just now</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => router.refresh()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <div className="relative">
            <Button variant="primary" onClick={() => setMenu((open) => !open)}>
              <Plus className="h-4 w-4" />
              Add new
            </Button>
            {menu ? (
              <div className="absolute right-0 z-20 mt-2 w-48 rounded-slate border border-line bg-surface p-1 shadow-soft">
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
        <Summary href="/machines" icon={Monitor} tint="bg-[#e7f6ee] text-[#1f7a4d]" title="Virtual machines" value={data.vms.total} detail={`${data.vms.active} active · ${data.vms.other} other`} />
        <Summary href="/proxies" icon={Share2} tint="bg-[#e7f0fb] text-[#2458a6]" title="Proxies" value={data.proxies.total} detail={`${data.proxies.assigned} assigned · ${data.proxies.available} available`} />
        <Summary href="/dolphin" icon={Globe} tint="bg-[#f3e9fb] text-[#6d3d91]" title="Dolphin profiles" value={data.dolphin.total} detail={`${data.dolphin.linked} linked · ${data.dolphin.unlinked} unlinked`} />
        <Summary href="/subscriptions" icon={CreditCard} tint="bg-[#fff1e4] text-[#9a5416]" title="Subscriptions" value={data.subscriptions.total} detail={`${data.subscriptions.active} active · ${data.subscriptions.paused} paused`} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
        <section className="rounded-[14px] border border-line bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[17px] font-semibold">Upcoming renewals</h2>
              <span className="rounded-full bg-sidebar px-2 py-0.5 text-xs text-muted">{data.renewals.total}</span>
            </div>
            <Link href="/subscriptions?view=upcoming" className="text-sm text-muted hover:text-ink">View all</Link>
          </div>
          {data.renewals.items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No renewals in the next 7 days.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.renewals.items.map((item) => (
                <li key={`${item.kind}-${item.id}`}>
                  <Link href={item.href} className="flex items-center gap-3 py-3">
                    <RenewalIcon kind={item.kind} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.title}</span>
                      <span className="block truncate text-xs text-muted">{item.subtitle}</span>
                    </span>
                    <span className="hidden text-sm text-muted sm:block">{item.dateLabel}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", TONE[item.tone])}>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="grid gap-4">
          <CompactCard title="Servers">
            {data.servers.length === 0 ? <Empty text="No servers yet." /> : data.servers.map((server) => (
              <Link key={server.id} href={server.subscriptionId ? `/subscriptions?id=${server.subscriptionId}` : `/subscriptions?server=${server.id}`} className="flex items-center gap-3 py-2">
                <Server className="h-4 w-4 text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{server.name}</span>
                  <span className="block text-xs text-muted">{server.vmCount} VMs</span>
                </span>
                <span className="text-xs text-muted">{server.dateLabel.startsWith("No ") ? server.dateLabel : `Expires ${server.dateLabel}`}</span>
              </Link>
            ))}
          </CompactCard>
          <CompactCard title="Dolphin accounts">
            {data.dolphins.length === 0 ? <Empty text="No Dolphin accounts yet." /> : data.dolphins.map((account) => (
              <Link key={account.id} href={account.subscriptionId ? `/subscriptions?id=${account.subscriptionId}` : `/subscriptions?dolphin=${account.id}`} className="flex items-center gap-3 py-2">
                <Globe className="h-4 w-4 text-[#6d3d91]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{account.name}</span>
                  <span className="block truncate text-xs text-muted">{account.plan} · {account.cycle}</span>
                </span>
                <span className="text-xs text-muted">{account.dateLabel}</span>
              </Link>
            ))}
          </CompactCard>
        </div>
      </div>

      <section className="rounded-[14px] border border-line bg-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[17px] font-semibold">Recent activity</h2>
          <Link href="/activity" className="text-sm text-muted hover:text-ink">View all</Link>
        </div>
        {data.activity.length === 0 ? <Empty text="No activity yet." /> : (
          <ul className="divide-y divide-line">
            {data.activity.map((event) => (
              <li key={event.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 truncate">{event.message}</span>
                <span className="shrink-0 text-xs text-muted">{event.source} · {relative(event.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Summary({ href, icon: Icon, tint, title, value, detail }: {
  href: string; icon: typeof Monitor; tint: string; title: string; value: number; detail: string;
}) {
  return (
    <Link href={href} className="rounded-[14px] border border-line bg-surface p-4 transition hover:border-line-strong">
      <span className={cn("inline-flex h-8 w-8 items-center justify-center rounded-lg", tint)}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="mt-3 text-sm text-muted">{title}</div>
      <div className="text-[34px] font-semibold leading-none tracking-tight">{value}</div>
      <div className="mt-2 text-xs text-muted">{detail}</div>
    </Link>
  );
}

function CompactCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[14px] border border-line bg-surface p-4">
      <h2 className="mb-1 text-[17px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-4 text-sm text-muted">{text}</p>;
}

function AddLink({ href, label }: { href: string; label: string }) {
  return <Link href={href} className="block rounded-slate px-3 py-2 text-sm hover:bg-sidebar">{label}</Link>;
}

function RenewalIcon({ kind }: { kind: RenewalItem["kind"] }) {
  const Icon = kind === "proxy" ? Share2 : kind === "server" ? Server : kind === "dolphin" ? Globe : CreditCard;
  return <Icon className="h-4 w-4 shrink-0 text-muted" />;
}

function relative(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
