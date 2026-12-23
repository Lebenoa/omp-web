import { NextResponse } from "next/server";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { isApiRequestAllowed } from "@/lib/request-security";
import { exportSession, resolveExportTarget } from "@/lib/session-export";
import {
  createShare,
  listShares,
  normalizeTtlDays,
  pruneExpiredShares,
  revokeShare,
  shareHtmlPath,
  sharesDir,
} from "@/lib/share-store";
import { mkdirSync } from "fs";

// GET /api/shares  →  { shares: ShareRecord[] } (expired ones pruned)
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const agentDir = getAgentDir();
    pruneExpiredShares(agentDir);
    return NextResponse.json({ shares: listShares(agentDir) });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/shares  body: { sessionId, title?, ttlDays? }  →  { share, url }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { sessionId?: unknown; title?: unknown; ttlDays?: unknown } | null;
    const sessionId = typeof body?.sessionId === "string" && body.sessionId ? body.sessionId : null;
    if (!sessionId) {
      return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
    }
    const ttlDays = normalizeTtlDays(body?.ttlDays);
    if (ttlDays === undefined && body?.ttlDays !== undefined && body?.ttlDays !== null && body?.ttlDays !== "") {
      return NextResponse.json({ error: "ttlDays must be an integer between 1 and 365, or null" }, { status: 400 });
    }

    const filePath = await resolveExportTarget(sessionId);
    if (!filePath) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const agentDir = getAgentDir();
    // Snapshot the standalone export once; the link never changes afterwards.
    mkdirSync(sharesDir(agentDir), { recursive: true });
    const share = createShare(agentDir, {
      sessionId,
      title: typeof body?.title === "string" && body.title ? body.title.slice(0, 120) : "Shared session",
      ttlDays,
    });
    const htmlPath = shareHtmlPath(agentDir, share.token);
    await exportSession(filePath, htmlPath);

    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost";
    const protocol = req.headers.get("x-forwarded-proto") ?? "http";
    const url = `${protocol}://${host}/share/${share.token}`;
    return NextResponse.json({ share, url });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// DELETE /api/shares  body: { token }  →  { revoked: boolean }
export async function DELETE(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { token?: unknown } | null;
    const token = typeof body?.token === "string" && body.token ? body.token : null;
    if (!token) {
      return NextResponse.json({ error: "token is required" }, { status: 400 });
    }
    const revoked = revokeShare(getAgentDir(), token);
    return NextResponse.json({ revoked });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}