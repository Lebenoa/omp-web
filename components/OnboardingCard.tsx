"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";

const DISMISS_KEY = "omp-onboarding-dismissed";

interface MigrationCandidate {
  tool: string;
  relPath: string;
  kind: "skill" | "agent" | "mcp" | "command";
  name: string;
}

/**
 * The empty-session onboarding card: quick-start hints for a fresh surface,
 * and a legacy-config migration offer that appears only when the project has
 * Claude/Codex/agents-era artifacts worth importing. Dismissed once.
 */
export function OnboardingCard({ cwd }: { cwd: string | undefined }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [migration, setMigration] = useState<{ candidates: MigrationCandidate[] } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setVisible(false);
    try {
      setVisible(localStorage.getItem(DISMISS_KEY) !== "1");
    } catch {
      setVisible(true);
    }
    if (!cwd) return;
    setScanning(true);
    fetch("/api/migrate/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd }),
    })
      .then((response) => response.json().catch(() => ({})) as Promise<{ candidates?: MigrationCandidate[]; error?: string }>)
      .then((data) => {
        if (cancelled) return;
        if (!data.error && data.candidates && data.candidates.length > 0) {
          setMigration({ candidates: data.candidates });
        }
      })
      .catch(() => { /* no migration offer without a scan */ })
      .finally(() => {
        if (!cancelled) setScanning(false);
      });
    return () => { cancelled = true; };
  }, [cwd]);

  const dismiss = useCallback(() => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch { /* storage unavailable */ }
  }, []);

  const apply = useCallback(async () => {
    if (!cwd || !migration) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/migrate/apply", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd,
          paths: migration.candidates.map((candidate) => candidate.relPath),
        }),
      });
      const data = await response.json().catch(() => ({})) as { imported?: Array<{ from: string; to: string }>; error?: string };
      if (!response.ok || data.error) {
        setError(data.error ?? `HTTP ${response.status}`);
        return;
      }
      const count = data.imported?.length ?? 0;
      setResult(t("onboarding.migrated", { count: String(count) }));
      setMigration(null);
      if (count === 0) dismiss();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [cwd, migration, t, dismiss]);

  if (!visible) return null;

  return (
    <div
      style={{
        margin: "0 16px 16px",
        padding: "14px 16px",
        borderRadius: 12,
        border: "1px solid var(--border)",
        background: "var(--bg-subtle)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        position: "relative",
      }}
    >
      <button
        onClick={dismiss}
        aria-label={t("onboarding.dismiss")}
        style={{ position: "absolute", top: 10, right: 12, background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer", fontSize: 14, lineHeight: 1 }}
      >
        ✕
      </button>
      <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>{t("onboarding.title")}</div>
      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.7 }}>
        {t("onboarding.hint1")}
        <br />
        {t("onboarding.hint2")}
        <br />
        {t("onboarding.hint3")}
      </div>

      {scanning && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("onboarding.scanning")}</div>}

      {!scanning && migration && migration.candidates.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
          <div style={{ fontSize: 12, color: "var(--text)" }}>
            {t("onboarding.migrationFound", { count: String(migration.candidates.length) })}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {migration.candidates.map((candidate) => (
              <span key={`${candidate.kind}:${candidate.name}`} style={{ fontSize: 10, fontFamily: "var(--font-mono)", color: "var(--text-muted)", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 4, padding: "1px 6px" }}>
                {candidate.kind} · {candidate.name}
              </span>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              onClick={() => void apply()}
              disabled={busy}
              style={{ padding: "6px 14px", borderRadius: 6, border: "none", background: "var(--accent)", color: "#fff", cursor: busy ? "default" : "pointer", fontSize: 12, opacity: busy ? 0.6 : 1 }}
            >
              {busy ? "…" : t("onboarding.migrate")}
            </button>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("onboarding.migrateHint")}</span>
          </div>
        </div>
      )}

      {result && <div style={{ fontSize: 12, color: "var(--success)" }}>{result}</div>}
      {error && <div style={{ fontSize: 12, color: "var(--danger)" }}>{error}</div>}
    </div>
  );
}