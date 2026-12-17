"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, LayoutDashboard } from "lucide-react";

const NAMES: Record<string, string> = {
  dashboard: "Dashboard",
  machines: "Machines",
  proxies: "Proxies",
  dolphin: "Dolphin",
  subscriptions: "Subscriptions",
  activity: "Activity log",
  wipeout: "Wipeout",
  archive: "Archive",
  settings: "Settings",
};

export function AppBreadcrumb() {
  const pathname = usePathname();
  const section = pathname.split("/").filter(Boolean)[0] || "dashboard";
  return (
    <div className="hidden min-w-0 items-center gap-2 text-sm text-muted sm:flex">
      <LayoutDashboard className="h-4 w-4 shrink-0" />
      <span>Workspace</span>
      <ChevronRight className="h-3.5 w-3.5" />
      <Link href={pathname} className="truncate font-medium text-ink">
        {NAMES[section] || "Workspace"}
      </Link>
    </div>
  );
}
