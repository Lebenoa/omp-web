import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import {
  killTerminalSession,
  subscribeTerminalOutput,
  unsubscribeTerminalOutput,
  writeTerminalInput,
} from "@/lib/terminal";

// GET /api/terminal/[id]  →  SSE stream of pty output (the terminal's screen)
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const { id } = await params;
    let controllerRef: ReadableStreamDefaultController<string> | null = null;

    const stream = new ReadableStream<string>({
      start(controller) {
        controllerRef = controller;
        const { found, ended } = subscribeTerminalOutput(id, controller);
        if (!found) {
          controller.enqueue(`event: error\ndata: ${JSON.stringify("Terminal session not found")}\n\n`);
          controller.close();
          return;
        }
        if (ended) return; // exit already closed every reader; this one closes with it
        // Keep-alive so proxies don't time the stream out between bursts.
        const keepAlive = setInterval(() => {
          try {
            controller.enqueue(": ping\n\n");
          } catch {
            clearInterval(keepAlive);
          }
        }, 15_000);
        (controller as ReadableStreamDefaultController<string> & { __keepAlive?: NodeJS.Timeout }).__keepAlive = keepAlive;
      },
      cancel() {
        if (controllerRef) {
          unsubscribeTerminalOutput(id, controllerRef);
          clearInterval((controllerRef as ReadableStreamDefaultController<string> & { __keepAlive?: NodeJS.Timeout }).__keepAlive);
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/terminal/[id]  body: { data }  →  write pty input
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const { id } = await params;
    const body = await req.json().catch(() => null) as { data?: unknown } | null;
    const data = typeof body?.data === "string" ? body.data : null;
    if (data === null) {
      return NextResponse.json({ error: "data is required" }, { status: 400 });
    }
    const ok = writeTerminalInput(id, data);
    if (!ok) return NextResponse.json({ error: "Terminal session not found or exited" }, { status: 404 });
    return NextResponse.json({ accepted: true });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// DELETE /api/terminal/[id]  →  kill session
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const { id } = await params;
    const killed = killTerminalSession(id);
    if (!killed) return NextResponse.json({ error: "Terminal session not found" }, { status: 404 });
    return NextResponse.json({ killed: true });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}