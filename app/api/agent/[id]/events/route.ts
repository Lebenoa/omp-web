import { resolveSessionPath } from "@/lib/session-reader";
import { getRpcSession, startRpcSession, type AgentEvent } from "@/lib/rpc-manager";
import { isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const OMITTED_EVENT_TYPES = new Set(["turn_start", "turn_end", "tool_execution_update"]);

function toClientEvent(event: AgentEvent): AgentEvent | null {
  if (OMITTED_EVENT_TYPES.has(event.type)) return null;
  if (event.type === "message_update") {
    const clientEvent = { ...event };
    delete clientEvent.assistantMessageEvent;
    return clientEvent;
  }
  if (event.type === "agent_end") return { type: "agent_end" };
  return event;
}

// GET /api/agent/[id]/events - SSE stream of agent events
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isApiRequestAllowed(req)) {
    return new Response("Untrusted API request", { status: 403 });
  }


  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      const encode = (data: unknown) => {
        // The browser may have disconnected while the wrapper was starting;
        // enqueue can throw once the controller is closed.
        try {
          const text = `data: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(text));
        } catch {
          // controller already closed
        }
      };

      // Respond immediately, then initialize the wrapper inside the stream.
      // The first request after a server restart cold-starts the session
      // (open + extension init), which can take far longer than the client's
      // connect timeout — a stream that only begins once that finishes made
      // the browser give up before the HTTP response ever arrived. The
      // `connected` frame below is the readiness signal; the client waits on
      // it, not on the connection itself, so a slow cold start is now
      // invisible: the connection is open, and the frame lands when ready.
      void (async () => {
        let session = getRpcSession(id);
        if (!session || !session.isAlive()) {
          try {
            const filePath = await resolveSessionPath(id);
            if (!filePath) {
              encode({ type: "error", message: "Session not found" });
              controller.close();
              return;
            }
            ({ session } = await startRpcSession(id, filePath, undefined));
          } catch {
            encode({ type: "error", message: "Failed to start agent" });
            controller.close();
            return;
          }
        }
        if (controller.desiredSize === null) return; // client disconnected

        // Ready signal
        encode({ type: "connected", sessionId: session.sessionId, runtimeId: session.runtimeId });

        const unsubscribe = session.onEvent((event) => {
          const clientEvent = toClientEvent(event);
          if (clientEvent) encode(clientEvent);
        });

        // Heartbeat every 30s to prevent server/proxy timeout (Next.js default ~120-150s)
        const heartbeat = setInterval(() => {
          encode(":\n\n");
        }, 30_000);

        // Cleanup when client disconnects
        const cleanup = () => {
          clearInterval(heartbeat);
          unsubscribe();
          controller.close();
        };

        // Detect client disconnect via abort signal
        req.signal?.addEventListener("abort", cleanup, { once: true });
      })();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
