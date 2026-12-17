"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Activity,
  Archive,
  CreditCard,
  Eraser,
  LayoutDashboard,
  Menu,
  Monitor,
  PanelsTopLeft,
  RefreshCw,
  Send,
  Settings,
  Share2,
  X,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/ui/brand-mark";

const PRIMARY = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/machines", label: "Machines", icon: Monitor },
  { href: "/proxies", label: "Proxies", icon: Share2 },
  { href: "/dolphin", label: "Dolphin", icon: PanelsTopLeft },
  { href: "/subscriptions", label: "Subscriptions", icon: CreditCard },
  { href: "/subscriptions?view=upcoming", label: "Renewals", icon: RefreshCw, match: "upcoming" },
];

const SECONDARY = [
  { href: "/activity", label: "Activity log", icon: Activity },
  { href: "/wipeout", label: "Wipeout", icon: Eraser },
  { href: "/archive", label: "Archive", icon: Archive },
];

function BrandBlock() {
  return (
    <div className="flex items-start gap-2.5 px-1">
      <BrandMark className="mt-0.5" />
      <div>
        <div className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ink">
          VM Control
        </div>
        <div className="mt-0.5 text-[11px] leading-snug text-muted">
          Proxmox VM Management
        </div>
      </div>
    </div>
  );
}

export function Sidebar({
  hermesConfigured,
  renewalCount,
}: {
  hermesConfigured: boolean;
  renewalCount: number;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const [open, setOpen] = useState(false);
  const upcoming = pathname === "/subscriptions" && search.get("view") === "upcoming";

  const itemClass = (active: boolean) =>
    cn(
      "flex items-center gap-2.5 rounded-slate px-3 py-2.5 text-[13.5px] font-medium transition",
      active ? "bg-sidebar-active text-ink" : "text-muted hover:bg-sidebar-active/70 hover:text-ink",
    );

  const link = (item: { href: string; label: string; icon: typeof Monitor; match?: string }) => {
    const active = item.match
      ? upcoming
      : item.href === "/subscriptions"
        ? pathname === "/subscriptions" && !upcoming
        : pathname === item.href || pathname.startsWith(item.href + "/");
    const Icon = item.icon;
    return (
      <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className={itemClass(active)}>
        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.6} />
        <span className="flex-1">{item.label}</span>
        {item.match && renewalCount > 0 ? (
          <span className="rounded-full bg-[#fff1df] px-1.5 text-[11px] font-medium text-[#9a5b16]">{renewalCount}</span>
        ) : null}
      </Link>
    );
  };

  const nav = (
    <nav className="flex flex-1 flex-col gap-1 p-3 pt-2">
      {PRIMARY.map((item) => link(item))}
      <div className="my-2 border-t border-line" />
      {SECONDARY.map((item) => link(item))}
      <div className="mt-auto space-y-1 pt-4">
        <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2.5 py-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#e7f3fb] text-[#2458a6]">
            <Send className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-ink">Hermes Bot</span>
            <span className="flex items-center gap-1 text-[11px] text-muted">
              <span className={cn("h-1.5 w-1.5 rounded-full", hermesConfigured ? "bg-[#2f9e5f]" : "bg-line-strong")} />
              {hermesConfigured ? "Connected" : "Not configured"}
            </span>
          </span>
        </div>
        <Link href="/settings" onClick={() => setOpen(false)} className={itemClass(pathname === "/settings")}>
          <Settings className="h-[18px] w-[18px] shrink-0" strokeWidth={1.6} />
          Settings
        </Link>
      </div>
    </nav>
  );

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line bg-surface px-4 py-3 lg:hidden">
        <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Open navigation">
          <Menu className="h-4 w-4" />
        </Button>
        <BrandBlock />
      </div>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-ink/20" aria-label="Close navigation" onClick={() => setOpen(false)} />
          <aside className="relative z-10 flex h-full w-[232px] flex-col overflow-y-auto bg-sidebar">
            <div className="flex items-start justify-between px-4 py-5">
              <BrandBlock />
              <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close">
                <X className="h-4 w-4" />
              </Button>
            </div>
            {nav}
          </aside>
        </div>
      ) : null}
      <aside className="hidden w-[232px] shrink-0 flex-col border-r border-line bg-sidebar lg:flex">
        <div className="px-4 py-5">
          <BrandBlock />
        </div>
        {nav}
      </aside>
    </>
  );
}
