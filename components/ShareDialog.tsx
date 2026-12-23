"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";

interface ShareRecord {
  token: string;
  sessionId: string;
  title: string;
  createdAt: string;
  expiresAt: string | null;
}

export function ShareDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { t } = useI18n();
  const [shares, setShares] = useState<ShareRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newUrl, setNewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ttlDays, setTtlDays] = useState<string>("7");
  const [now, setNow] = useState<number>(0);

  useEffect(() => {
    setNow(Date.now());
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/shares");
      const data = await res.json().catch(() => ({})) as { shares?: ShareRecord[]; error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setShares(data.shares ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load().then(() => { if (cancelled) return; });
    return () => { cancelled = true; };
  }, [load]);

  const create = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await fetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          ttlDays: ttlDays === "forever" ? null : Number(ttlDays),
        }),
      });
      const data = await res.json().catch(() => ({})) as { url?: string; error?: string };
      if (!res.ok || data.error || !data.url) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setNewUrl(data.url);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, sessionId, ttlDays, load]);

  const revoke = useCallback(async (token: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/shares", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      if (newUrl && newUrl.endsWith(token)) setNewUrl(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, load, newUrl]);

  const copy = useCallback(async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(t("shares.copyFailed"));
    }
  }, [t]);

  const shareRows = shares.filter((s) => s.sessionId === sessionId);
  const currentNow = now;

  return (
    <div
      role="dialog"
      aria-label={t("shares.title")}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(560px, 100%)",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 10,
          boxShadow: "0 18px 50px rgba(0,0,0,0.4)",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderBottom: "1px solid var(--border)" }}>
          <span style={{ fontWeight: 600, fontSize: 14 }}>{t("shares.title")}</span>
          <button
            onClick={onClose}
            aria-label={t("chat.close")}
            style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "var(--text-dim)", fontSize: 16, lineHeight: 1, padding: "2px 6px" }}
          >
            ✕
          </button>
        </div>

        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
          {error && <div style={{ color: "#f87171", fontSize: 12 }}>{error}</div>}

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <select
              value={ttlDays}
              onChange={(e) => setTtlDays(e.target.value)}
              aria-label={t("shares.expiry")}
              style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 13 }}
            >
              <option value="forever">{t("shares.expiryForever")}</option>
              <option value="1">1 {t("shares.day")}</option>
              <option value="7">7 {t("shares.days")}</option>
              <option value="30">30 {t("shares.days")}</option>
            </select>
            <button
              onClick={() => void create()}
              disabled={busy}
              style={{
                padding: "6px 16px",
                borderRadius: 6,
                border: "none",
                background: "var(--accent)",
                color: "#fff",
                cursor: busy ? "default" : "pointer",
                fontSize: 13,
              }}
            >
              {busy ? "…" : t("shares.create")}
            </button>
          </div>

          {newUrl && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>
              <input
                readOnly
                value={newUrl}
                onFocus={(e) => e.currentTarget.select()}
                style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", color: "var(--accent)", fontFamily: "var(--font-mono)", fontSize: 12, outline: "none" }}
              />
              <button
                onClick={() => void copy(newUrl)}
                style={{ padding: "3px 10px", borderRadius: 5, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text-muted)", cursor: "pointer", fontSize: 11 }}
              >
                {copied ? t("shares.copied") : t("shares.copy")}
              </button>
            </div>
          )}

          <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
            {t("shares.hint")}
          </div>
        </div>

        {shareRows.length > 0 && (
          <div style={{ borderTop: "1px solid var(--border)", padding: 12, display: "flex", flexDirection: "column", gap: 6, maxHeight: 280, overflow: "auto" }}>
            <div style={{ fontSize: 11, color: "var(--text-dim)", fontWeight: 600 }}>{t("shares.manage")}</div>
            {shareRows.map((share) => {
              const expired = share.expiresAt !== null && Date.parse(share.expiresAt) < currentNow;
              return (
                <div key={share.token} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, background: "var(--bg-subtle)" }}>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: expired ? "var(--text-dim)" : "var(--accent)", flexShrink: 0 }}>
                    {share.token.slice(0, 8)}…
                  </span>
                  <span style={{ flex: 1, fontSize: 11, color: "var(--text-dim)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {share.expiresAt
                      ? `${t("shares.expires")} ${new Date(share.expiresAt).toLocaleString()}`
                      : t("shares.expiryForever")}
                    {expired ? ` · ${t("shares.expired")}` : ""}
                  </span>
                  <button
                    onClick={() => void revoke(share.token)}
                    disabled={busy}
                    style={{ padding: "2px 8px", borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--danger)", cursor: busy ? "default" : "pointer", fontSize: 10 }}
                  >
                    {t("shares.revoke")}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}