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
