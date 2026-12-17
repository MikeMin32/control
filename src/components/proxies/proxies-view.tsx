"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type {
  DolphinAccount,
  DolphinProxyAssignment,
  Proxy,
  ProxyAssignment,
  Machine,
  Server,
} from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { StatusPill } from "@/components/ui/status-pill";
import {
  createProxyAction,
  saveHermesDraftAction,
  retireProxyAction,
  rotateDolphinConnectionProxyAction,
  updateProxyBillingAction,
  updateProxyDetailsAction,
} from "@/lib/actions";
import {
  AVAILABILITY_DOT,
  AVAILABILITY_LABELS,
  AVAILABILITY_PILL,
  BILLING_LABELS,
} from "@/lib/labels";
import { cn, formatCalendarDate, formatCalendarDateLong } from "@/lib/utils";

type AssignableMachine = {
  id: string;
  vmid: number;
  displayName: string | null;
  company: string | null;
  server: { name: string };
};

function machineOptionLabel(machine: AssignableMachine): string {
  const parts = [String(machine.vmid)];
  if (machine.server?.name) parts.push(machine.server.name);
  const extra = machine.displayName?.trim() || machine.company?.trim();
  if (extra) parts.push(extra);
  return parts.join(" · ");
}

function renewalInputValue(value: Date | string | null | undefined): string {
  if (!value) return "";
  const iso = formatCalendarDate(value);
  return iso === "—" ? "" : iso;
}

type HermesDraftRow = {
  id: string;
  reminderName: string;
  renewalDate: string | null;
  updatedAt: string;
};

type ProxyTab = "vm" | "dolphin";

type Row = Proxy & {
  purchaseSourceDolphin: DolphinAccount | null;
  assignments: (ProxyAssignment & {
    machine: Machine & { server: Server };
  })[];
  dolphinAssignments: (DolphinProxyAssignment & {
    dolphin: DolphinAccount;
  })[];
};

