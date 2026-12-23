import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import { listDevices, revokeToken } from "@/bin/pair-store";

// GET /api/pair/devices  →  { devices: [{ token, deviceName, pairedAt, expiresAt }] }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const devices = listDevices().map(({ token, ...rest }) => ({
      token: token.slice(0, 8),
      ...rest,
    }));
    return NextResponse.json({ devices });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// DELETE /api/pair/devices?token=  →  { revoked }
export async function DELETE(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const partial = new URL(req.url).searchParams.get("token");
    if (!partial) {
      return NextResponse.json({ error: "token is required" }, { status: 400 });
    }
    // The listing only shows truncated tokens, so revocation matches the
    // prefix against the store's full tokens.
    const full = listDevices().find((device) => device.token.startsWith(partial));
    const revoked = full ? revokeToken(full.token) : false;
    return NextResponse.json({ revoked });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}