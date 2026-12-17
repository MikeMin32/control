"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import {
  createSubscriptionAction,
  setSubscriptionStatusAction,
  updateSubscriptionAction,
} from "@/lib/actions";
import { daysUntil, matchesDateWindow, remainingLabel, renewalTone } from "@/lib/calendar";
import { compareMissingLast, compareText, readChoice, readDateWindow, readDirection } from "@/lib/table-query";
import { SortHeader } from "@/components/ui/sort-header";
import { privacyName } from "@/lib/privacy";
import { cn } from "@/lib/utils";
import type { SubscriptionCategory, SubscriptionStatus } from "@prisma/client";

export type SubscriptionRow = {
  id: string;
  displayName: string;
  category: string;
  provider: string | null;
  planName: string | null;
  status: string;
  expirationDate: string | null;
  billingCycle: string | null;
  notes: string | null;
  reminderMode: string;
  updatedAt: string;
  serverId: string | null;
  dolphinAccountId: string | null;
};

const CATEGORIES = [
  ["SERVER", "Server"],
  ["DOLPHIN", "Dolphin"],
  ["DEVICE", "Device"],
  ["DOMAIN", "Domain"],
  ["GENERIC", "Subscription"],
  ["OTHER", "Other"],
  ["PROXY_RECORD", "Proxy record"],
] as const;

const TONE: Record<string, string> = {
  expired: "text-[#8a3030]",
  today: "text-[#8a3030]",
  tomorrow: "text-[#8a4b12]",
  soon: "text-[#7a5b10]",
  week: "text-muted",
  later: "text-ink",
  unknown: "text-muted",
};