export function ProxiesView({
  tab,
  proxies,
  pendingCancellations,
  dolphins,
  machines,
  drafts,
  startAdd = false,
}: {
  tab: ProxyTab;
  proxies: Row[];
  pendingCancellations: Proxy[];
  dolphins: DolphinAccount[];
  machines: AssignableMachine[];
  drafts: HermesDraftRow[];
  startAdd?: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<HermesDraftRow | null>(null);
  const [addOpen, setAddOpen] = useState(startAdd);
  const [assignRow, setAssignRow] = useState<Row | null>(null);
  const [editRow, setEditRow] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [filter, setFilter] = useState("ALL");

  const shown =
    filter === "ALL"
      ? proxies
      : proxies.filter((p) => p.availability === filter);

  function setTab(next: ProxyTab) {
    setFilter("ALL");
    setError(null);
    router.push(next === "vm" ? "/proxies" : "/proxies?tab=dolphin");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Proxies</h1>
          <p className="page-subtitle">
            {tab === "vm"
              ? "VM proxies rotate onto machines. Purchase-source Dolphin is required on create."
              : "Dolphin proxies assign as connection proxies (one current per account)."}
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setError(null);
            setDraft(null);
            setAddOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          {tab === "vm" ? "Add VM proxy" : "Add Dolphin proxy"}
        </Button>
      </div>

      {tab === "vm" && drafts.length > 0 && (
        <section className="rounded-lg border border-line p-4">
          <h2 className="font-medium">Hermes drafts</h2>
          <p className="mb-2 text-sm text-muted">
            Add the IP, provider and purchase source before assigning a draft to a VM.
          </p>
          {drafts.map((row) => (
            <form
              key={`${row.id}:${row.updatedAt}`}
              className="flex flex-wrap items-end gap-3 py-2"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                startTransition(async () => {
                  const res = await saveHermesDraftAction(
                    row.id, row.updatedAt, String(data.get("label") || ""),
                    String(data.get("date") || "") || null,
                  );
                  if (!res.ok) setError(res.error);
                  else { setError(null); router.refresh(); }
                });
              }}
            >
              <Field label="Telegram name">
                <Input name="label" defaultValue={row.reminderName} maxLength={48} required />
              </Field>
              <Field label="Renewal date">
                <Input name="date" type="date" defaultValue={renewalInputValue(row.renewalDate)} />
              </Field>
              <Button type="submit" disabled={pending}>Save draft</Button>
              <Button variant="ghost" disabled={pending} onClick={(event) => {
                const form = event.currentTarget.form;
                if (!form || !form.reportValidity()) return;
                const data = new FormData(form);
                setError(null);
                setDraft({
                  ...row,
                  reminderName: String(data.get("label") || ""),
                  renewalDate: String(data.get("date") || "") || null,
                });
                setAddOpen(true);
              }}>Complete proxy</Button>
            </form>
          ))}
        </section>
      )}

      <div className="flex flex-wrap gap-2 border-b border-line pb-0">
        {(
          [
            { id: "vm" as const, label: "VM" },
            { id: "dolphin" as const, label: "Dolphin" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm transition",
              tab === t.id
                ? "border-ink font-medium text-ink"
                : "border-transparent text-muted hover:text-ink",
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {pendingCancellations.length > 0 ? (
        <div className="rounded-xl border border-[#f0d0d0] bg-[#fce8e8] px-4 py-3 text-sm text-[#8a3030]">
          {pendingCancellations.length} proxy
          {pendingCancellations.length === 1 ? "" : "ies"} with unresolved
          cancellation work.
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {["ALL", "AVAILABLE", "ASSIGNED", "RETIRED"].map((f) => (
          <button
            key={f}
            type="button"
            className={cn(
              "rounded-slate border px-3 py-2 text-sm transition",
              filter === f
                ? "border-transparent bg-sidebar-active font-medium text-ink"
                : "border-line bg-surface text-muted hover:bg-sidebar/80",
            )}
            onClick={() => setFilter(f)}
          >
            {f === "ALL"
              ? "All"
              : AVAILABILITY_LABELS[f as keyof typeof AVAILABILITY_LABELS]}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="min-w-full text-left text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-4 py-3 font-medium">IP</th>
              <th className="px-4 py-3 font-medium">Provider</th>
              <th className="px-4 py-3 font-medium">Availability</th>
              <th className="px-4 py-3 font-medium">Billing</th>
              {tab === "vm" ? (
                <>
                  <th className="px-4 py-3 font-medium">Dolphin</th>
                  <th className="px-4 py-3 font-medium">Assigned to</th>
                </>
              ) : (
                <th className="px-4 py-3 font-medium">Connection Dolphin</th>
              )}
              <th className="px-4 py-3 font-medium">Renewal</th>
              <th className="px-4 py-3 font-medium" />
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td
                  colSpan={tab === "vm" ? 8 : 7}
                  className="px-4 py-8 text-center text-sm text-muted"
                >
                  No {tab === "vm" ? "VM" : "Dolphin"} proxies yet.
                </td>
              </tr>
            ) : (
              shown.map((p) => {
                const machineAssign = p.assignments[0];
                const dolphinAssign = p.dolphinAssignments[0];
                return (
                  <tr key={p.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3 font-mono text-xs">
                      {p.ip}
                      {p.reminderName && <div className="text-muted">{p.reminderName}</div>}
                    </td>
                    <td className="px-4 py-3">{p.provider}</td>
                    <td className="px-4 py-3.5">
                      <StatusPill
                        label={AVAILABILITY_LABELS[p.availability]}
                        dotClass={AVAILABILITY_DOT[p.availability]}
                        pillClass={AVAILABILITY_PILL[p.availability]}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Select
                        className="h-8 w-48"
                        value={p.billingStatus}
                        onChange={(e) => {
                          startTransition(async () => {
                            await updateProxyBillingAction(
                              p.id,
                              e.target.value as never,
                            );
                            router.refresh();
                          });
                        }}
                      >
                        {Object.entries(BILLING_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </Select>
                    </td>
                    {tab === "vm" ? (
                      <>
                        <td className="px-4 py-3">
                          {p.purchaseSourceDolphin ? (
                            <Link
                              href="/dolphin"
                              className="text-ink underline-offset-2 hover:underline"
                            >
                              {p.purchaseSourceDolphin.accountName}
                            </Link>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {machineAssign
                            ? machineAssign.machine.company?.trim()
                              ? `${machineAssign.machine.vmid} · ${machineAssign.machine.company.trim()}`
                              : String(machineAssign.machine.vmid)
                            : "—"}
                        </td>
                      </>
                    ) : (
                      <td className="px-4 py-3">
                        {dolphinAssign ? (
                          <Link
                            href="/dolphin"
                            className="text-ink underline-offset-2 hover:underline"
                          >
                            {dolphinAssign.dolphin.accountName}
                          </Link>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3.5">
                      {formatCalendarDateLong(p.renewalDate)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => {
                            setError(null);
                            setEditRow(p);
                          }}
                        >
                          Edit
                        </Button>
                        {tab === "dolphin" &&
                        p.availability !== "RETIRED" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() => {
                              setError(null);
                              setAssignRow(p);
                            }}
                          >
                            {dolphinAssign ? "Rotate" : "Assign"}
                          </Button>
                        ) : null}
                        {p.availability !== "RETIRED" &&
                        p.availability !== "ASSIGNED" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() => {
                              startTransition(async () => {
                                const res = await retireProxyAction(p.id);
                                if (!res.ok) setError(res.error);
                                else router.refresh();
                              });
                            }}
                          >
                            Retire
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {error ? (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      <Dialog
        open={addOpen}
        scrollBody
        onClose={() => {
          setAddOpen(false);
          setDraft(null);
        }}
        title={
          draft ? "Complete proxy" : tab === "vm" ? "Add VM proxy" : "Add Dolphin proxy"
        }
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setAddOpen(false);
                setDraft(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              form="add-proxy-form"
              type="submit"
              disabled={pending}
            >
              {draft ? "Complete proxy" : "Create"}
            </Button>
          </>
        }
      >
        <form
          id="add-proxy-form"
          className="space-y-3"
          key={draft?.id ?? `add-${tab}`}
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            startTransition(async () => {
              const res = await createProxyAction({
                draftId: tab === "vm" ? draft?.id : undefined,
                draftRevision: tab === "vm" ? draft?.updatedAt : undefined,
                reminderName: String(fd.get("reminderName") || "") || null,
                ip: String(fd.get("ip")),
                provider: String(fd.get("provider")),
                kind: tab === "vm" ? "VM" : "DOLPHIN",
                purchaseSourceDolphinId:
                  tab === "vm"
                    ? String(fd.get("purchaseSourceDolphinId") || "") || null
                    : null,
                endpointHostname:
                  String(fd.get("endpointHostname") || "") || undefined,
                endpointPort: fd.get("endpointPort")
                  ? Number(fd.get("endpointPort"))
                  : undefined,
                country: String(fd.get("country") || "") || undefined,
                city: String(fd.get("city") || "") || undefined,
                renewalDate: String(fd.get("renewalDate") || "") || null,
                machineId:
                  tab === "vm"
                    ? String(fd.get("machineId") || "") || null
                    : null,
                monthlyCost: fd.get("monthlyCost")
                  ? Number(fd.get("monthlyCost"))
                  : null,
                notes: String(fd.get("notes") || "") || undefined,
              });
              if (!res.ok) setError(res.error);
              else {
                setAddOpen(false);
                setDraft(null);
                router.refresh();
              }
            });
          }}
        >
          {draft ? (
            <p className="text-sm text-muted">
              Completing this draft keeps its Hermes id. Add VM proxy creates a different record.
            </p>
          ) : null}
          {tab === "vm" && (
            <Field label="Telegram name (optional, visible in reminders)">
              <Input name="reminderName" maxLength={48} defaultValue={draft?.reminderName || ""} />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="IP">
              <Input name="ip" required />
            </Field>
            <Field label="Provider">
              <Input name="provider" required />
            </Field>
          </div>
          {tab === "vm" ? (
            <Field label="Purchase-source Dolphin">
              <Select name="purchaseSourceDolphinId" required defaultValue="">
                <option value="" />
                {dolphins.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.accountName}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Endpoint host">
              <Input name="endpointHostname" />
            </Field>
            <Field label="Port">
              <Input name="endpointPort" type="number" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Country">
              <Input name="country" />
            </Field>
            <Field label="City">
              <Input name="city" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Renewal date">
              <Input name="renewalDate" type="date" defaultValue={renewalInputValue(draft?.renewalDate)} />
            </Field>
            <Field label="Monthly cost">
              <Input name="monthlyCost" type="number" step="0.01" />
            </Field>
          </div>
          {tab === "vm" ? (
            <Field label="Assign to VM">
              <Select name="machineId" defaultValue="">
                <option value="" />
                {machines.map((machine) => (
                  <option key={machine.id} value={machine.id}>
                    {machineOptionLabel(machine)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Notes">
            <Textarea name="notes" rows={2} />
          </Field>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(assignRow)}
        onClose={() => setAssignRow(null)}
        title={
          assignRow?.dolphinAssignments[0]
            ? "Rotate connection proxy"
            : "Assign connection proxy"
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssignRow(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              form="assign-dolphin-proxy-form"
              type="submit"
              disabled={pending}
            >
              Save
            </Button>
          </>
        }
      >
        <form
          id="assign-dolphin-proxy-form"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!assignRow) return;
            const fd = new FormData(e.currentTarget);
            const dolphinId = String(fd.get("dolphinId") || "");
            const reason = String(fd.get("reason") || "");
            startTransition(async () => {
              const res = await rotateDolphinConnectionProxyAction(dolphinId, {
                proxyId: assignRow.id,
                reason,
              });
              if (!res.ok) setError(res.error);
              else {
                setAssignRow(null);
                router.refresh();
              }
            });
          }}
        >
          <p className="text-sm text-muted">
            Proxy <span className="font-mono text-ink">{assignRow?.ip}</span>
          </p>
          <Field label="Dolphin account">
            <Select
              name="dolphinId"
              required
              defaultValue={
                assignRow?.dolphinAssignments[0]?.dolphinId || ""
              }
              key={assignRow?.id || "assign"}
            >
              <option value="" />
              {dolphins.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.accountName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reason">
            <Input name="reason" required />
          </Field>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(editRow)}
        scrollBody
        onClose={() => setEditRow(null)}
        title="Edit proxy"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditRow(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              form="edit-proxy-form"
              type="submit"
              disabled={pending}
            >
              Save
            </Button>
          </>
        }
      >
        {editRow ? (
          <form
            id="edit-proxy-form"
            key={editRow.id}
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const renewalRaw = String(fd.get("renewalDate") || "");
              const machineId =
                tab === "vm" && editRow.availability !== "RETIRED"
                  ? String(fd.get("machineId") || "") || null
                  : undefined;
              startTransition(async () => {
                const res = await updateProxyDetailsAction(editRow.id, {
                  renewalDate: renewalRaw || null,
                  reminderName: tab === "vm" ? String(fd.get("reminderName") || "") || null : undefined,
                  machineId,
                });
                if (!res.ok) setError(res.error);
                else {
                  setEditRow(null);
                  setError(null);
                  router.refresh();
                }
              });
            }}
          >
            <p className="text-sm text-muted">
              Proxy <span className="font-mono text-ink">{editRow.ip}</span>
            </p>
            {tab === "vm" && (
              <Field label="Telegram name (optional, visible in reminders)">
                <Input name="reminderName" maxLength={48} defaultValue={editRow.reminderName || ""} />
              </Field>
            )}
            <Field label="Renewal date">
              <Input
                name="renewalDate"
                type="date"
                defaultValue={renewalInputValue(editRow.renewalDate)}
              />
            </Field>
            {tab === "vm" && editRow.availability !== "RETIRED" ? (
              <Field label="Assign to VM">
                <Select
                  name="machineId"
                  defaultValue={editRow.assignments[0]?.machineId || ""}
                >
                  <option value="" />
                  {machineChoices(machines, editRow).map((machine) => (
                    <option key={machine.id} value={machine.id}>
                      {machineOptionLabel(machine)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}

function machineChoices(machines: AssignableMachine[], row: Row): AssignableMachine[] {
  const byId = new Map(machines.map((machine) => [machine.id, machine]));
  const current = row.assignments[0]?.machine;
  if (current && !byId.has(current.id)) {
    byId.set(current.id, {
      id: current.id,
      vmid: current.vmid,
      displayName: current.displayName,
      company: current.company,
      server: { name: current.server.name },
    });
  }
  return Array.from(byId.values()).sort(
    (a, b) => a.vmid - b.vmid || a.id.localeCompare(b.id),
  );
}
