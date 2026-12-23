"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";

interface UsageResponse {
  totals?: {
    sessions: number;
    userMessages: number;
    assistantMessages: number;
    toolCalls: number;
    toolResults: number;
    distinctTools: number;
    firstActivityAt: string | null;
    lastActivityAt: string | null;
  };
  days?: Array<{ day: string; messages: number }>;
  error?: string;
}

/**
 * Usage surface: lifetime totals over the local session store plus a 14-day
 * activity column chart. This is the honest local analogue of a rewards
 * dashboard — no fabricated scores, just what the transcripts actually hold.
 */
export function UsageConfig() {
  const { t } = useI18n();
  const [data, setData] = useState<UsageResponse["totals"] | null>(null);
  const [days, setDays] = useState<UsageResponse["days"]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      const body = await res.json().catch(() => ({})) as UsageResponse;
      if (!res.ok || body.error) {
        setError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      setData(body.totals ?? null);
      setDays(body.days ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const max = Math.max(1, ...(days ?? []).map((day) => day.messages));
  const today = new Date().toISOString().slice(0, 10);
  const series = days?.length ? days : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 640, padding: "4px 2px" }}>
      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6 }}>
        {t("usage.description")}
      </div>

      {error && <div style={{ fontSize: 12, color: "var(--danger)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>{error}</div>}

      {data && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
            {[
              { label: t("usage.sessions"), value: data.sessions },
              { label: t("usage.you"), value: data.userMessages },
              { label: t("usage.assistant"), value: data.assistantMessages },
              { label: t("usage.toolCalls"), value: data.toolCalls },
              { label: t("usage.tools"), value: data.distinctTools },
            ].map((stat) => (
              <div key={stat.label} style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-subtle)" }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>{stat.value}</div>
                <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 2 }}>{stat.label}</div>
              </div>
            ))}
          </div>

          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 10 }}>
              {t("usage.activities")} · {data.firstActivityAt ? new Date(data.firstActivityAt).toLocaleDateString() : "—"} → {data.lastActivityAt ? new Date(data.lastActivityAt).toLocaleDateString() : "—"}
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 96 }}>
              {series.map((day) => (
                <div
                  key={day.day}
                  title={`${day.day}: ${day.messages}`}
                  style={{
                    flex: 1,
                    height: `${Math.max(4, Math.round((day.messages / max) * 84))}px`,
                    borderRadius: "3px 3px 0 0",
                    background: day.day === today ? "var(--accent)" : day.messages > 0 ? "color-mix(in srgb, var(--accent) 55%, var(--bg-panel))" : "var(--bg-hover)",
                    minWidth: 4,
                  }}
                />
              ))}
            </div>
            <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
              {series.map((day) => (
                <div
                  key={day.day}
                  style={{ flex: 1, fontSize: 9, color: "var(--text-dim)", textAlign: "center", fontFamily: "var(--font-mono)", overflow: "hidden", whiteSpace: "nowrap" }}
                >
                  {day.day.slice(5)}
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {!data && !error && <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("usage.loading")}</div>}
    </div>
  );
}