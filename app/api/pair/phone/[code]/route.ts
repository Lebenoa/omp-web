import { NextResponse } from "next/server";
import { consumePairing } from "@/bin/pair-store";

// GET /api/pair/phone/<code>  — the phone's one-shot poll. An approved answer
// carries the device token as a Set-Cookie (same host, so it lands for the
// whole app); pending/denied/expired answer without anything.
export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params;
    if (!/^[0-9A-Z]{8}$/.test(code)) {
      return NextResponse.json({ status: "expired" });
    }
    const outcome = consumePairing(code);
    if (outcome.status !== "approved" || !outcome.token) {
      return NextResponse.json({ status: outcome.status });
    }
    const response = NextResponse.json({ status: "approved" });
    response.cookies.set("omp_pair", outcome.token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}