"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { summarizeSurface } from "@/lib/extension-surfaces";
import type { ExtensionSurface } from "@/lib/extension-surfaces";

/**
 * One section inside the Plugins settings: what the live extension runner
 * loaded and what each plugin contributes to the transcript and shell.
 * Renderer bodies are pi-tui JSX and deliberately stay in omp's terminal
 * engine — this pane surfaces names, counts and scope, not a port.
 */
export function ExtensionSurfaces({ sessionId }: { sessionId: string | undefined }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "unavailable" | "done" | "error">("idle");
  const [extensions, setExtensions] = useState<ExtensionSurface[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    if (!sessionId) {
      setState("unavailable");
      return;
    }
    setState("loading");
    setError(null);
    try {
      const res = await fetch(`/api/extensions/surfaces?sessionId=${encodeURIComponent(sessionId)}`);
      const data = await res.json().catch(() => ({})) as {
        available?: boolean;
        extensions?: ExtensionSurface[];
        error?: string;
      };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        setState("error");
        return;
      }
      const list = data.extensions ?? [];
      setExtensions(list);
      setExpanded(Object.fromEntries(list.map((extension) => [extension.path, false])));
      setState(data.available ? "done" : "unavailable");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("error");
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (path: string) => setExpanded((prev) => ({ ...prev, [path]: !prev[path] }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640, padding: "4px 2px" }}>
      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6 }}>
        {t("extensionSurfaces.description")}
      </div>

      {sessionId === undefined && (
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("extensionSurfaces.needsSession")}</div>
      )}

      {state === "loading" && <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("extensionSurfaces.loading")}</div>}
      {state === "unavailable" && (
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
          {t("extensionSurfaces.unavailable")}
          <button
            onClick={() => void load()}
            style={{ marginLeft: 8, padding: "4px 10px", borderRadius: 5, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text-muted)", cursor: "pointer", fontSize: 11 }}
          >
            {t("extensionSurfaces.retry")}
          </button>
        </div>
      )}
      {state === "error" && <div style={{ fontSize: 12, color: "var(--danger)" }}>{error}</div>}

      {state === "done" && extensions.length === 0 && (
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("extensionSurfaces.none")}</div>
      )}

      {state === "done" && extensions.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {extensions.map((extension) => {
            const summary = summarizeSurface(extension);
            const isOpen = expanded[extension.path] === true;
            const displayPath = extension.path.split("/").slice(-2).join("/");
            return (
              <div key={extension.path} style={{ borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-subtle)", overflow: "hidden" }}>
                <button
                  onClick={() => toggle(extension.path)}
                  style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", background: "none", border: "none", cursor: "pointer", color: "var(--text)", textAlign: "left" }}
                >
                  <span style={{ color: "var(--text-dim)", fontSize: 11, transition: "transform 0.12s", transform: isOpen ? "rotate(90deg)" : "none" }}>▸</span>
                  <span style={{ fontWeight: 600, fontSize: 12, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {extension.label || displayPath}
                  </span>
                  <span style={{ marginLeft: "auto", fontSize: 10, color: "var(--text-dim)", fontFamily: "var(--font-mono)", flexShrink: 0 }}>
                    {summary.join(" · ")}
                  </span>
                </button>
                {isOpen && (
                  <div style={{ padding: "0 12px 12px 26px", display: "flex", flexDirection: "column", gap: 8, fontSize: 11, color: "var(--text-muted)" }}>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--text-dim)", wordBreak: "break-all" }}>{extension.path}</div>
                    {[
                      { label: t("extensionSurfaces.tools"), items: extension.tools },
                      { label: t("extensionSurfaces.hooks"), items: extension.handlers },
                      { label: t("extensionSurfaces.renderers"), items: extension.messageRenderers },
                      { label: t("extensionSurfaces.commands"), items: extension.commands.map((name) => `/${name}`) },
                      { label: t("extensionSurfaces.linkSchemes"), items: extension.linkSchemes },
                      { label: t("extensionSurfaces.flags"), items: extension.flags },
                      { label: t("extensionSurfaces.shortcuts"), items: extension.shortcuts },
                    ].map((row) => (
                      <div key={row.label} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        {row.items.length > 0 && (
                          <>
                            <div style={{ color: "var(--text-dim)", fontWeight: 600 }}>{row.label}</div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                              {row.items.map((item) => (
                                <span key={item} style={{ fontFamily: "var(--font-mono)", fontSize: 10, padding: "1px 6px", borderRadius: 4, background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>{item}</span>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                    {(extension.transcriptPresenterCount > 0 || extension.textRendererCount > 0 || extension.thinkingRendererCount > 0) && (
                      <div style={{ color: "var(--text-dim)" }}>
                        {extension.transcriptPresenterCount > 0 && `${t("extensionSurfaces.transcript")}: ${extension.transcriptPresenterCount}  `}
                        {extension.textRendererCount > 0 && `${t("extensionSurfaces.textRenderer")}: ${extension.textRendererCount}  `}
                        {extension.thinkingRendererCount > 0 && `${t("extensionSurfaces.thinkingRenderer")}: ${extension.thinkingRendererCount}`}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}