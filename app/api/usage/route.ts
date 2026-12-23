import { NextResponse } from "next/server";
import { readFileSync } from "fs";
import { isApiRequestAllowed } from "@/lib/request-security";
import { listAllSessions } from "@/lib/session-reader";
import { aggregateSessionLines, mergeTotals, densitySeries } from "@/lib/usage-stats";

// GET /api/usage  →  { totals, days } — local usage aggregates over the store.
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const sessions = await listAllSessions();
    const parts = [];
    // Bound the read: the newest 200 sessions cover the surface's window,
    // and each file is read line-by-line (no context build).
    for (const session of sessions.slice(0, 200)) {
      try {
        const file = readFileSync(session.path, "utf8");
        parts.push(aggregateSessionLines(file.split("\n")));
      } catch {
        // A session file that vanished mid-listing is skipped.
      }
    }
    const merged = mergeTotals(...parts);
    return NextResponse.json({
      totals: { sessions: sessions.length, ...merged.totals },
      days: densitySeries(merged.days, 14),
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}