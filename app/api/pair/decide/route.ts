import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import { decidePairing } from "@/bin/pair-store";

// POST /api/pair/decide  body: { code, approve } — desktop-side, authenticated.
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { code?: unknown; approve?: unknown } | null;
    if (typeof body?.code !== "string" || !/^[0-9A-Z]{8}$/.test(body.code)) {
      return NextResponse.json({ error: "code is required" }, { status: 400 });
    }
    const result = decidePairing(body.code.toUpperCase(), body.approve === true);
    if (!result.ok) {
      return NextResponse.json({ error: `Pairing ${result.reason}` }, { status: 404 });
    }
    return NextResponse.json({ approved: result.approved });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}