import { Prisma, type SubscriptionCategory } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { hermesBearerAuthorized } from "@/lib/integrations/hermes-sync";
import { isUuid } from "@/lib/integrations/hermes-sync";
import { toHermesSubscription } from "@/lib/dashboard";
import { importHermesRow, type ImportRow } from "@/lib/services/subscriptions";
import { parseRenewalDate } from "@/lib/services/proxies";
import { formatCalendarDate } from "@/lib/utils";
import { NextResponse } from "next/server";

const CATEGORIES = new Set<SubscriptionCategory>([
  "SERVER",
  "DOLPHIN",
  "DEVICE",
  "DOMAIN",
  "GENERIC",
  "OTHER",
  "PROXY_RECORD",
]);

export async function GET(req: Request) {
  if (!hermesBearerAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const rows = await prisma.subscription.findMany({
    where: { status: { in: ["ACTIVE", "PAUSED"] } },
    orderBy: { updatedAt: "asc" },
  });
  return NextResponse.json(rows.map(toHermesSubscription));
}

export async function POST(req: Request) {
  if (!hermesBearerAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (
    !body ||
    typeof body.id !== "string" ||
    !isUuid(body.id) ||
    typeof body.displayName !== "string" ||
    typeof body.category !== "string" ||
    !CATEGORIES.has(body.category) ||
    !("expirationDate" in body)
  ) {
    return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  }
  try {
    const row = await prisma.$transaction(async (tx) => {
      const existing = await tx.subscription.findUnique({ where: { id: body.id } });
      if (existing) return existing;
      return tx.subscription.create({
        data: {
          id: body.id,
          displayName: body.displayName.trim(),
          category: body.category,
          expirationDate: parseRenewalDate(
            body.expirationDate === null ? null : String(body.expirationDate),
          ),
          reminderMode: "global",
          status: body.expirationDate ? "ACTIVE" : "PAUSED",
          externalSource: "hermes",
          hermesItemId:
            typeof body.hermesItemId === "number" && Number.isInteger(body.hermesItemId)
              ? body.hermesItemId
              : null,
        },
      });
    });
    const same =
      row.displayName === body.displayName.trim() &&
      row.category === body.category &&
      (row.expirationDate ? formatCalendarDate(row.expirationDate) : null) ===
        (body.expirationDate ? String(body.expirationDate).slice(0, 10) : null);
    if (!same) {
      return NextResponse.json({ error: "Conflicting subscription" }, { status: 409 });
    }
    return NextResponse.json(toHermesSubscription(row), { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.subscription.findUnique({ where: { id: body.id } });
      if (existing) return NextResponse.json(toHermesSubscription(existing), { status: 201 });
    }
    return NextResponse.json(
      { error: "Subscription could not be saved" },
      { status: err instanceof AppError ? err.status : 500 },
    );
  }
}

export async function PUT(req: Request) {
  if (!hermesBearerAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body || !Array.isArray(body.rows)) {
    return NextResponse.json({ error: "Invalid inventory" }, { status: 400 });
  }
  const results = [];
  for (const row of body.rows as ImportRow[]) {
    results.push({ hermesItemId: row?.hermesItemId ?? null, ...(await importHermesRow(row)) });
  }
  return NextResponse.json({ results });
}
