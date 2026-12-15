import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import {
  hermesBearerAuthorized,
  isUuid,
  toHermesProxy,
} from "@/lib/integrations/hermes-sync";
import { updateProxyRenewalDate } from "@/lib/services/proxies";
import { prisma } from "@/lib/db";

/**
 * Update only the renewal date of a VM-kind proxy.
 * A wrong bearer token is rejected even if Sec-Fetch-Site is present.
 */
export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!hermesBearerAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || !("renewalDate" in record)) {
    return NextResponse.json(
      { error: "Only renewalDate can be updated" },
      { status: 400 },
    );
  }

  try {
    await updateProxyRenewalDate(id, record.renewalDate, null, {
      vmKindOnly: true,
      hermes: true,
    });
  } catch (err) {
    if (err instanceof AppError) {
      const status = err.status === 404 ? 404 : 400;
      return NextResponse.json({ error: err.message }, { status });
    }
    return NextResponse.json({ error: "Unexpected error" }, { status: 500 });
  }

  const proxy = await prisma.proxy.findUnique({
    where: { id },
    include: {
      assignments: {
        where: { endedAt: null },
        include: { machine: { include: { server: true } } },
        take: 1,
      },
    },
  });
  if (!proxy || proxy.kind !== "VM") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(toHermesProxy(proxy));
}
