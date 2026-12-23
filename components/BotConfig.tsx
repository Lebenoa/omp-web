"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { agentBadgeParts, type AgentSummary } from "@/lib/agent-roster";

const SOURCE_COLORS: Record<string, string> = {
  project: "#22c55e",
  user: "#0ea5e9",
  bundled: "var(--text-dim)",
};

/**
 * The task-agent roster: named agents (project `.omp/agents`, user agents,
 * omp's bundled scout/reviewer/task/sonic) that subagent spawns bind to, with
 * creation of project agents and live counts from the settings search.
 */
export function BotConfig({ cwd }: { cwd: string | undefined }) {
  const { t } = useI18n();
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [dirs, setDirs] = useState<{ project: string | null; searched: string[] }>({ project: null, searched: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [filter, setFilter] = useState("all");

  const load = useCallback(async () => {
    if (!cwd) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/agents?cwd=${encodeURIComponent(cwd)}`);
      const data = await res.json().catch(() => ({})) as {
        agents?: AgentSummary[];
        projectAgentsDir?: string | null;
        searchedDirs?: string[];
        error?: string;
      };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setAgents(data.agents ?? []);
      setDirs({ project: data.projectAgentsDir ?? null, searched: data.searchedDirs ?? [] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = useCallback(async () => {
    if (!cwd || !newName.trim()) return;
    setCreating(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd, name: newName, description: newDescription }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; created?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setMessage(`${t("agents.created")} ${data.created}`);
      setNewName("");
      setNewDescription("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  }, [cwd, newName, newDescription, load, t]);

  const shown = agents.filter((agent) => filter === "all" || agent.source === filter);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 680, padding: "4px 2px" }}>
      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6 }}>
        {t("bots.description")}
      </div>

      {cwd === undefined && <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("bots.needsCwd")}</div>}

      {error && <div style={{ fontSize: 12, color: "var(--danger)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>{error}</div>}
      {message && <div style={{ fontSize: 12, color: "var(--success)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>{message}</div>}

      {loading && <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("bots.loading")}</div>}

      {!loading && cwd && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 12 }}
            >
              <option value="all">{t("bots.all")}</option>
              <option value="project">{t("bots.project")}</option>
              <option value="user">{t("bots.user")}</option>
              <option value="bundled">{t("bots.bundled")}</option>
            </select>
            <span style={{ fontSize: 11, color: "var(--text-dim)", fontFamily: "var(--font-mono)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
              {dirs.project ?? t("bots.noProjectDir")}
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {shown.map((agent) => {
              const parts = agentBadgeParts(agent);
              return (
                <div key={`${agent.source}:${agent.name}`} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "9px 12px", borderRadius: 8, background: "var(--bg-subtle)", border: "1px solid var(--border)" }}>
                  <span style={{ flexShrink: 0, marginTop: 3, fontSize: 10, color: SOURCE_COLORS[agent.source] ?? "var(--text-dim)", border: `1px solid ${SOURCE_COLORS[agent.source] ?? "var(--border)"}`, borderRadius: 4, padding: "1px 6px" }}>
                    {agent.source}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{agent.name}</span>
                      <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {parts.map((part, index) => (
                          <span key={index} style={{ fontSize: 10, fontFamily: "var(--font-mono)", color: part.kind === "model" ? "var(--accent)" : "var(--text-dim)", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 4, padding: "0 5px" }}>
                            {part.text}
                          </span>
                        ))}
                      </span>
                    </div>
                    {agent.description && (
                      <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 3, lineHeight: 1.5 }}>{agent.description}</div>
                    )}
                  </div>
                </div>
              );
            })}
            {shown.length === 0 && <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("bots.empty")}</div>}
          </div>

          {dirs.project && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>{t("bots.create")}</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t("bots.namePlaceholder")}
                  style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 12, width: 150 }}
                />
                <input
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder={t("bots.descriptionPlaceholder")}
                  style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 12, flex: 1, minWidth: 180 }}
                />
                <button
                  onClick={() => void create()}
                  disabled={creating || !newName.trim()}
                  style={{ padding: "6px 14px", borderRadius: 6, border: "none", background: "var(--accent)", color: "#fff", cursor: creating || !newName.trim() ? "default" : "pointer", fontSize: 12, opacity: creating || !newName.trim() ? 0.6 : 1 }}
                >
                  {creating ? "…" : t("bots.createAction")}
                </button>
              </div>
              <div style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
                {t("bots.createHint")} {dirs.searched.join(" · ")}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}