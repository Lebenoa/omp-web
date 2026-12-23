import { NextResponse } from "next/server";
import { cfgSpellingAutocomplete } from "@oh-my-pi/pi-coding-agent/modes/settings";
import { requestTextPrediction, syncTextPrediction } from "@oh-my-pi/pi-coding-agent/predict/client";
import { getSettingsForCwd } from "@/lib/omp-runtime";
import { isApiRequestAllowed } from "@/lib/request-security";

/**
 * While-typing word completion (the TUI's `spelling.autocomplete`, served by
 * the SDK's text-prediction daemon; `auto`/`ngram` run the n-gram engine that
 * learns from prompt history). Reports `{ suggestion: null }` on any failure
 * exactly like the TUI degrades to no ghost text.
 */
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  const body = await req.json().catch(() => null) as
    | { before?: unknown; prefix?: unknown; cwd?: unknown }
    | null;
  const before = typeof body?.before === "string" ? body.before : "";
  const prefix = typeof body?.prefix === "string" && body.prefix ? body.prefix : "";
  if (!prefix) {
    return NextResponse.json({ suggestion: null, engine: null });
  }
  const cwd = typeof body?.cwd === "string" && body.cwd ? body.cwd : undefined;
  const settings = cwd ? await getSettingsForCwd(cwd) : undefined;
  const configured = settings ? cfgSpellingAutocomplete.get(settings) : "auto";
  if (configured === "off") {
    return NextResponse.json({ suggestion: null, engine: "off" });
  }
  // `smollm`/`apple` resolve to ngram on the web for now: smollm needs its
  // model download + blend, apple is macOS-only — both are the daemon's job
  // and out of scope for a browser endpoint.
  const method = configured === "smollm" || configured === "apple" ? "ngram" : configured;
  try {
    syncTextPrediction();
    const result = await requestTextPrediction(method, before, prefix);
    return NextResponse.json({
      suggestion: result.suggestion?.suffix ?? null,
      engine: result.engine,
    });
  } catch {
    return NextResponse.json({ suggestion: null, engine: null });
  }
}