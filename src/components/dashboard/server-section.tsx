"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { linkSubscriptionServerAction, renewSubscriptionAction } from "@/lib/actions";
import { suggestedRenewalDate } from "@/lib/calendar";
import type { DashboardData } from "@/lib/dashboard";
import { cn } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";
import { ServerRackIllustration } from "./server-rack-illustration";

type ServerRow = DashboardData["servers"][number];

const URGENCY = {
  calm: "text-[#077953]",
  soon: "text-[#9a5b16]",
  urgent: "text-[#9b3b3b]",
  expired: "text-[#9b3b3b]",
  unknown: "text-muted",
} as const;

export function ServerSection({
  servers,
  inventoryServers,
  today,
}: {
  servers: ServerRow[];
  inventoryServers: DashboardData["inventoryServers"];
  today: string;
}) {
  const router = useRouter();
  const [renewing, setRenewing] = useState<ServerRow | null>(null);
  const [linking, setLinking] = useState<ServerRow | null>(null);
  const [date, setDate] = useState("");
  const [serverId, setServerId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  function openRenew(server: ServerRow) {
    setError("");
    setRenewing(server);
    const suggested = suggestedRenewalDate(server.expirationDate, today);
    const minimum = server.expirationDate ? nextDay(server.expirationDate) : today;
    setDate(suggested < minimum ? minimum : suggested);
  }

  function openLink(server: ServerRow) {
    setError("");
    setServerId(inventoryServers[0]?.id ?? "");
    setLinking(server);
  }

  async function confirmRenew() {
    if (!renewing || busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    const result = await renewSubscriptionAction(renewing.id, date, renewing.updatedAt);
    busy.current = false;
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`${renewing.name} renewed.`);
    setRenewing(null);
    router.refresh();
  }

  async function confirmLink() {
    if (!linking || busy.current || !serverId) return;
    busy.current = true;
    setPending(true);
    setError("");
    const result = await linkSubscriptionServerAction(linking.id, serverId, linking.updatedAt);
    busy.current = false;
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`${linking.name} linked.`);
    setLinking(null);
    router.refresh();
  }

  return (
    <section className="server-card rounded-[15px] border border-[#e4e7e6] bg-white px-[18px] pb-1 shadow-[0_2px_6px_#14232006]">
      <div className="flex h-[52px] items-center gap-[9px]">
        <h2 className="text-[17px] font-semibold tracking-[-0.4px]">Servers</h2>
        <span className="rounded-[14px] bg-[#e2f8ef] px-[7px] py-[3px] text-xs font-medium text-[#126346]">
          {servers.length}
        </span>
      </div>
      {notice ? (
        <p role="status" className="pb-2 text-sm text-[#087859]">{notice}</p>
      ) : null}
      {servers.length === 0 ? (
        <p className="border-t border-[#eceded] py-4 text-sm text-muted">No servers yet.</p>
      ) : (
        <ul>
          {servers.map((server, index) => (
            <li key={server.id} className="server-row relative border-t border-[#eceded]">
              {server.href ? (
                <Link
                  href={server.href}
                  aria-label={`View machines on ${server.name}`}
                  className="absolute inset-0 z-0 rounded-lg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#078661]"
                />
              ) : null}
              <div className="server-info pointer-events-none relative z-[1]">
                <ServerRackIllustration variant={index} />
                <ServerIdentity
                  name={server.name}
                  linked={Boolean(server.href)}
                  detail={
                    server.href ? (
                      server.vmLabel
                    ) : (
                      <button
                        type="button"
                        className="pointer-events-auto text-[13px] text-[#64706c] underline-offset-2 hover:text-[#067656] hover:underline"
                        onClick={() => openLink(server)}
                      >
                        Link server
                      </button>
                    )
                  }
                />
              </div>
              <div className={cn("server-expires pointer-events-none relative z-[1]", server.urgency === "unknown" ? "text-muted" : "text-ink")}>
                <span className={server.urgency === "urgent" || server.urgency === "expired" ? URGENCY[server.urgency] : undefined}>
                  {server.dateLabel}
                </span>
                {server.urgency === "unknown" ? null : (
                  <span className={cn("server-days", URGENCY[server.urgency])}>{server.daysLabel}</span>
                )}
              </div>
              <button
                type="button"
                aria-label={`Renew ${server.name}`}
                onClick={() => openRenew(server)}
                className="server-renew relative z-[1] inline-flex items-center justify-center gap-[7px] rounded-lg border border-[#c6e9db] bg-[#edfbf5] px-[13px] py-[9px] text-sm font-medium text-[#08674d] hover:bg-[#cff7e8]"
              >
                <RenewIcon />
                Renew
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={renewing !== null}
        onClose={() => { if (!pending) setRenewing(null); }}
        title={renewing ? `Renew ${renewing.name}` : "Renew"}
        panelClassName="max-w-[390px]"
        footer={
          <>
            <button type="button" className="rounded-lg border border-[#d7dedb] bg-white px-3 py-2 text-sm text-[#34423e]" onClick={() => setRenewing(null)} disabled={pending}>
              Cancel
            </button>
            <button type="button" className="rounded-lg border border-[#c6e9db] bg-[#bcf3de] px-3 py-2 text-sm font-medium text-[#08674d] disabled:opacity-60" onClick={confirmRenew} disabled={pending || !date}>
              {pending ? "Renewing…" : "Confirm renewal"}
            </button>
          </>
        }
      >
        {renewing ? (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void confirmRenew();
            }}
          >
            <p className="text-sm leading-relaxed text-[#64706c]">
              {renewing.expirationDate
                ? `Current expiration · ${renewing.dateLabel.replace(/^Expires /, "")}`
                : "Current expiration · No expiration date"}
            </p>
            <label className="grid gap-2 text-sm font-semibold" htmlFor="server-renew-date">
              New expiration date
              <input
                id="server-renew-date"
                type="date"
                required
                value={date}
                min={renewing.expirationDate ? nextDay(renewing.expirationDate) : undefined}
                onChange={(event) => setDate(event.target.value)}
                className="rounded-lg border border-[#cbd4cf] px-3 py-2.5 font-normal"
              />
            </label>
            {error ? <p className="text-sm text-[#9b3b3b]">{error}</p> : null}
          </form>
        ) : null}
      </Dialog>

      <Dialog
        open={linking !== null}
        onClose={() => { if (!pending) setLinking(null); }}
        title={linking ? `Link ${linking.name}` : "Link server"}
        panelClassName="max-w-[390px]"
        footer={
          <>
            <button type="button" className="rounded-lg border border-[#d7dedb] bg-white px-3 py-2 text-sm text-[#34423e]" onClick={() => setLinking(null)} disabled={pending}>
              Cancel
            </button>
            <button type="button" className="rounded-lg border border-[#c6e9db] bg-[#bcf3de] px-3 py-2 text-sm font-medium text-[#08674d] disabled:opacity-60" onClick={confirmLink} disabled={pending || !serverId}>
              {pending ? "Linking…" : "Link server"}
            </button>
          </>
        }
      >
        {linking ? (
          <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void confirmLink(); }}>
            <p className="text-sm leading-relaxed text-[#64706c]">
              Choose an existing inventory server. This does not create a server or match by name.
            </p>
            {inventoryServers.length === 0 ? (
              <p className="text-sm text-muted">No unlinked inventory servers are available.</p>
            ) : (
              <label className="grid gap-2 text-sm font-semibold" htmlFor="server-link">
                Inventory server
                <select
                  id="server-link"
                  value={serverId}
                  onChange={(event) => setServerId(event.target.value)}
                  className="rounded-lg border border-[#cbd4cf] px-3 py-2.5 font-normal"
                >
                  {inventoryServers.map((server) => (
                    <option key={server.id} value={server.id}>{server.name}</option>
                  ))}
                </select>
              </label>
            )}
            {error ? <p className="text-sm text-[#9b3b3b]">{error}</p> : null}
          </form>
        ) : null}
      </Dialog>
    </section>
  );
}

function ServerIdentity({ name, detail, linked = false }: { name: string; detail: React.ReactNode; linked?: boolean }) {
  return (
    <span className="min-w-0">
      <span className="server-name flex items-center gap-1.5 text-base font-semibold tracking-[-0.2px]">
        <span className="truncate">{name}</span>
        {linked ? <ArrowIcon /> : null}
      </span>
      <span className="server-detail mt-[7px] block text-[13px] text-[#64706c]">{detail}</span>
    </span>
  );
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" className="server-arrow h-3.5 w-3.5 shrink-0 text-[#899390]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 18L18 6M7 6h11v11" />
    </svg>
  );
}

function RenewIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[15px] w-[15px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 4v6h-6M4 20v-6h6M20 10a8.3 8.3 0 0 0-15-3m-1 7a8.3 8.3 0 0 0 15 3" />
    </svg>
  );
}

function nextDay(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + 1);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
