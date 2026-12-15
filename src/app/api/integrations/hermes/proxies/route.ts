import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { parseRenewalDate } from "@/lib/services/proxies";
import { reminderName } from "@/lib/services/reminder-name";
import { isUuid, toDraft } from "@/lib/integrations/hermes-sync";
import { NextResponse } from "next/server";
import { hermesBearerAuthorized, listVmProxiesForHermes } from "@/lib/integrations/hermes-sync";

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
      const draft = await tx.hermesProxyDraft.upsert({
        where: { id: body.id }, update: {},
        create: { id: body.id, reminderName: name, renewalDate: date },
      });
      if (draft.reminderName !== name || draft.renewalDate?.getTime() !== date?.getTime()) {
        throw new AppError("Conflicting draft", "CONFLICT", 409);
      }
      return draft;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json(toDraft(row), { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: "Draft could not be saved" },
      { status: err instanceof AppError ? err.status : 500 });
  }
}
