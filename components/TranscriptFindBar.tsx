import { useEffect, useRef } from "react";

interface Props {
  query: string;
  onChange: (query: string) => void;
  /** Number of messages with at least one match. */
  count: number;
  /** 1-based position of the current match; 0 when there is none. */
  position: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

/**
 * The in-transcript find strip: input + match counter + prev/next/close.
 * Mounted only while find is open (autoFocus on mount). Enter jumps to the
 * next match, Shift+Enter to the previous, Escape closes.
 */
export function TranscriptFindBar({ query, onChange, count, position, onPrev, onNext, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) onPrev();
      else onNext();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const noMatches = query.trim().length > 0 && count === 0;

  return (
    <div className="transcript-find-bar" style={{ borderBottom: "1px solid var(--border)", background: "var(--bg-panel)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: 820, margin: "0 auto", padding: "7px 16px" }}>
        <svg className="transcript-find-icon" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <circle cx="6" cy="6" r="4.2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M9.3 9.3 L12.4 12.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Find in transcript"
          aria-label="Find in transcript"
          style={{
            flex: 1,
            minWidth: 0,
            background: "transparent",
            border: "none",
            outline: "none",
            color: "var(--text)",
            fontSize: 13,
          }}
        />
        <span
          className={noMatches ? "transcript-find-count is-empty" : "transcript-find-count"}
          style={{ fontSize: 12, color: noMatches ? "var(--danger)" : "var(--text-muted)", whiteSpace: "nowrap" }}
        >
          {noMatches ? "No matches" : count > 0 ? `${position}/${count}` : ""}
        </span>
        <button type="button" className="file-viewer-icon-button" aria-label="Previous match" onClick={onPrev}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M2.5 7.5 L6 4 L9.5 7.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="file-viewer-icon-button" aria-label="Next match" onClick={onNext}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M2.5 4.5 L6 8 L9.5 4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="file-viewer-icon-button" aria-label="Close find" onClick={onClose}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}