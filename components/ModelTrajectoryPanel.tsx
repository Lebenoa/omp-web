import { useMemo } from "react";
import type { ModelSegment, ModelTrajectory } from "@/lib/model-trajectory";
import { resolveModelName } from "@/lib/model-trajectory";

const PALETTE = ["#e0a458", "#4f9cf9", "#e05d5d", "#59b87a", "#a06ee8", "#41c7c7"];

function colorForKey(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

function formatTime(timestamp: number | null): string {
  if (timestamp == null) return "–";
  const date = new Date(timestamp);
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

interface Props {
  trajectory: ModelTrajectory;
  modelNames?: Record<string, string>;
  onJumpToSeg: (fromIdx: number) => void;
  onClose: () => void;
}

/**
 * Model trajectory inspection: which model answered which part of the loaded
 * transcript. A mini timeline gives the proportional share per model; each row
 * jumps to the segment's first message through the shared anchor path.
 */
export function ModelTrajectoryPanel({ trajectory, modelNames, onJumpToSeg, onClose }: Props) {
  const { segments, switchCount } = trajectory;
  const totalMessages = segments.reduce((sum, segment) => sum + segment.messageCount, 0);
  const share = useMemo(() => {
    const max = Math.max(1, totalMessages);
    return segments.map((segment) => segment.messageCount / max);
  }, [segments, totalMessages]);

  return (
    <div
      role="dialog"
      aria-label="Model trajectory"
      style={{
        position: "absolute",
        top: 44,
        right: 12,
        zIndex: 50,
        width: 320,
        maxHeight: "60vh",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "var(--bg-panel)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        boxShadow: "0 10px 30px rgba(0, 0, 0, 0.35)",
        fontFamily: "var(--font-mono)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "10px 12px 6px" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}>Model trajectory</span>
        <button
          type="button"
          className="file-viewer-icon-button"
          aria-label="Close model trajectory"
          onClick={onClose}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div style={{ fontSize: 11, color: "var(--text-muted)", padding: "0 12px 8px" }}>
        {segments.length} segment{segments.length === 1 ? "" : "s"} · {switchCount} switch{switchCount === 1 ? "" : "es"} · {totalMessages} messages
      </div>
      {segments.length > 1 && (
        <div style={{ display: "flex", height: 5, margin: "0 12px 6px", borderRadius: 3, overflow: "hidden", gap: 1, background: "var(--bg-subtle)" }}>
          {segments.map((segment) => (
            <div key={segment.key} style={{ flex: share[segments.indexOf(segment)], background: colorForKey(segment.key) }} />
          ))}
        </div>
      )}
      <div style={{ overflowY: "auto", paddingBottom: 6 }}>
        {segments.map((segment: ModelSegment) => (
          <button
            key={segment.key}
            type="button"
            className="model-trajectory-row"
            onClick={() => onJumpToSeg(segment.fromIdx)}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              width: "100%",
              padding: "7px 12px",
              border: "none",
              background: "transparent",
              color: "var(--text)",
              cursor: "pointer",
              textAlign: "left",
              fontFamily: "var(--font-mono)",
            }}
          >
            <span
              aria-hidden="true"
              style={{ flexShrink: 0, width: 9, height: 9, marginTop: 4, borderRadius: "50%", background: colorForKey(segment.key) }}
            />
            <span style={{ minWidth: 0, flex: 1 }}>
              <span style={{ display: "block", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {resolveModelName(segment, modelNames)}
              </span>
              <span style={{ display: "block", fontSize: 10.5, color: "var(--text-muted)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {formatTime(segment.startTime)} → {formatTime(segment.endTime)} · {segment.messageCount} msg{segment.messageCount === 1 ? "" : "s"} · {segment.userTurnCount} turn{segment.userTurnCount === 1 ? "" : "s"}
              </span>
            </span>
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true" style={{ flexShrink: 0, marginTop: 4, color: "var(--text-dim)" }}>
              <path d="M4 2.5 L8 6 L4 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}