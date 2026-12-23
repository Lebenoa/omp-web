"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";

interface ApprovalGrant {
  key: string;
  tool: string;
  approvedAt: string;
}

/** Pretty label for a grant key: `tier:subject` split on the first colon. */
function describeKey(key: string): { tier: string; subject: string } {
  const idx = key.indexOf(":");
  if (idx <= 0) return { tier: key, subject: key };
  return { tier: key.slice(0, idx), subject: key.slice(idx + 1) };
}

export function PermissionsConfig() {
  const { t } = useI18n();
  const [grants, setGrants] = useState<ApprovalGrant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/permissions");
      const data = await res.json().catch(() => ({})) as { grants?: ApprovalGrant[]; error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setGrants(data.grants ?? []);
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

  const revoke = useCallback(async (key: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/permissions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, load]);

  const clearAll = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearAll: true }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setConfirmClear(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, load]);

  return (
    <div className="permissions-config" style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 0 12px", borderBottom: "1px solid var(--border)" }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{t("settings.sectionPermissions")}</span>
        {grants && grants.length > 0 && (
          <button
            onClick={() => (confirmClear ? void clearAll() : setConfirmClear(true))}
            disabled={busy}
            style={{
              marginLeft: "auto",
              padding: "4px 10px",
              borderRadius: 5,
              border: "1px solid var(--danger)",
              background: confirmClear ? "var(--danger)" : "transparent",
              color: confirmClear ? "#fff" : "var(--danger)",
              cursor: busy ? "default" : "pointer",
              fontSize: 11,
            }}
          >
            {confirmClear ? t("permissions.confirmClear") : t("permissions.clearAll")}
          </button>
        )}
      </div>

      {error && <div style={{ color: "#f87171", fontSize: 12, padding: "10px 0" }}>{error}</div>}

      {grants === null ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-dim)", fontSize: 12 }}>
          …
        </div>
      ) : grants.length === 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-dim)", fontSize: 12, textAlign: "center", padding: 24 }}>
          {t("permissions.empty")}
        </div>
      ) : (
        <div style={{ flex: 1, overflow: "auto", paddingTop: 8, display: "flex", flexDirection: "column", gap: 2 }}>
          {grants.map((grant) => {
            const { tier, subject } = describeKey(grant.key);
            const when = grant.approvedAt ? new Date(grant.approvedAt).toLocaleString() : "";
            return (
              <div key={grant.key} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, background: "var(--bg-subtle)" }}>
                <span
                  style={{
                    flexShrink: 0,
                    fontSize: 10,
                    fontFamily: "var(--font-mono)",
                    padding: "1px 6px",
                    borderRadius: 4,
                    background: "var(--bg-selected)",
                    color: "var(--accent)",
                  }}
                >
                  {tier}
                </span>
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 12,
                    fontFamily: "var(--font-mono)",
                    color: "var(--text)",
                  }}
                  title={grant.key}
                >
                  {subject}
                </span>
                <span style={{ flexShrink: 0, fontSize: 10, color: "var(--text-dim)" }}>{grant.tool}</span>
                {when && <span style={{ flexShrink: 0, fontSize: 10, color: "var(--text-dim)" }}>{when}</span>}
                <button
                  onClick={() => void revoke(grant.key)}
                  disabled={busy}
                  title={t("permissions.revoke")}
                  aria-label={t("permissions.revoke")}
                  style={{
                    flexShrink: 0,
                    padding: "2px 8px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--danger)",
                    cursor: busy ? "default" : "pointer",
                    fontSize: 10,
                  }}
                >
                  {t("permissions.revoke")}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}