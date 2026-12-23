import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import {
  deleteFeedback,
  listFeedback,
  renderFeedbackText,
  submitFeedback,
  type FeedbackKind,
} from "@/lib/feedback-store";

const KINDS: FeedbackKind[] = ["bug", "feature", "praise", "other"];

// GET /api/feedback  →  { tickets }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    return NextResponse.json({ tickets: listFeedback() });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/feedback  body: { kind, message, context? }  →  { ticket, text }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as {
      kind?: unknown;
      message?: unknown;
      context?: unknown;
    } | null;
    const kind = body !== null && KINDS.includes(body?.kind as FeedbackKind) ? body.kind as FeedbackKind : "other";
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (!message) {
      return NextResponse.json({ error: "message is required" }, { status: 400 });
    }
    const contextRecord = (body?.context ?? {}) as Record<string, unknown>;
    const ticket = submitFeedback({
      kind,
      message: message.slice(0, 8000),
      context: {
        appVersion: typeof contextRecord.appVersion === "string" ? contextRecord.appVersion : undefined,
        ompVersion: typeof contextRecord.ompVersion === "string" ? contextRecord.ompVersion : undefined,
        sessionCwd: typeof contextRecord.sessionCwd === "string" ? contextRecord.sessionCwd : undefined,
      },
    });
    return NextResponse.json({ ticket, text: renderFeedbackText(ticket) });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// DELETE /api/feedback?id=  →  { deleted }
export async function DELETE(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }
    return NextResponse.json({ deleted: deleteFeedback(id) });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}