"use client";

import { memo, useEffect, useState, type CSSProperties } from "react";
import { useTheme } from "@/hooks/useTheme";
import { grammarForHint, highlightCode, type HighlightedLines } from "@/lib/highlight";

interface HighlightedCodeProps {
  code: string;
  lang?: string | undefined;
  /** Streaming chat blocks render plain monospace; tokenizing each chunk is the
   *  most expensive part of streamed rendering. */
  isStreaming?: boolean | undefined;
  /** "chat" renders a <pre>/<code> block, "inline" renders token <span>s for
   *  shell-style one-liners, "file" emits the file-viewer line structure. */
  variant?: "chat" | "inline" | "file" | undefined;
  lineNumbers?: boolean | undefined;
  wrapLongLines?: boolean | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
}

const CHAT_LINE_NUMBER_STYLE: CSSProperties = {
  width: 48,
  minWidth: 48,
  paddingRight: 13,
  textAlign: "right",
  color: "var(--text-dim)",
  fontFamily: "var(--font-mono)",
  fontSize: 12.5,
  fontStyle: "normal",
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1.62,
  userSelect: "none",
  flexShrink: 0,
};

const FILE_LINE_NUMBER_STYLE: CSSProperties = {
  width: 48,
  minWidth: 48,
  padding: "0 10px",
  textAlign: "right",
  color: "var(--text-dim)",
  background: "var(--bg-panel)",
  borderRight: "1px solid var(--border)",
  fontFamily: "var(--font-mono)",
  fontSize: 11,
  fontStyle: "normal",
  fontVariantNumeric: "tabular-nums",
  lineHeight: "20.8px",
  userSelect: "none",
  flexShrink: 0,
};

/**
 * Shiki-backed syntax-highlighted code for chat fences, shell previews and
 * the file viewer. Unknown hints fall back to plain text. Kept internal;
 * surfaces pass their own per-variant chrome (header, copy, line numbers).
 */
export const HighlightedCode = memo(function HighlightedCode({
  code,
  lang,
  isStreaming = false,
  variant = "chat",
  lineNumbers = false,
  wrapLongLines = false,
  className,
  style,
}: HighlightedCodeProps) {
  const { isDark } = useTheme();
  const langId = grammarForHint(lang);
  const [lines, setLines] = useState<HighlightedLines | null>(null);

  useEffect(() => {
    if (!langId) {
      setLines(null);
      return;
    }
    let cancelled = false;
    highlightCode(code, langId, isDark ? "github-dark" : "github-light").then((result) => {
      if (!cancelled && result) setLines(result);
    });
    return () => { cancelled = true; };
  }, [code, langId, isDark]);

  const plain = code.split("\n");

  if (variant === "inline") {
    return (
      <code className={className} style={{ fontFamily: "var(--font-mono)", ...style }}>
        {lines
          ? lines.tokens.map((line, lineIndex) => (
            <span key={lineIndex} style={{ whiteSpace: "pre-wrap" }}>
              {line.map((token, tokenIndex) => (
                <span key={tokenIndex} style={{ color: token.color }}>{token.content}</span>
              ))}
              {lineIndex < lines.tokens.length - 1 ? "\n" : ""}
            </span>
          ))
          : code}
      </code>
    );
  }

  if (variant === "file") {
    return (
      <pre
        className={className}
        style={{
          margin: 0,
          padding: 0,
          border: 0,
          background: "var(--bg)",
          fontFamily: "var(--font-mono)",
          fontSize: 13,
          lineHeight: 1.6,
          overflow: "visible",
          ...style,
        }}
      >
        <code style={{ fontFamily: "var(--font-mono)", overflowWrap: wrapLongLines ? "anywhere" : "normal" }}>
          {lines
            ? lines.tokens.map((tokens, lineIndex) => (
              <span
                className="file-source-line"
                data-line-number={lineIndex + 1}
                key={lineIndex}
                style={{ display: "flex", minWidth: "100%" }}
              >
                {lineNumbers && <span style={FILE_LINE_NUMBER_STYLE}>{lineIndex + 1}</span>}
                <span
                  className="file-source-line-content"
                  style={{
                    flex: "1 1 auto",
                    minWidth: 0,
                    overflowWrap: wrapLongLines ? "anywhere" : "normal",
                    whiteSpace: wrapLongLines ? "pre-wrap" : "pre",
                  }}
                >
                  {tokens.length > 0
                    ? tokens.map((token, tokenIndex) => (
                      <span key={tokenIndex} style={{ color: token.color }}>{token.content}</span>
                    ))
                    : "\u00a0"}
                </span>
              </span>
            ))
            : plain.map((line, lineIndex) => (
              <span
                className="file-source-line"
                data-line-number={lineIndex + 1}
                key={lineIndex}
                style={{ display: "flex", minWidth: "100%" }}
              >
                {lineNumbers && <span style={FILE_LINE_NUMBER_STYLE}>{lineIndex + 1}</span>}
                <span
                  className="file-source-line-content"
                  style={{
                    flex: "1 1 auto",
                    minWidth: 0,
                    overflowWrap: wrapLongLines ? "anywhere" : "normal",
                    whiteSpace: wrapLongLines ? "pre-wrap" : "pre",
                  }}
                >
                  {line || "\u00a0"}
                </span>
              </span>
            ))}
        </code>
      </pre>
    );
  }

  // chat variant
  if (isStreaming || !langId) {
    return (
      <pre
        className={className}
        style={{ margin: 0, padding: "11px 13px", fontSize: 12.5, lineHeight: 1.62, overflowX: "auto", ...style }}
      >
        <code style={{ fontFamily: "var(--font-mono)" }}>{code}</code>
      </pre>
    );
  }

  return (
    <pre className={className} style={{ margin: 0, padding: "11px 13px", fontSize: 12.5, lineHeight: 1.62, overflowX: "auto", ...style }}>
      <code style={{ fontFamily: "var(--font-mono)" }}>
        {lines
          ? lines.tokens.map((tokens, lineIndex) => (
            <span className="highlighted-code-line" key={lineIndex} style={{ display: "flex" }}>
              {lineNumbers && <span style={CHAT_LINE_NUMBER_STYLE}>{lineIndex + 1}</span>}
              {tokens.length > 0
                ? tokens.map((token, tokenIndex) => (
                  <span key={tokenIndex} style={{ color: token.color }}>{token.content}</span>
                ))
                : "\u00a0"}
            </span>
          ))
          : plain.map((line, lineIndex) => (
            <span className="highlighted-code-line" key={lineIndex} style={{ display: "flex" }}>
              {lineNumbers && <span style={CHAT_LINE_NUMBER_STYLE}>{lineIndex + 1}</span>}
              {line || "\u00a0"}
            </span>
          ))}
      </code>
    </pre>
  );
});