"use client";

import { useEffect, useRef, useState } from "react";
import { FitAddon, init, Terminal } from "ghostty-web";
import { useI18n } from "@/hooks/useI18n";

interface Props {
  cwd: string;
  onExit?: (reason: string) => void;
}

function cssVar(name: string): string {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

/**
 * A PTY-backed shell tab rendered by ghostty-web — Ghostty's own terminal
 * emulator compiled to WebAssembly (official libghostty-vt wasm, embedded as a
 * data URL, so there is nothing to serve). Bun's pty has no winsize ioctl, so
 * the terminal is spawned with the initially fitted geometry and resizes are
 * not forwarded — line-oriented tools wrap correctly, while full-screen TUIs
 * that ioctl for the size degrade.
 */
export function TerminalPane({ cwd, onExit }: Props) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    init()
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let sessionId: string | null = null;
    let eventSource: EventSource | null = null;

    const term = new Terminal({
      fontSize: 13,
      fontFamily: cssVar("--font-mono") || "ui-monospace, SFMono-Regular, Menlo, monospace",
      theme: {
        background: cssVar("--bg") || "#0b0b0e",
        foreground: cssVar("--text") || "#e8e8ec",
        cursor: cssVar("--accent") || "#8b5cf6",
        selectionBackground: cssVar("--bg-selected") || "#3a3350",
      },
      convertEol: false,
      scrollback: 4000,
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(host);
    try {
      fitAddon.fit();
    } catch {
      // container not measurable yet — keep the default 80x24
    }

    const dims = fitAddon.proposeDimensions();
    // The container may not be measurable at mount (panel mid-layout); a 0x0
    // viewport would resize the term to nothing and report 0 columns to the
    // pty. Fall back to the classic 80x24 until the ResizeObserver fits it.
    const startingCols = dims && dims.cols > 2 ? dims.cols : 80;
    const startingRows = dims && dims.rows > 1 ? dims.rows : 24;
    term.resize(startingCols, startingRows);

    // Ctrl+Shift+C (Cmd+Shift+C on mac): copy the terminal selection to the
    // clipboard. Returning true consumes the key, so it never reaches the pty.
    term.attachCustomKeyEventHandler((event) => {
      if (!(event.shiftKey && (event.ctrlKey || event.metaKey) && event.code === "KeyC")) {
        return false;
      }
      const selection = term.getSelection();
      if (selection) copyToClipboard(selection);
      return true;
    });

    let output = "";
    const handleData = (data: string) => {
      output += data;
      if (output.length > 64) {
        const chunk = output;
        output = "";
        void sendInput(chunk);
      }
    };
    const sendInput = async (data: string) => {
      if (!sessionId) return;
      try {
        const res = await fetch(`/api/terminal/${encodeURIComponent(sessionId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data }),
        });
        if (!res.ok) term.write(`\r\n[input rejected: HTTP ${res.status}]\r\n`);
      } catch {
        // network hiccup — the SSE reconnect below will resync the screen
      }
    };
    term.onData(handleData);

    const flushTimer = window.setInterval(() => {
      if (output) {
        const chunk = output;
        output = "";
        void sendInput(chunk);
      }
    }, 40);

    let settled = false;
    const settle = (reason: string) => {
      if (settled) return;
      settled = true;
      onExitRef.current?.(reason);
    };

    void (async () => {
      try {
        const res = await fetch("/api/terminal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cwd, cols: startingCols, rows: startingRows }),
        });
        const data = await res.json().catch(() => ({})) as { id?: string; error?: string };
        if (disposed) return;
        if (!res.ok || data.error || !data.id) {
          term.write(`\r\n[terminal failed to start] ${data.error ?? `HTTP ${res.status}`}\r\n`);
          settle(data.error ?? "spawn failed");
          return;
        }
        sessionId = data.id;

        eventSource = new EventSource(`/api/terminal/${encodeURIComponent(data.id)}`);
        eventSource.addEventListener("message", (e) => {
          term.write(decodeBase64((e as MessageEvent<string>).data));
        });
        eventSource.addEventListener("error", () => {
          // SSE drops on server restart / network glitch; the panel is closed
          // by the parent when the pty exits cleanly (see settle).
        });
      } catch (error) {
        if (!disposed) {
          term.write(`\r\n[terminal failed to start] ${error instanceof Error ? error.message : String(error)}\r\n`);
        }
        settle("spawn error");
      }
    })();

    const onResize = () => {
      try {
        fitAddon.fit();
      } catch {
        // container gone
      }
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(host);

    return () => {
      disposed = true;
      window.clearInterval(flushTimer);
      resizeObserver.disconnect();
      eventSource?.close();
      term.dispose();
    };
  }, [cwd, ready]);

  if (!ready) {
    return (
      <div
        style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-dim)", fontSize: 12, fontFamily: "var(--font-mono)" }}
      >
        {t("terminal.loading")}
      </div>
    );
  }

  return (
    <div ref={hostRef} style={{ width: "100%", height: "100%", background: "var(--bg)", overflow: "hidden" }} role="terminal" aria-label={t("terminal.label")} />
  );
}

/** SSE delivers base64 pty bytes; decode them back to raw bytes for the terminal. */
function decodeBase64(text: string): Uint8Array {
  const bin = atob(text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Copy a string to the clipboard; execCommand fallback for webviews without the async API (WebKitGTK). */
function copyToClipboard(text: string): void {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    return;
  }
  legacyCopy(text);
}

function legacyCopy(text: string): void {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch {
    // clipboard unavailable
  }
  ta.remove();
}