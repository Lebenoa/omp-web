"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";

interface SyncScopeInfo {
  id: string;
  bytes: number;
}

const SCOPE_LABELS: Record<string, string> = {
  config: "Config (config.yml)",
  models: "Model config (models.yml)",
  sessions: "Conversations",
  skills: "Installed skills",
  plugins: "Plugins",
};

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Data + settings sync: export a scoped archive of config, models, sessions,
 * skills and plugins, or restore one. Deliberately manual — the archive is
 * the sync primitive, import/export only.
 */
export function SyncConfig() {
  const { t } = useI18n();
  const [scopes, setScopes] = useState<SyncScopeInfo[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/sync/scopes")
      .then((r) => r.json().catch(() => ({})) as Promise<{ scopes?: SyncScopeInfo[]; error?: string }>)
      .then((d) => {
        if (cancelled) return;
        if (d.error) {
          setMessage({ kind: "err", text: d.error });
          return;
        }
        setScopes(d.scopes ?? []);
        setChecked(Object.fromEntries((d.scopes ?? []).map((s) => [s.id, true])));
      })
      .catch((e) => { if (!cancelled) setMessage({ kind: "err", text: String(e) }); });
    return () => { cancelled = true; };
  }, []);

  const exportArchive = useCallback(async () => {
    const wanted = scopes.filter((s) => checked[s.id]).map((s) => s.id);
    if (wanted.length === 0) {
      setMessage({ kind: "err", text: t("sync.selectAtLeastOne") });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/sync/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopes: wanted }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setMessage({ kind: "err", text: data.error ?? `HTTP ${res.status}` });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "omp-web-sync.tar.gz";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage({ kind: "ok", text: t("sync.exportOk") });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }, [scopes, checked, t]);

  const importArchive = useCallback(async (file: File) => {
    setImporting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/sync", {
        method: "PUT",
        headers: { "Content-Type": "application/gzip" },
        body: file,
      });
      const data = await res.json().catch(() => ({})) as { error?: string; restored?: number };
      if (!res.ok || data.error) {
        setMessage({ kind: "err", text: data.error ?? `HTTP ${res.status}` });
        return;
      }
      setMessage({ kind: "ok", text: t("sync.importOk", { count: String(data.restored ?? 0) }) });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setImporting(false);
    }
  }, [t]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, padding: "4px 2px", maxWidth: 560 }}>
      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6 }}>
        {t("sync.description")}
      </div>

      <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}>{t("sync.exportTitle")}</div>
        {scopes.length === 0 && !message && <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("sync.loading")}</div>}
        {scopes.map((scope) => (
          <label key={scope.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--text-muted)", cursor: "pointer", padding: "4px 6px", borderRadius: 6, background: "var(--bg-subtle)" }}>
            <input
              type="checkbox"
              checked={checked[scope.id] === true}
              onChange={(e) => setChecked((prev) => ({ ...prev, [scope.id]: e.target.checked }))}
              style={{ accentColor: "var(--accent)" }}
            />
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {SCOPE_LABELS[scope.id] ?? scope.id}
            </span>
            <span style={{ color: "var(--text-dim)", fontFamily: "var(--font-mono)", fontSize: 11 }}>{formatBytes(scope.bytes)}</span>
          </label>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <button
            onClick={() => void exportArchive()}
            disabled={busy || scopes.length === 0}
            style={{ padding: "7px 14px", borderRadius: 6, border: "none", background: "var(--accent)", color: "#fff", cursor: busy || scopes.length === 0 ? "default" : "pointer", fontSize: 12, opacity: busy || scopes.length === 0 ? 0.6 : 1 }}
          >
            {busy ? "…" : t("sync.export")}
          </button>
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}>{t("sync.importTitle")}</div>
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--text-muted)", cursor: "pointer" }}>
          <input
            type="file"
            accept=".tar.gz,.tgz,application/gzip"
            disabled={importing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importArchive(file);
              e.target.value = "";
            }}
          />
          {importing && <span>{t("sync.importing")}…</span>}
        </label>
        <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>{t("sync.importHint")}</div>
      </section>

      {message && (
        <div style={{ fontSize: 12, color: message.kind === "ok" ? "var(--success)" : "var(--danger)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>
          {message.text}
        </div>
      )}
    </div>
  );
}