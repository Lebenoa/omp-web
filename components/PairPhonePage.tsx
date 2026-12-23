"use client";

import { useCallback, useEffect, useState } from "react";
import { getLocalePlugin, resolveBrowserLocale } from "@/lib/i18n/registry";

/**
 * The phone-side pairing page. It cannot approve anything by itself — it only
 * polls the single-shot code endpoint, and when the desktop approved, the
 * answer carries the device cookie that unlocks the app for this browser.
 *
 * This page renders outside the app's I18nProvider, so it builds its own tiny
 * translator from the locale registry instead of using useI18n.
 */
export function PairPhonePage({ code }: { code: string }) {
  const locale = typeof window !== "undefined"
    ? resolveBrowserLocale(window.navigator.languages.length ? window.navigator.languages : [window.navigator.language])
    : "en";
  const plugin = getLocalePlugin(locale);
  const t = (key: string): string => plugin?.messages?.[key as keyof typeof plugin.messages] ?? key;
  const [status, setStatus] = useState<"polling" | "approved" | "denied" | "expired" | "error">("polling");
  const [deviceName, setDeviceName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/api/pair/phone/${encodeURIComponent(code)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({})) as { status?: string; deviceName?: string; error?: string };
      if (data.error) {
        setError(data.error);
        setStatus("error");
        return;
      }
      if (data.status === "approved") {
        setStatus("approved");
        window.location.href = "/";
        return;
      }
      if (data.status === "denied") {
        setStatus("denied");
        return;
      }
      if (data.status === "expired") {
        setStatus("expired");
        return;
      }
      setDeviceName(data.deviceName ?? "");
      setStatus("polling");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }, [code]);

  useEffect(() => {
    const timer = setTimeout(() => void poll(), 400);
    const interval = setInterval(() => void poll(), 2500);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [poll]);

  const heading = status === "approved" ? t("pair.phoneApproved")
    : status === "denied" ? t("pair.phoneDenied")
    : status === "expired" ? t("pair.phoneExpired")
    : status === "error" ? t("pair.phoneError")
    : t("pair.phoneWaiting");

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg)", color: "var(--text)", padding: 24 }}>
      <div style={{ textAlign: "center", maxWidth: 380, display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
        {status === "polling" && (
          <svg width="42" height="42" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <g>
              <path d="M21 12a9 9 0 1 1-3.8-7.4" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
              <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.9s" repeatCount="indefinite" />
            </g>
          </svg>
        )}
        {status === "approved" && <span style={{ fontSize: 40 }}>✓</span>}
        {status === "denied" && <span style={{ fontSize: 40 }}>✕</span>}
        {status === "expired" && <span style={{ fontSize: 40 }}>⏱</span>}
        {status === "error" && <span style={{ fontSize: 40 }}>!</span>}
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{heading}</h1>
        {status === "polling" && (
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
            {deviceName ? `${t("pair.phoneDevice")}: ${deviceName}` : t("pair.phoneHint")}
          </p>
        )}
        {status === "approved" && <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>{t("pair.phoneRedirecting")}</p>}
        {status === "denied" && <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>{t("pair.phoneDeniedHint")}</p>}
        {status === "expired" && <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>{t("pair.phoneExpiredHint")}</p>}
        {status === "error" && <p style={{ margin: 0, fontSize: 13, color: "var(--danger)" }}>{error ?? t("pair.phoneError")}</p>}
      </div>
    </div>
  );
}