export function SubscriptionsView({
  rows,
  today,
  privacy,
  servers,
  dolphins,
  initial,
}: {
  rows: SubscriptionRow[];
  today: string;
  privacy: boolean;
  servers: { id: string; name: string }[];
  dolphins: { id: string; name: string }[];
  initial: { view?: string; id?: string; new?: string; server?: string; dolphin?: string; category?: string; date?: string };
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const categoryValues = CATEGORIES.map(([value]) => value);
  const category = readChoice(params.get("category"), categoryValues, "ALL");
  const due = readDateWindow(params.get("due"));
  const sort = readChoice(params.get("sort"), ["expiration", "name", "category", "provider", "plan", "status"] as const, "expiration");
  const direction = readDirection(params.get("dir"));
  const status = params.get("view") === "upcoming" && !params.get("status")
    ? "UPCOMING"
    : readChoice(params.get("status"), ["ACTIVE", "PAUSED", "UPCOMING", "EXPIRED", "ARCHIVED", "ALL"] as const, "ACTIVE");
  const [editing, setEditing] = useState<SubscriptionRow | null>(
    rows.find((row) => row.id === initial.id) ?? null,
  );
  const [adding, setAdding] = useState(Boolean(initial.new || initial.server || initial.dolphin));
  const name = (value: string) => (privacy ? privacyName(value) : value);

  const visible = useMemo(() => {
    return rows
      .filter((row) => {
        if (category !== "ALL" && row.category !== category) return false;
        const days = daysUntil(today, row.expirationDate);
        if (status === "UPCOMING" && !(row.status === "ACTIVE" && days !== null && days <= 7)) return false;
        if (status === "EXPIRED" && !(row.status === "ACTIVE" && days !== null && days < 0)) return false;
        if (status === "ARCHIVED" && !(row.status === "ARCHIVED" || row.status === "CANCELLED")) return false;
        if (status !== "ALL" && status !== "UPCOMING" && status !== "EXPIRED" && status !== "ARCHIVED" && row.status !== status) return false;
        if (!matchesDateWindow(row.expirationDate, today, due)) return false;
        if (q && !`${row.displayName} ${row.provider ?? ""} ${row.planName ?? ""}`.toLowerCase().includes(q.toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => compareSubscription(a, b, sort, direction));
  }, [rows, category, status, due, q, today, sort, direction]);

  function save(form: FormData, existing?: SubscriptionRow) {
    const input = {
      displayName: String(form.get("displayName") || ""),
      category: String(form.get("category") || "GENERIC") as SubscriptionCategory,
      provider: String(form.get("provider") || ""),
      planName: String(form.get("planName") || ""),
      status: String(form.get("status") || "ACTIVE") as SubscriptionStatus,
      expirationDate: String(form.get("expirationDate") || "") || null,
      billingCycle: String(form.get("billingCycle") || ""),
      notes: String(form.get("notes") || ""),
      reminderMode: String(form.get("reminderMode") || "global"),
      serverId: String(form.get("serverId") || "") || null,
      dolphinAccountId: String(form.get("dolphinAccountId") || "") || null,
    };
    start(async () => {
      const result = existing
        ? await updateSubscriptionAction(existing.id, input, existing.updatedAt)
        : await createSubscriptionAction(input);
      if (!result.ok) setError(result.error);
      else {
        setError(null);
        setAdding(false);
        setEditing(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Subscriptions</h1>
          <p className="page-subtitle">Central records for services that are not inventory proxies.</p>
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>Add subscription</Button>
      </div>
      {error ? <p className="text-sm text-[#8a3030]">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search" aria-label="Search by name" className="max-w-xs" />
        <div className="hidden flex-wrap gap-2 sm:flex">
          <SubscriptionFilters category={category} status={status} due={due} onCategory={(value) => replace({ category: value })} onStatus={setStatusParam} onDue={(value) => replace({ due: value })} />
        </div>
        <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm sm:hidden" onClick={() => setFiltersOpen(true)}>
          Filters{activeFilterCount(category, status, due, sort, direction) ? ` (${activeFilterCount(category, status, due, sort, direction)})` : ""}
        </button>
        <button type="button" className="text-sm text-muted hover:text-ink" onClick={() => replace({ reset: true })}>Reset</button>
        <span className="text-sm text-muted">{visible.length} of {rows.length}</span>
      </div>
      <div className="overflow-x-auto rounded-[14px] border border-line bg-surface">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <SortHeader className="px-3 py-2 text-left text-xs" label="Subscription" active={sort === "name"} direction={direction} onClick={() => toggleSort("name")} />
              <SortHeader className="px-3 py-2 text-left text-xs" label="Category" active={sort === "category"} direction={direction} onClick={() => toggleSort("category")} />
              <SortHeader className="px-3 py-2 text-left text-xs" label="Provider" active={sort === "provider"} direction={direction} onClick={() => toggleSort("provider")} />
              <SortHeader className="px-3 py-2 text-left text-xs" label="Plan" active={sort === "plan"} direction={direction} onClick={() => toggleSort("plan")} />
              <SortHeader className="px-3 py-2 text-left text-xs" label="Expiration" active={sort === "expiration"} direction={direction} onClick={() => toggleSort("expiration")} />
              <th className="px-3 py-2 text-xs font-medium text-muted">Days</th>
              <SortHeader className="px-3 py-2 text-left text-xs" label="Status" active={sort === "status"} direction={direction} onClick={() => toggleSort("status")} />
              <th className="px-3 py-2 text-xs font-medium text-muted">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">No results. Try another filter or use Reset.</td></tr>
            ) : visible.map((row) => {
              const days = daysUntil(today, row.expirationDate);
              return (
                <tr key={row.id} className="border-t border-line">
                  <td className="px-3 py-2 font-medium">{name(row.displayName)}</td>
                  <td className="px-3 py-2">{labelFor(row.category)}</td>
                  <td className="px-3 py-2">{row.provider ? name(row.provider) : "—"}</td>
                  <td className="px-3 py-2">{row.planName ? name(row.planName) : "—"}</td>
                  <td className="px-3 py-2">{row.expirationDate ?? "Unknown"}</td>
                  <td className={cn("px-3 py-2", TONE[renewalTone(days)])}>{remainingLabel(days)}</td>
                  <td className="px-3 py-2">{derivedStatus(row.status, days)}</td>
                  <td className="px-3 py-2">
                    <button type="button" className="text-sm text-muted hover:text-ink" onClick={() => setEditing(row)}>Details</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Dialog
        open={adding}
        scrollBody
        title="Add subscription"
        onClose={() => setAdding(false)}
        footer={<Button type="submit" form="subscription-form" variant="primary" disabled={pending}>Create</Button>}
      >
        <SubscriptionForm
          servers={servers}
          dolphins={dolphins}
          serverId={initial.server}
          dolphinAccountId={initial.dolphin}
          category={CATEGORIES.some(([value]) => value === initial.category) ? initial.category : undefined}
          date={initial.date}
          onSubmit={(form) => save(form)}
        />
      </Dialog>
      <Dialog open={Boolean(editing)} scrollBody title="Subscription" onClose={() => setEditing(null)} footer={editing ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" disabled={pending} onClick={() => changeStatus(editing, editing.status === "PAUSED" ? "ACTIVE" : "PAUSED")}>
            {editing.status === "PAUSED" ? "Restore" : "Pause"}
          </Button>
          <Button variant="secondary" disabled={pending} onClick={() => changeStatus(editing, editing.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED")}>
            {editing.status === "ARCHIVED" ? "Restore" : "Archive"}
          </Button>
          <Button type="submit" form="subscription-form" variant="primary" disabled={pending}>Save</Button>
        </div>
      ) : null}>
        {editing ? (
          <SubscriptionForm
            servers={servers}
            dolphins={dolphins}
            row={editing}
            onSubmit={(form) => save(form, editing)}
          />
        ) : null}
      </Dialog>
      <Dialog open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters" panelClassName="max-sm:h-[100dvh] max-sm:max-w-none max-sm:rounded-none">
        <div className="grid gap-3">
          <SubscriptionFilters category={category} status={status} due={due} onCategory={(value) => replace({ category: value })} onStatus={setStatusParam} onDue={(value) => replace({ due: value })} />
          <label className="grid gap-1 text-sm">
            Sort
            <Select value={`${sort}:${direction}`} onChange={(event) => {
              const [key, dir] = event.target.value.split(":");
              replace({ sort: key, dir });
            }}>
              <option value="expiration:asc">Expiration, earliest first</option>
              <option value="expiration:desc">Expiration, latest first</option>
              <option value="name:asc">Name A–Z</option>
              <option value="name:desc">Name Z–A</option>
              <option value="category:asc">Category A–Z</option>
              <option value="status:asc">Status A–Z</option>
            </Select>
          </label>
        </div>
      </Dialog>
    </div>
  );

  function replace(next: { category?: string; due?: string; sort?: string; dir?: string; reset?: boolean }) {
    const sp = new URLSearchParams(params.toString());
    if (next.reset) {
      ["category", "status", "view", "due", "sort", "dir"].forEach((key) => sp.delete(key));
    }
    if (next.category !== undefined) {
      if (next.category === "ALL") sp.delete("category");
      else sp.set("category", next.category);
    }
    if (next.due !== undefined) {
      if (!next.due) sp.delete("due");
      else sp.set("due", next.due);
    }
    if (next.sort !== undefined) {
      if (next.sort === "expiration" && (next.dir ?? direction) === "asc") {
        sp.delete("sort");
        sp.delete("dir");
      } else {
        sp.set("sort", next.sort);
        sp.set("dir", next.dir ?? direction);
      }
    }
    const query = sp.toString();
    router.replace(query ? `/subscriptions?${query}` : "/subscriptions", { scroll: false });
  }

  function setStatusParam(next: string) {
    const sp = new URLSearchParams(params.toString());
    if (next === "UPCOMING") {
      sp.set("view", "upcoming");
      sp.delete("status");
    } else {
      sp.delete("view");
      if (next === "ACTIVE") sp.delete("status");
      else sp.set("status", next);
    }
    const query = sp.toString();
    router.replace(query ? `/subscriptions?${query}` : "/subscriptions", { scroll: false });
  }

  function toggleSort(key: string) {
    if (sort !== key) replace({ sort: key, dir: "asc" });
    else replace({ sort: key, dir: direction === "asc" ? "desc" : "asc" });
  }

  function changeStatus(row: SubscriptionRow, next: "ACTIVE" | "PAUSED" | "ARCHIVED") {
    start(async () => {
      const result = await setSubscriptionStatusAction(row.id, next, row.updatedAt);
      if (!result.ok) setError(result.error);
      else {
        setEditing(null);
        router.refresh();
      }
    });
  }
}

function SubscriptionForm({
  row,
  servers,
  dolphins,
  serverId,
  dolphinAccountId,
  category,
  date,
  onSubmit,
}: {
  row?: SubscriptionRow;
  servers: { id: string; name: string }[];
  dolphins: { id: string; name: string }[];
  serverId?: string;
  dolphinAccountId?: string;
  category?: string;
  date?: string;
  onSubmit: (form: FormData) => void;
}) {
  return (
    <form id="subscription-form" className="grid gap-3" onSubmit={(event) => { event.preventDefault(); onSubmit(new FormData(event.currentTarget)); }}>
      <Field label="Name"><Input name="displayName" defaultValue={row?.displayName} required /></Field>
      <Field label="Category">
        <Select name="category" defaultValue={row?.category || category || (serverId ? "SERVER" : dolphinAccountId ? "DOLPHIN" : "GENERIC")}>
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </Field>
      <Field label="Provider"><Input name="provider" defaultValue={row?.provider ?? ""} /></Field>
      <Field label="Plan"><Input name="planName" defaultValue={row?.planName ?? ""} /></Field>
      <Field label="Expiration date"><Input name="expirationDate" type="date" defaultValue={row?.expirationDate ?? date ?? ""} /></Field>
      <Field label="Billing cycle"><Input name="billingCycle" defaultValue={row?.billingCycle ?? ""} /></Field>
      <Field label="Status">
        <Select name="status" defaultValue={row?.status || "ACTIVE"}>
          <option value="ACTIVE">Active</option>
          <option value="PAUSED">Paused</option>
          <option value="ARCHIVED">Archived</option>
          <option value="CANCELLED">Cancelled</option>
        </Select>
      </Field>
      <Field label="Reminders">
        <Select name="reminderMode" defaultValue={row?.reminderMode || "global"}>
          <option value="global">Global</option>
          <option value="custom">Custom</option>
          <option value="none">None</option>
        </Select>
      </Field>
      <Field label="Notes"><Input name="notes" defaultValue={row?.notes ?? ""} /></Field>
      <Field label="Inventory server">
        <p className="mb-1 text-xs font-normal text-muted">Optional. Does not match by name.</p>
        <Select name="serverId" defaultValue={row?.serverId || serverId || ""}>
          <option value="">None</option>
          {servers.map((server) => <option key={server.id} value={server.id}>{server.name}</option>)}
        </Select>
      </Field>
      <Field label="Dolphin account">
        <Select name="dolphinAccountId" defaultValue={row?.dolphinAccountId || dolphinAccountId || ""}>
          <option value="">None</option>
          {dolphins.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </Select>
      </Field>
    </form>
  );
}

function SubscriptionFilters({
  category, status, due, onCategory, onStatus, onDue,
}: {
  category: string;
  status: string;
  due: string;
  onCategory: (value: string) => void;
  onStatus: (value: string) => void;
  onDue: (value: string) => void;
}) {
  return (
    <>
      <Select aria-label="Category" value={category} onChange={(event) => onCategory(event.target.value)}>
        <option value="ALL">All categories</option>
        {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select>
      <Select aria-label="Status" value={status} onChange={(event) => onStatus(event.target.value)}>
        <option value="ACTIVE">Active</option>
        <option value="PAUSED">Paused</option>
        <option value="UPCOMING">Upcoming and overdue</option>
        <option value="EXPIRED">Expired</option>
        <option value="ARCHIVED">Archived</option>
        <option value="ALL">All</option>
      </Select>
      <Select aria-label="Expiration date" value={due} onChange={(event) => onDue(event.target.value)}>
        <option value="">Any date</option>
        <option value="overdue">Overdue</option>
        <option value="today">Today</option>
        <option value="7">Next 7 days</option>
        <option value="14">Next 14 days</option>
        <option value="30">Next 30 days</option>
        <option value="none">No date</option>
      </Select>
    </>
  );
}

function activeFilterCount(category: string, status: string, due: string, sort: string, direction: string): number {
  return Number(category !== "ALL") + Number(status !== "ACTIVE") + Number(Boolean(due)) + Number(sort !== "expiration" || direction !== "asc");
}

function compareSubscription(a: SubscriptionRow, b: SubscriptionRow, sort: string, direction: "asc" | "desc"): number {
  const tie = compareText(a.displayName, b.displayName, "asc") || a.id.localeCompare(b.id);
  if (sort === "expiration") return compareMissingLast(a.expirationDate, b.expirationDate, direction) || tie;
  if (sort === "name") return compareText(a.displayName, b.displayName, direction) || a.id.localeCompare(b.id);
  if (sort === "category") return compareText(labelFor(a.category), labelFor(b.category), direction) || tie;
  if (sort === "provider") return compareText(a.provider ?? "", b.provider ?? "", direction) || tie;
  if (sort === "plan") return compareText(a.planName ?? "", b.planName ?? "", direction) || tie;
  return compareText(a.status, b.status, direction) || tie;
}

function labelFor(category: string): string {
  return CATEGORIES.find(([value]) => value === category)?.[1] ?? category;
}

function derivedStatus(status: string, days: number | null): string {
  if (status === "ACTIVE" && days !== null && days < 0) return "Expired";
  return status.charAt(0) + status.slice(1).toLowerCase();
}
