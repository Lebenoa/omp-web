import { NextResponse } from "next/server";
import { readFileSync } from "fs";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { resolveShareHtml } from "@/lib/share-store";

/**
 * The public share page — deliberately NOT behind isApiRequestAllowed: the
 * whole point of a share link is that someone else's browser can open it.
 * Access control is the unguessable token and its expiry, nothing else.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    if (!/^[0-9a-f]{24}$/.test(token)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const resolved = resolveShareHtml(getAgentDir(), token);
    if (!resolved) {
      return NextResponse.json({ error: "Share not found or expired" }, { status: 404 });
    }
    const html = readFileSync(resolved.htmlPath, "utf8");
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}