"use client";

import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useI18n } from "@/hooks/useI18n";

/**
 * The composer's dictation toggle. Chrome-only surface: unsupported browsers
 * hide it entirely, and a mic-permission refusal degrades to a labeled button
 * instead of a silent failure.
 */
export function VoiceInputButton({
  language,
  onTranscript,
}: {
  language: string;
  onTranscript: (text: string) => void;
}) {
  const { t } = useI18n();
  const { state, toggle, interim } = useVoiceInput(language, onTranscript);

  if (state === "unsupported") return null;

  const listening = state === "listening";
  return (
    <button
      onClick={toggle}
      title={listening ? t("voice.stop") : t("voice.start")}
      aria-label={listening ? t("voice.stop") : t("voice.start")}
      aria-pressed={listening}
      style={{
        flexShrink: 0,
        alignSelf: "flex-end",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 32,
        height: 32,
        borderRadius: 8,
        border: `1px solid ${state === "error" ? "var(--danger)" : "var(--border)"}`,
        background: listening ? "rgba(239,68,68,0.14)" : "var(--bg-panel)",
        color: state === "error" ? "var(--danger)" : listening ? "#ef4444" : "var(--text-muted)",
        cursor: "pointer",
        padding: 0,
        position: "relative",
        transition: "background 0.12s, color 0.12s",
      }}
    >
      {listening && (
        <span style={{ position: "absolute", inset: -4, borderRadius: 10, border: "1px solid rgba(239,68,68,0.5)", animation: "pulse-ring 1.2s ease-out infinite" }} />
      )}
      {interim && listening && (
        <style>{`@keyframes pulse-ring { 0% { transform: scale(0.8); opacity: 1; } 100% { transform: scale(1.15); opacity: 0; } }`}</style>
      )}
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="22" />
      </svg>
    </button>
  );
}