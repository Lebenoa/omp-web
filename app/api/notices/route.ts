import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import { activeNotices } from "@/lib/notice-store";

// GET /api/notices  →  { notices: GlobalNotice[] } (active only)
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    return NextResponse.json({ notices: activeNotices() });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}