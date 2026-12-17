"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { CreditCard, Globe, Monitor, Server, Share2 } from "lucide-react";
import { renewProxyDateAction, renewSubscriptionAction } from "@/lib/actions";
import {
  addMonths,
  clampDayToMonth,
  dayMarkerCount,
  inRenewalWindow,
  monthGrid,
  monthStart,
  suggestedRenewalDate,
} from "@/lib/calendar";
import type { RenewalCategory, RenewalEvent } from "@/lib/dashboard";
import { cn, formatCalendarDateLong } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";

const CATEGORIES: { id: RenewalCategory | "all"; label: string; color: string }[] = [
  { id: "all", label: "All categories", color: "" },
  { id: "proxy", label: "Proxy", color: "#4976dc" },
  { id: "server", label: "Server", color: "#0e9d72" },
  { id: "dolphin", label: "Dolphin", color: "#9d57d8" },
  { id: "domain", label: "Domain", color: "#cb7c19" },
  { id: "device", label: "Device", color: "#138b99" },
  { id: "subscription", label: "Subscription", color: "#d35571" },
  { id: "other", label: "Other", color: "#74818d" },
];

const TONE: Record<RenewalEvent["tone"], string> = {
  expired: "bg-[#fde8e8] text-[#9b3b3b]",
  today: "bg-[#fde8e8] text-[#9b3b3b]",
  tomorrow: "bg-[#fff1df] text-[#9a5b16]",
  soon: "bg-[#fff6d8] text-[#8a6a12]",
  week: "bg-[#eef1f0] text-[#687175]",
  later: "bg-[#eef1f0] text-[#687175]",
  unknown: "bg-[#eef1f0] text-[#687175]",
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatLabel(iso: string, options: Intl.DateTimeFormatOptions) {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

export function RenewalSection({ events, today }: { events: RenewalEvent[]; today: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const view = params.get("panel") === "calendar" ? "calendar" : "list";
  const period = params.get("days") === "14" ? 14 : params.get("days") === "30" ? 30 : 7;
  const category = CATEGORIES.some((item) => item.id === params.get("kind")) ? params.get("kind") as RenewalCategory | "all" : "all";
  const month = /^\d{4}-\d{2}$/.test(params.get("month") || "") ? `${params.get("month")}-01` : monthStart(today);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get("day") || "") ? params.get("day")! : today;
  const [renewing, setRenewing] = useState<RenewalEvent | null>(null);
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  function write(next: { view?: "list" | "calendar"; period?: number; category?: string; month?: string; day?: string }) {
    const sp = new URLSearchParams(params.toString());
    const viewValue = next.view ?? view;
    const periodValue = next.period ?? period;
    const categoryValue = next.category ?? category;
    const monthValue = next.month ?? month;
    const dayValue = next.day ?? day;
    if (viewValue === "calendar") sp.set("panel", "calendar");
    else sp.delete("panel");
    if (periodValue === 7) sp.delete("days");
    else sp.set("days", String(periodValue));
    if (categoryValue === "all") sp.delete("kind");
    else sp.set("kind", categoryValue);
    if (monthValue === monthStart(today)) sp.delete("month");
    else sp.set("month", monthValue.slice(0, 7));
    if (dayValue === today) sp.delete("day");
    else sp.set("day", dayValue);
    const query = sp.toString();
    router.replace(query ? `/dashboard?${query}` : "/dashboard", { scroll: false });
  }

  const filtered = useMemo(() => {
    return events.filter((event) => category === "all" || event.category === category);
  }, [events, category]);
  const listed = filtered.filter((event) => inRenewalWindow(event.days, period));
  const cells = monthGrid(month);
  const chosen = filtered.filter((event) => event.date === day);

  function openRenew(event: RenewalEvent) {
    setError("");
    setRenewing(event);
    const suggested = suggestedRenewalDate(event.date, today);
    const minimum = nextDay(event.date);
    setDate(suggested < minimum ? minimum : suggested);
  }

  async function confirmRenew() {
    if (!renewing || pending) return;
    setPending(true);
    setError("");
    const result = renewing.source === "proxy"
      ? await renewProxyDateAction(renewing.id, date, renewing.updatedAt)
      : await renewSubscriptionAction(renewing.id, date, renewing.updatedAt);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`${renewing.title} renewed.`);
    setRenewing(null);
    router.refresh();
  }

  return (
    <section className="rounded-[14px] border border-line bg-surface px-4 py-3.5 shadow-soft">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[17px] font-semibold">Upcoming renewals</h2>
          <span className="rounded-full bg-mint-soft px-2 py-0.5 text-xs font-medium text-mint-text">{listed.length}</span>
        </div>
        <Link href="/subscriptions?view=upcoming" className="text-sm font-medium text-[#1f7a4d]">View all</Link>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-[#f1f3f2] p-0.5">
          {(["list", "calendar"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={view === item}
              onClick={() => write({ view: item })}
              className={cn("rounded-md px-2.5 py-1 text-sm capitalize", view === item ? "bg-white text-ink shadow-sm" : "text-muted")}
            >
              {item === "list" ? "List" : "Calendar"}
            </button>
          ))}
        </div>
        <label className="text-sm text-muted">
          <span className="sr-only">Category</span>
          <select
            aria-label="Category"
            value={category}
            onChange={(event) => write({ category: event.target.value })}
            className="rounded-lg border border-line bg-white px-2 py-1"
          >
            {CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        {view === "list" ? (
          <div className="flex gap-1">
            {[7, 14, 30].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={period === value}
                onClick={() => write({ period: value })}
                className={cn("rounded-lg px-2 py-1 text-sm", period === value ? "bg-[#d3f7e9] text-[#0b6044]" : "text-muted")}
              >
                {value} days
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {notice ? <p role="status" className="pb-2 text-sm text-[#087859]">{notice}</p> : null}
      {listed.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">No renewals in this selection.</p>
      ) : (
        <ul className="max-h-[420px] overflow-auto">
          {listed.map((event) => (
            <li key={`${event.source}-${event.id}`} className="border-t border-line first:border-t-0">
              <Link href={event.href} className="grid grid-cols-1 items-center gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
                <span className="flex min-w-0 items-center gap-3">
                  <EventIcon category={event.category} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{event.title}</span>
                    <span className="block truncate text-xs text-muted">{event.subtitle}</span>
                  </span>
                </span>
                <span className="text-sm text-muted sm:text-right">{event.dateLabel}</span>
                <span className={cn("w-fit rounded-full px-2.5 py-0.5 text-xs font-medium", TONE[event.tone])}>{event.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={view === "calendar"}
        onClose={() => write({ view: "list" })}
        title="Renewal calendar"
        scrollBody
        mobileFullScreen
        panelClassName="max-w-5xl sm:max-h-[calc(100dvh-2rem)] max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:max-w-none max-sm:rounded-none"
      >
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold">{formatLabel(month, { month: "long", year: "numeric" })}</h3>
              <div className="flex gap-1">
                <button type="button" aria-label="Previous month" className="rounded-lg border border-line px-2 py-1" onClick={() => {
                  const next = addMonths(month, -1);
                  write({ view: "calendar", month: next, day: clampDayToMonth(day, next) });
                }}>‹</button>
                <button type="button" className="rounded-lg border border-line px-2 py-1 text-sm" onClick={() => write({ view: "calendar", month: monthStart(today), day: today })}>Today</button>
                <button type="button" aria-label="Next month" className="rounded-lg border border-line px-2 py-1" onClick={() => {
                  const next = addMonths(month, 1);
                  write({ view: "calendar", month: next, day: clampDayToMonth(day, next) });
                }}>›</button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted">
              {WEEKDAYS.map((name) => <div key={name} className="py-1">{name}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((iso) => {
                const matches = filtered.filter((event) => event.date === iso);
                const markers = dayMarkerCount(matches.length);
                const outside = iso.slice(0, 7) !== month.slice(0, 7);
                return (
                  <button
                    key={iso}
                    type="button"
                    aria-label={`${formatLabel(iso, { month: "long", day: "numeric", year: "numeric" })}, ${matches.length} ${matches.length === 1 ? "renewal" : "renewals"}`}
                    aria-pressed={iso === day}
                    onClick={() => write({ view: "calendar", day: iso, month: monthStart(iso) })}
                    className={cn(
                      "min-h-[58px] rounded-lg border px-1 py-1 text-sm max-sm:min-h-[46px]",
                      iso === day ? "border-[#6bcda9] bg-[#d9faee] font-semibold text-[#075e42]" : "border-transparent",
                      iso === today && "text-[#047751] underline decoration-1 underline-offset-4",
                      outside && "text-[#adb6b2]",
                    )}
                  >
                    {Number(iso.slice(8, 10))}
                    <span className="mt-1 flex h-4 items-center justify-center gap-0.5 text-[10px]">
                      {matches.slice(0, markers.dots).map((event) => (
                        <i key={event.source + event.id} className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: colorFor(event.category) }} />
                      ))}
                      {markers.overflow > 0 ? `+${markers.overflow}` : null}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              {CATEGORIES.filter((item) => item.id !== "all").map((item) => (
                <span key={item.id} className="inline-flex items-center gap-1">
                  <i className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
                  {item.label}
                </span>
              ))}
            </div>
          </div>
          <aside className="border-t border-line pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              {formatLabel(day, { weekday: "long", month: "short", day: "numeric" })}
              <span className="rounded-full bg-[#e0f7ed] px-2 py-0.5 text-xs text-[#086649]">{chosen.length}</span>
            </h3>
            <div className="mt-2 max-h-80 space-y-2 overflow-auto">
              {chosen.length === 0 ? <p className="py-6 text-sm text-muted">No renewals on this date.</p> : chosen.map((event) => (
                <div key={`${event.source}-${event.id}`} className="flex items-center gap-2 border-b border-line py-2 last:border-0">
                  <EventIcon category={event.category} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{event.title}</div>
                    <div className="text-xs text-muted">{CATEGORIES.find((item) => item.id === event.category)?.label} · {formatCalendarDateLong(event.date)}</div>
                  </div>
                  <button type="button" className="rounded-lg border border-[#c6e9db] bg-[#edfbf5] px-2 py-1 text-xs font-medium text-[#08674d]" onClick={() => openRenew(event)}>Renew</button>
                </div>
              ))}
            </div>
            <Link href={`/subscriptions?new=1&date=${day}`} className="mt-3 inline-flex text-sm font-medium text-[#087553]">+ Add for this date</Link>
          </aside>
        </div>
      </Dialog>

      <Dialog
        open={renewing !== null}
        onClose={() => { if (!pending) setRenewing(null); }}
        title={renewing ? `Renew ${renewing.title}` : "Renew"}
        panelClassName="max-w-[390px]"
        footer={
          <>
            <button type="button" className="rounded-lg border border-[#d7dedb] bg-white px-3 py-2 text-sm" onClick={() => setRenewing(null)} disabled={pending}>Cancel</button>
            <button type="button" className="rounded-lg border border-[#c6e9db] bg-[#bcf3de] px-3 py-2 text-sm font-medium text-[#08674d] disabled:opacity-60" onClick={confirmRenew} disabled={pending || !date}>{pending ? "Renewing…" : "Confirm renewal"}</button>
          </>
        }
      >
        {renewing ? (
          <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void confirmRenew(); }}>
            <p className="text-sm text-muted">Current expiration · {formatCalendarDateLong(renewing.date)}</p>
            <label className="grid gap-2 text-sm font-semibold" htmlFor="calendar-renew-date">
              New expiration date
              <input id="calendar-renew-date" type="date" required value={date} min={nextDay(renewing.date)} onChange={(event) => setDate(event.target.value)} className="rounded-lg border border-[#cbd4cf] px-3 py-2 font-normal" />
            </label>
            <p className="text-sm text-muted">This updates the recorded expiration date.</p>
            {error ? <p className="text-sm text-[#9b3b3b]">{error}</p> : null}
          </form>
        ) : null}
      </Dialog>
    </section>
  );
}

function colorFor(category: RenewalCategory): string {
  return CATEGORIES.find((item) => item.id === category)?.color || "#74818d";
}

function EventIcon({ category }: { category: RenewalCategory }) {
  const className = "h-4 w-4";
  if (category === "proxy") return <Share2 className={cn(className, "text-[#4976dc]")} />;
  if (category === "server") return <Server className={cn(className, "text-[#0e9d72]")} />;
  if (category === "dolphin") return <Globe className={cn(className, "text-[#9d57d8]")} />;
  if (category === "device") return <Monitor className={cn(className, "text-[#138b99]")} />;
  return <CreditCard className={cn(className, "text-[#d35571]")} />;
}

function nextDay(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + 1));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
