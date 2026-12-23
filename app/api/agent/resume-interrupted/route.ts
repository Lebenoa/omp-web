import { isApiRequestAllowed } from "@/lib/request-security";
import { sweepInterruptedSessions } from "@/lib/resume-sweep";

export const dynamic = "force-dynamic";

// POST /api/agent/resume-interrupted - dsh-style auto-resume: sessions a
// server restart cut mid-run are picked up where they died. Bounded by the
// sweep's recency window and the interrupted-tail classifier; idempotent per
// (session, mtime). Triggered by the UI once per page load.
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return new Response("Untrusted API request", { status: 403 });
  }
  try {
    return Response.json(await sweepInterruptedSessions());
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}