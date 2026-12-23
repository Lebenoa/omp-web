import { NextResponse } from "next/server";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { isApiRequestAllowed } from "@/lib/request-security";
import { clearAllApprovalGrants, listApprovalGrants, revokeApprovalGrant } from "@/lib/approval-grants";

// GET /api/permissions  →  { grants: [{ key, tool, approvedAt }] }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const grants = listApprovalGrants(getAgentDir());
    return NextResponse.json({ grants });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// DELETE /api/permissions  body: { key }  →  { revoked: boolean }
export async function DELETE(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { key?: unknown } | null;
    const key = typeof body?.key === "string" && body.key ? body.key : null;
    if (!key) {
      return NextResponse.json({ error: "key is required" }, { status: 400 });
    }
    const revoked = revokeApprovalGrant(getAgentDir(), key);
    return NextResponse.json({ revoked });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/permissions  body: { clearAll: true }  →  { cleared: true }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { clearAll?: unknown } | null;
    if (body?.clearAll !== true) {
      return NextResponse.json({ error: "clearAll must be true" }, { status: 400 });
    }
    clearAllApprovalGrants(getAgentDir());
    return NextResponse.json({ cleared: true });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}