"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { GlobalNotice } from "@/lib/notice-store";

const DISMISS_PREFIX = "omp-notice-dismissed:";

/**
 * Operator-published banners: fetched from /api/notices on mount and every few
 * minutes, dismissed per-notice (localStorage), stacked above the app chrome.
 */
export function GlobalNoticeSurface() {
  const { t } = useI18n();
  const [notices, setNotices] = useState<GlobalNotice[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetch("/api/notices")
        .then((response) => response.json().catch(() => ({})) as Promise<{ notices?: GlobalNotice[] }>)
        .then((data) => {
          if (cancelled || !data.notices) return;
          setNotices(data.notices.filter((notice) => {
            try {
              return localStorage.getItem(DISMISS_PREFIX + notice.id) !== "1";
            } catch {
              return true;
            }
          }));
        })
        .catch(() => { /* banner surface stays quiet when the API is down */ });
    };
    load();
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const dismiss = useCallback((id: string) => {
    try {
      localStorage.setItem(DISMISS_PREFIX + id, "1");
    } catch { /* storage unavailable */ }
    setNotices((previous) => previous.filter((notice) => notice.id !== id));
  }, []);

  if (notices.length === 0) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 44,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 900,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        width: "min(680px, calc(100vw - 32px))",
        pointerEvents: "none",
      }}
    >
      {notices.map((notice) => {
        const colors: Record<string, string> = {
          info: "var(--accent)",
          success: "var(--success)",
          warning: "var(--warning)",
          error: "var(--danger)",
        };
        const color = colors[notice.severity] ?? "var(--accent)";
        return (
          <div
            key={notice.id}
            role={notice.severity === "error" ? "alert" : "status"}
            style={{
              pointerEvents: "auto",
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "9px 12px",
              borderRadius: 8,
              border: `1px solid ${color}55`,
              background: "var(--bg-panel)",
              boxShadow: "0 6px 24px rgba(0,0,0,0.3)",
            }}
          >
            <span
              aria-hidden="true"
              style={{ flexShrink: 0, width: 8, height: 8, borderRadius: "50%", background: color, marginTop: 4 }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}>{notice.title}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5, marginTop: 2, whiteSpace: "pre-wrap" }}>{notice.message}</div>
            </div>
            <button
              onClick={() => dismiss(notice.id)}
              aria-label={t("notices.dismiss")}
              style={{ background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer", fontSize: 13, lineHeight: 1, padding: 2, flexShrink: 0 }}
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}