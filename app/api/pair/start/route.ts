import { NextResponse } from "next/server";
import { isApiRequestAllowed, isLoopbackHostname } from "@/lib/request-security";
import { createPairing } from "@/bin/pair-store";

// POST /api/pair/start  →  { code, url, qrDataUrl, loopback }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { deviceName?: unknown } | null;
    const deviceName = typeof body?.deviceName === "string" && body.deviceName.trim()
      ? body.deviceName.trim().slice(0, 40)
      : "phone";

    const origin = req.headers.get("x-forwarded-proto") === "https" ? "https" : "http";
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost";
    const code = createPairing(deviceName);
    const url = `${origin}://${host}/pair/${code}`;

    let qrDataUrl: string | null = null;
    try {
      const QRCode = (await import("qrcode")) as typeof import("qrcode");
      qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: "M" });
    } catch {
      // QR rendering is best-effort; the code is still shown as text.
    }

    const urlHost = host.split(":")[0].replace(/^\[|\]$/g, "").toLowerCase();
    return NextResponse.json({ code, url, qrDataUrl, loopback: isLoopbackHostname(urlHost) });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}