import { NextResponse } from "next/server";
import {
  cfgComposerPredictionAlternatives,
  cfgComposerPredictionTimeoutMs,
} from "@oh-my-pi/pi-coding-agent/modes/settings";
import {
  COMPOSER_PREDICTION_USAGE_PURPOSE,
  MAX_PREDICTION_CHOICES,
  parseComposerPrediction,
  parseComposerPredictions,
  renderComposerPredictionPrompt,
} from "@oh-my-pi/pi-coding-agent/session/composer-prediction";
import { getRpcSession } from "@/lib/rpc-manager";
import { getSettingsForCwd } from "@/lib/omp-runtime";
import { isApiRequestAllowed } from "@/lib/request-security";

/**
 * Post-turn next-prompt prediction (the TUI's `composer.predictions`): a quiet
 * ephemeral side turn against the live session — same model, same context
 * prefix, so it reuses the prompt cache — asking for the user's likely next
 * message. Only runs on an already-materialized session that is idle; never
 * spawns or bill a session just to predict, and any failure surfaces no
 * choices (the composer just shows nothing, like the TUI's quiet degrade).
 */
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  const body = await req.json().catch(() => null) as { sessionId?: unknown } | null;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : null;
  if (!sessionId) {
    return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
  }

  const wrapper = getRpcSession(sessionId);
  if (!wrapper?.isAlive() || wrapper.inner.isStreaming || wrapper.inner.isCompacting) {
    return NextResponse.json({ choices: [] });
  }

  const settings = await getSettingsForCwd(undefined);
  const alternatives = cfgComposerPredictionAlternatives.get(settings);
  const timeoutMs = cfgComposerPredictionTimeoutMs.get(settings);

  try {
    const { replyText } = await wrapper.inner.runEphemeralTurn({
      promptText: renderComposerPredictionPrompt(alternatives),
      // No explicit cap: the TUI only sends one when the context can prove it
      // fits — an unconditional cap could be rejected by the provider. The
      // reply is short because the prompt demands it (minimizeEffort).
      minimizeEffort: true,
      // The SDK journals every billed attempt as a `model_usage` row under
      // this purpose (same name the TUI's ComposerPredictionController uses),
      // so predictions show up in /stats exactly like TUI ones.
      purpose: COMPOSER_PREDICTION_USAGE_PURPOSE,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const choices = alternatives
      ? (parseComposerPredictions(replyText, MAX_PREDICTION_CHOICES) ?? [])
      : parseComposerPrediction(replyText) ? [parseComposerPrediction(replyText)!] : [];
    // Journal the offered alternatives in rank order so an acceptance can be
    // recorded against this turn's history later (TUI parity).
    const leafId = wrapper.inner.sessionManager.getLeafId();
    const offerIds = leafId && choices.length
      ? wrapper.inner.sessionManager.recordPredictionOffers(leafId, choices)
      : undefined;
    return NextResponse.json({
      choices,
      offerIds: offerIds ? Array.from(offerIds) : [],
    });
  } catch {
    // Timeout, cancelled or a failed side turn: no prediction to show.
    return NextResponse.json({ choices: [], offerIds: [] });
  }
}