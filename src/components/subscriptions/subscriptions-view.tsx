"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import {
  createSubscriptionAction,
  setSubscriptionStatusAction,
  updateSubscriptionAction,
} from "@/lib/actions";
import { daysUntil, remainingLabel, renewalTone } from "@/lib/calendar";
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
  initial: { view?: string; id?: string; new?: string; server?: string; dolphin?: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("ALL");
  const [status, setStatus] = useState(initial.view === "upcoming" ? "UPCOMING" : "ACTIVE");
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
        if (status === "UPCOMING") return row.status === "ACTIVE" && days !== null && days <= 7;
        if (status === "EXPIRED") return row.status === "ACTIVE" && days !== null && days < 0;
        if (status === "ARCHIVED") return row.status === "ARCHIVED" || row.status === "CANCELLED";
        if (status !== "ALL" && row.status !== status) return false;
        if (q && !`${row.displayName} ${row.provider ?? ""} ${row.planName ?? ""}`.toLowerCase().includes(q.toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.expirationDate ?? "9999").localeCompare(b.expirationDate ?? "9999"));
  }, [rows, category, status, q, today]);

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
      <div className="flex flex-wrap gap-2">
        <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search" className="max-w-xs" />
        <Select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="ALL">All categories</option>
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <Select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="ACTIVE">Active</option>
          <option value="PAUSED">Paused</option>
          <option value="UPCOMING">Upcoming and overdue</option>
          <option value="EXPIRED">Expired</option>
          <option value="ARCHIVED">Archived</option>
          <option value="ALL">All</option>
        </Select>
      </div>
      <div className="overflow-x-auto rounded-[14px] border border-line bg-surface">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Subscription</th>
              <th className="px-3 py-2 font-medium">Category</th>
              <th className="px-3 py-2 font-medium">Provider</th>
              <th className="px-3 py-2 font-medium">Plan</th>
              <th className="px-3 py-2 font-medium">Expiration</th>
              <th className="px-3 py-2 font-medium">Days</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">No subscriptions match these filters.</td></tr>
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
    </div>
  );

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
  onSubmit,
}: {
  row?: SubscriptionRow;
  servers: { id: string; name: string }[];
  dolphins: { id: string; name: string }[];
  serverId?: string;
  dolphinAccountId?: string;
  onSubmit: (form: FormData) => void;
}) {
  return (
    <form id="subscription-form" className="grid gap-3" onSubmit={(event) => { event.preventDefault(); onSubmit(new FormData(event.currentTarget)); }}>
      <Field label="Name"><Input name="displayName" defaultValue={row?.displayName} required /></Field>
      <Field label="Category">
        <Select name="category" defaultValue={row?.category || (serverId ? "SERVER" : dolphinAccountId ? "DOLPHIN" : "GENERIC")}>
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </Field>
      <Field label="Provider"><Input name="provider" defaultValue={row?.provider ?? ""} /></Field>
      <Field label="Plan"><Input name="planName" defaultValue={row?.planName ?? ""} /></Field>
      <Field label="Expiration date"><Input name="expirationDate" type="date" defaultValue={row?.expirationDate ?? ""} /></Field>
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

function labelFor(category: string): string {
  return CATEGORIES.find(([value]) => value === category)?.[1] ?? category;
}

function derivedStatus(status: string, days: number | null): string {
  if (status === "ACTIVE" && days !== null && days < 0) return "Expired";
  return status.charAt(0) + status.slice(1).toLowerCase();
}
