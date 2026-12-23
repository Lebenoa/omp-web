import { NextResponse } from "next/server";
import { getRpcSession } from "@/lib/rpc-manager";
import { isApiRequestAllowed } from "@/lib/request-security";

/**
 * Record that the user inserted a composer prediction (TUI parity: the
 * SessionManager writes the acceptance into the session's prediction history,
 * tied to the offer ids returned by `/api/composer/predict`).
 */
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  const body = await req.json().catch(() => null) as
    | { sessionId?: unknown; offerId?: unknown }
    | null;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : null;
  const offerId = typeof body?.offerId === "number" && Number.isInteger(body.offerId) ? body.offerId : null;
  if (!sessionId || offerId === null) {
    return NextResponse.json({ error: "sessionId and offerId are required" }, { status: 400 });
  }
  const wrapper = getRpcSession(sessionId);
  if (!wrapper?.isAlive()) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  wrapper.inner.sessionManager.recordPredictionAcceptance(offerId);
  return NextResponse.json({ success: true });
}