"use client";

import { useI18n } from "@/hooks/useI18n";
import { getFileName } from "@/lib/file-paths";
import type { WrittenFile } from "@/lib/turn-written-files";
import { getFileIcon } from "./FileIcons";

const CHIP_STYLE: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: "2px 8px",
  fontSize: 12,
  fontFamily: "var(--font-mono)",
  color: "var(--text)",
  background: "var(--bg-subtle)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  overflow: "hidden",
};

const OPEN_BUTTON_STYLE: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: 0,
  fontSize: 12,
  fontFamily: "var(--font-mono)",
  color: "var(--text)",
  background: "none",
  border: "none",
  cursor: "pointer",
};

const DIFF_BUTTON_STYLE: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  marginLeft: 4,
  marginRight: -4,
  paddingLeft: 6,
  borderLeft: "1px solid var(--border)",
  background: "none",
  borderTop: "none",
  borderRight: "none",
  borderBottom: "none",
  color: "var(--text-dim)",
  cursor: "pointer",
};

/**
 * Lists the files a turn actually wrote. Each chip opens the file in the
 * preview pane; chips with a change snapshot (edit results carry
 * `details.diff`) get a second button that opens the file directly in the
 * diff view showing this turn's own changes. Entries come from the turn's
 * successful `write`/`edit` tool calls — the reply text is never scanned.
 */
export function TurnWrittenFiles({ files, onOpenFile }: {
  files: WrittenFile[];
  onOpenFile?: (filePath: string, patch?: string) => void;
}) {
  const { t } = useI18n();
  if (files.length === 0) return null;

  return (
    <div aria-label={t("chat.filesWritten")} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 6 }}>
      {files.map((file) => {
        const name = getFileName(file.filePath);
        return (
          <span key={file.filePath} className="turn-written-file-chip" style={CHIP_STYLE} title={file.filePath}>
            <button
              type="button"
              aria-label={t("chat.openWrittenFile", { name })}
              onClick={() => onOpenFile?.(file.filePath)}
              style={OPEN_BUTTON_STYLE}
            >
              {getFileIcon(name, 12)}
              <span>{name}</span>
              {file.addedLines !== undefined && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontVariantNumeric: "tabular-nums", color: "var(--text-dim)" }}>
                  <span style={{ color: "var(--success)" }}>+{file.addedLines}</span>
                  {file.removedLines !== undefined && <span style={{ color: "var(--danger)" }}>−{file.removedLines}</span>}
                </span>
              )}
            </button>
            {file.diff !== undefined && (
              <button
                type="button"
                aria-label={t("chat.reviewChanges", { name })}
                title={t("chat.reviewChanges", { name })}
                onClick={() => onOpenFile?.(file.filePath, file.diff)}
                style={DIFF_BUTTON_STYLE}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 3H5v18h4" /><path d="M15 3h4v18h-4" /><path d="M12 8v8" />
                </svg>
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}