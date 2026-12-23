import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import { getRpcSession, getFinalRpcSessionId } from "@/lib/rpc-manager";
import { snapshotExtensionSurface } from "@/lib/extension-surfaces";

// GET /api/extensions/surfaces?sessionId=  →  { available, extensions? }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const sessionId = new URL(req.url).searchParams.get("sessionId");
    if (!sessionId) {
      return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
    }
    const wrapper = getRpcSession(sessionId);
    if (!wrapper) {
      // No live in-process session means no extension runner to inspect; the
      // browser gets an honest "not loaded" rather than a stale file read.
      return NextResponse.json({ available: false });
    }
    await wrapper.waitUntilReady();
    const runner = wrapper.extensionRunner;
    if (!runner) {
      return NextResponse.json({ available: false });
    }
    const extensions = runner.getLoadedExtensions()
      .filter((extension): extension is { path: string } =>
        Boolean(extension) && typeof (extension as { path?: unknown }).path === "string")
      .map(snapshotExtensionSurface);
    return NextResponse.json({ available: true, extensions });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}