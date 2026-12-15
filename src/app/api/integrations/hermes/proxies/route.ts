import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { parseRenewalDate } from "@/lib/services/proxies";
import { reminderName } from "@/lib/services/reminder-name";
import { isUuid, toDraft } from "@/lib/integrations/hermes-sync";
import { formatCalendarDate } from "@/lib/utils";
import { NextResponse } from "next/server";
import { hermesBearerAuthorized, listVmProxiesForHermes } from "@/lib/integrations/hermes-sync";

function calendarDay(value: Date | null): string | null {
  return value ? formatCalendarDate(value) : null;
}

function sameDraft(
  draft: { reminderName: string; renewalDate: Date | null },
  name: string,
  date: Date | null,
): boolean {
  return draft.reminderName === name && calendarDay(draft.renewalDate) === calendarDay(date);
}

/**
 * Server-to-server proxy list for Hermes.
 * Authorized only by the bearer token. A missing Sec-Fetch-Site header is
 * expected and is not a reason to reject a matching token.
 */
export async function GET(req: Request) {
  if (!hermesBearerAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const proxies = await listVmProxiesForHermes();
  return NextResponse.json(proxies);
}


// A draft is never assignable until the signed-in operator supplies real inventory data.
export async function POST(req: Request) {
  if (!hermesBearerAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !isUuid(body.id) ||
      Object.keys(body).sort().join(",") !== "id,reminderName,renewalDate") {
    return NextResponse.json({ error: "Invalid draft" }, { status: 400 });
  }
  try {
    const name = reminderName(body.reminderName);
    const date = parseRenewalDate(body.renewalDate);
    const row = await prisma.$transaction(async (tx) => {
      if (await tx.proxy.findUnique({ where: { id: body.id } })) {
        throw new AppError("Already completed", "CONFLICT", 409);
      }
      const existing = await tx.hermesProxyDraft.findUnique({ where: { id: body.id } });
      if (existing) {
        if (!sameDraft(existing, name, date)) {
          throw new AppError("Conflicting draft", "CONFLICT", 409);
        }
        return existing;
      }
      return tx.hermesProxyDraft.create({
        data: { id: body.id, reminderName: name, renewalDate: date },
      });
    }, { isolationLevel: "Serializable" });
    return NextResponse.json(toDraft(row), { status: 201 });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      (err.code === "P2002" || err.code === "P2034")
    ) {
      const existing = await prisma.hermesProxyDraft.findUnique({ where: { id: body.id } });
      const name = reminderName(body.reminderName);
      const date = parseRenewalDate(body.renewalDate);
      if (existing && sameDraft(existing, name, date)) {
        return NextResponse.json(toDraft(existing), { status: 201 });
      }
    }
    return NextResponse.json({ error: "Draft could not be saved" },
      { status: err instanceof AppError ? err.status : 500 });
  }
}
