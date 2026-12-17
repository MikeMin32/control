import { Prisma, type SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { hermesBearerAuthorized } from "@/lib/integrations/hermes-sync";
import { toHermesSubscription } from "@/lib/dashboard";
import { logActivity } from "@/lib/activity";
import { parseRenewalDate } from "@/lib/services/proxies";
import { formatCalendarDate } from "@/lib/utils";
import { NextResponse } from "next/server";

const STATUSES = new Set<SubscriptionStatus>(["ACTIVE", "PAUSED", "ARCHIVED", "CANCELLED"]);

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  if (!hermesBearerAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }
  const keys = Object.keys(body).filter((key) => key !== "updatedAt").sort();
  const allowed = ["displayName", "expirationDate", "reminderMode", "status"];
  if (keys.length === 0 || keys.some((key) => !allowed.includes(key))) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }
  try {
    const current = await prisma.subscription.findUnique({ where: { id } });
    if (!current) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const restoring =
      (current.status === "ARCHIVED" || current.status === "CANCELLED") &&
      (body.status === "ACTIVE" || body.status === "PAUSED");
    if ((current.status === "ARCHIVED" || current.status === "CANCELLED") && !restoring) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (
      typeof body.updatedAt === "string" &&
      current.updatedAt.toISOString() !== new Date(body.updatedAt).toISOString()
    ) {
      return NextResponse.json({ error: "Stale update" }, { status: 409 });
    }
    const data: Prisma.SubscriptionUpdateInput = {};
    if ("displayName" in body) {
      if (typeof body.displayName !== "string" || !body.displayName.trim()) {
        throw new AppError("Invalid name");
      }
      data.displayName = body.displayName.trim();
    }
    if ("expirationDate" in body) {
      data.expirationDate = parseRenewalDate(body.expirationDate);
      if (current.status === "PAUSED" && body.expirationDate) data.status = "ACTIVE";
    }
    if ("reminderMode" in body) {
      if (!["global", "custom", "none"].includes(body.reminderMode)) {
        throw new AppError("Invalid reminder mode");
      }
      data.reminderMode = body.reminderMode;
    }
    if ("status" in body) {
      if (!STATUSES.has(body.status)) throw new AppError("Invalid status");
      data.status = body.status;
      data.archivedAt = body.status === "ARCHIVED" ? current.archivedAt ?? new Date() : null;
    }
    const updated = await prisma.subscription.update({ where: { id }, data });
    await logActivity(prisma, {
      type: "subscription.updated",
      message: `Updated subscription ${updated.displayName}`,
      metadata: {
        subscriptionId: id,
        source: "hermes",
        from: current.expirationDate ? formatCalendarDate(current.expirationDate) : null,
        to: updated.expirationDate ? formatCalendarDate(updated.expirationDate) : null,
      },
    });
    return NextResponse.json(toHermesSubscription(updated));
  } catch (err) {
    return NextResponse.json(
      { error: "Subscription could not be updated" },
      { status: err instanceof AppError ? err.status : 500 },
    );
  }
}
