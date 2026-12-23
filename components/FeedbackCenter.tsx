"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { FeedbackKind, FeedbackTicket } from "@/lib/feedback-store";

const KIND_ORDER: FeedbackKind[] = ["bug", "feature", "praise", "other"];

/**
 * The feedback center: local submissions with a copy-export surface. There is
 * no hosted backend — the ticket record is the local file, and the exported
 * text is what gets pasted into an issue.
 */
export function FeedbackCenter({ cwd }: { cwd: string | undefined }) {
  const { t } = useI18n();
  const [tickets, setTickets] = useState<FeedbackTicket[]>([]);
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/feedback");
      const data = await res.json().catch(() => ({})) as { tickets?: FeedbackTicket[]; error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setTickets(data.tickets ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = useCallback(async () => {
    if (!message.trim() || busy) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          message,
          context: {
            appVersion: process.env.NEXT_PUBLIC_APP_VERSION,
            ompVersion: process.env.NEXT_PUBLIC_OMP_VERSION,
            sessionCwd: cwd,
          },
        }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; text?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setOk(t("feedback.submitted"));
      setMessage("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [message, kind, cwd, busy, t, load]);

  const copy = useCallback(async (id: string) => {
    const ticket = tickets.find((item) => item.id === id);
    if (!ticket) return;
    const text = [
      `[${ticket.kind}] ${ticket.createdAt} (id ${ticket.id})`,
      `app ${ticket.context.appVersion ?? "?"} · omp ${ticket.context.ompVersion ?? "?"}`,
      ...(ticket.context.sessionCwd ? [`cwd: ${ticket.context.sessionCwd}`] : []),
      "",
      ticket.message,
    ].filter((line) => line !== "").join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setOk(t("feedback.copied"));
    } catch {
      setError(t("feedback.copyFailed"));
    }
  }, [tickets, t]);

  const remove = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/feedback?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setTickets((previous) => previous.filter((ticket) => ticket.id !== id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 640, padding: "4px 2px" }}>
      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6 }}>
        {t("feedback.description")}
      </div>

      {error && <div style={{ fontSize: 12, color: "var(--danger)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>{error}</div>}
      {ok && <div style={{ fontSize: 12, color: "var(--success)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>{ok}</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {KIND_ORDER.map((value) => (
            <button
              key={value}
              onClick={() => setKind(value)}
              style={{
                padding: "5px 12px",
                borderRadius: 6,
                border: kind === value ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: kind === value ? "rgba(37,99,235,0.12)" : "var(--bg)",
                color: kind === value ? "var(--accent)" : "var(--text-muted)",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              {t(`feedback.kind.${value}`)}
            </button>
          ))}
        </div>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("feedback.placeholder")}
          rows={5}
          style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 12, resize: "vertical", fontFamily: "inherit" }}
        />
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            onClick={() => void submit()}
            disabled={busy || !message.trim()}
            style={{ padding: "7px 18px", borderRadius: 6, border: "none", background: "var(--accent)", color: "#fff", cursor: busy || !message.trim() ? "default" : "pointer", fontSize: 12, opacity: busy || !message.trim() ? 0.6 : 1 }}
          >
            {busy ? "…" : t("feedback.submit")}
          </button>
        </div>
      </div>

      {tickets.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>{t("feedback.tickets")}</div>
          {tickets.map((ticket) => (
            <div key={ticket.id} style={{ display: "flex", flexDirection: "column", gap: 5, padding: "9px 12px", borderRadius: 8, background: "var(--bg-subtle)", border: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, border: "1px solid var(--border)", color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>
                  {ticket.kind}
                </span>
                <span style={{ fontSize: 10, color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>#{ticket.id}</span>
                <span style={{ flex: 1, fontSize: 10, color: "var(--text-dim)" }}>{new Date(ticket.createdAt).toLocaleString()}</span>
                <button
                  onClick={() => void copy(ticket.id)}
                  title={t("feedback.copy")}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-dim)", fontSize: 11 }}
                >
                  ⎘
                </button>
                <button
                  onClick={() => void remove(ticket.id)}
                  title={t("feedback.delete")}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--danger)", fontSize: 11 }}
                >
                  ✕
                </button>
              </div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.55 }}>{ticket.message}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}