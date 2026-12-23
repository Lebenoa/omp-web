"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { layoutGitGraph, type GitGraphBranch, type GitGraphData, type GraphRow } from "@/lib/git-graph";

const LANE_W = 16;
const ROW_H = 24;
const PAD_X = 10;
const PAD_TOP = 12;
const DOT_R = 4;

interface Props {
  projectRoot: string;
  /** Called with a new worktree path after a branch is created/switched to. */
  onOpenWorktree: (path: string) => void;
  onClose: () => void;
}

function formatDate(unixSeconds: number): string {
  if (!unixSeconds) return "";
  const d = new Date(unixSeconds * 1000);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}

function GraphSvg({ rows, laneCount }: { rows: GraphRow[]; laneCount: number }) {
  const x = (lane: number) => PAD_X + lane * LANE_W;
  const y = (row: number) => PAD_TOP + row * ROW_H;
  const width = PAD_X * 2 + Math.max(1, laneCount) * LANE_W - 8;
  const height = PAD_TOP * 2 + Math.max(0, rows.length - 1) * ROW_H + 6;

  return (
    <svg width={width} height={height} style={{ flexShrink: 0, display: "block" }} aria-hidden>
      {rows.map((row) => (row.edges.length === 0 ? null : (
        <g key={`e-${row.oid}`}>
          {row.edges.map((edge, i) => {
            const x0 = x(row.lane);
            const x1 = x(edge.lane);
            const y0 = y(row.row);
            const y1 = y(edge.row);
            return (
              <path
                key={`${row.oid}-${i}`}
                d={x0 === x1
                  ? `M ${x0} ${y0} V ${y1 + DOT_R}`
                  : `M ${x0} ${y0} H ${x1} V ${y1 + DOT_R}`}
                fill="none"
                stroke="var(--border)"
                strokeWidth={1.5}
              />
            );
          })}
        </g>
      )))}
      {rows.map((row) => (
        <g key={`n-${row.oid}`}>
          <circle cx={x(row.lane)} cy={y(row.row)} r={DOT_R} fill={row.refs.length > 0 ? "var(--accent)" : "var(--text-dim)"} />
        </g>
      ))}
    </svg>
  );
}

function RefChip({ name, current }: { name: string; current: boolean }) {
  const isRemote = name.startsWith("refs/remotes/");
  const display = isRemote ? name.slice("refs/remotes/".length) : name;
  return (
    <span
      title={name}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "0 5px",
        borderRadius: 4,
        fontSize: 10,
        fontFamily: "var(--font-mono)",
        lineHeight: "15px",
        border: `1px solid ${current ? "var(--accent)" : "var(--border)"}`,
        color: current ? "var(--accent)" : "var(--text-muted)",
        background: "var(--bg-subtle)",
        flexShrink: 0,
      }}
    >
      {isRemote ? <span style={{ color: "var(--text-dim)" }}>↗</span> : null}
      {display}
    </span>
  );
}

export function GitPanel({ projectRoot, onOpenWorktree, onClose }: Props) {
  const { t } = useI18n();
  const [data, setData] = useState<GitGraphData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"graph" | "branches">("graph");
  const [newBranch, setNewBranch] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/git?cwd=${encodeURIComponent(projectRoot)}`)
      .then((r) => r.json())
      .then((d: GitGraphData & { error?: string }) => {
        if (cancelled) return;
        if (d.error) setError(d.error);
        setData(d);
      })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, [projectRoot, refreshKey]);

  const { rows, laneCount } = useMemo(() => {
    if (!data) return { rows: [], laneCount: 0 };
    const laidOut = layoutGitGraph(data.commits, toRefsMap(data.commits));
    const laneCount = laidOut.reduce((max, r) => Math.max(max, r.lane + 1), 0);
    return { rows: laidOut, laneCount };
  }, [data]);

  const createBranch = useCallback(async (branchName?: string) => {
    const branch = (branchName ?? newBranch).trim().replace(/^origin\//, "");
    if (!branch || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/worktrees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: projectRoot, branch }),
      });
      const d = await res.json().catch(() => ({})) as { path?: string; error?: string };
      if (!res.ok || d.error || !d.path) {
        setCreateError(d.error ?? `HTTP ${res.status}`);
        return;
      }
      setNewBranch("");
      onOpenWorktree(d.path);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  }, [newBranch, creating, projectRoot, onOpenWorktree]);

  const openBranch = useCallback(async (branch: GitGraphBranch) => {
    if (!branch.worktreePath) {
      setTab("branches");
      await createBranch(branch.name);
      return;
    }
    onOpenWorktree(branch.worktreePath);
  }, [createBranch, onOpenWorktree]);

  const branchRows = useMemo(() => {
    const all = new Map<string, GitGraphBranch>();
    for (const b of data?.branches ?? []) all.set(b.name, b);
    for (const b of data?.branches ?? []) {
      if (b.name.startsWith("refs/remotes/")) {
        const local = b.name.slice("refs/remotes/".length).split("/").slice(1).join("/");
        if (!all.has(local)) all.set(b.name, b);
      }
    }
    return [...all.values()].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (a.name < b.name ? -1 : 1));
  }, [data]);

  return (
    <div
      role="dialog"
      aria-label={t("git.panelTitle")}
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
          width: "min(880px, 100%)",
          height: "min(640px, 100%)",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 10,
          boxShadow: "0 18px 50px rgba(0,0,0,0.4)",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
          <span style={{ fontWeight: 600, fontSize: 14 }}>{t("git.panelTitle")}</span>
          <span style={{ color: "var(--text-dim)", fontSize: 12, fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{projectRoot}</span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            {(["graph", "branches"] as const).map((key) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                style={{
                  padding: "4px 12px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 12,
                  background: tab === key ? "var(--bg-selected)" : "none",
                  color: tab === key ? "var(--text)" : "var(--text-muted)",
                }}
              >
                {key === "graph" ? t("git.tabGraph") : t("git.tabBranches")}
              </button>
            ))}
          </span>
          <button
            onClick={onClose}
            aria-label={t("chat.close")}
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-dim)", fontSize: 16, lineHeight: 1, padding: "2px 6px" }}
          >
            ✕
          </button>
        </div>

        {error && !data && (
          <div style={{ padding: 20, color: "#f87171", fontSize: 13 }}>{error}</div>
        )}

        {tab === "graph" && (
          <div style={{ flex: 1, overflow: "auto", padding: "8px 0" }}>
            {rows.length === 0 ? (
              <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13 }}>
                {data?.isGit === false ? t("git.notGit") : t("git.noCommits")}
              </div>
            ) : (
              <div style={{ display: "flex", minWidth: "max-content" }}>
                <div style={{ padding: "0 0 0 4px" }}>
                  <GraphSvg rows={rows} laneCount={laneCount} />
                </div>
                <div style={{ flex: 1, minWidth: 420 }}>
                  {rows.map((row) => (
                    <div key={row.oid} style={{ height: ROW_H, display: "flex", alignItems: "center", gap: 8, paddingRight: 16 }}>
                      <div style={{ display: "flex", gap: 4, flexShrink: 0, minWidth: 0 }}>
                        {row.refs.slice(0, 3).map((ref) => (
                          <RefChip key={ref} name={ref} current={ref === data?.currentBranch} />
                        ))}
                      </div>
                      <span
                        style={{
                          flex: 1,
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontSize: 12,
                          color: "var(--text)",
                        }}
                        title={`${row.oid} — ${row.subject}`}
                      >
                        {row.subject}
                      </span>
                      <span style={{ flexShrink: 0, color: "var(--text-dim)", fontSize: 11, fontFamily: "var(--font-mono)" }}>
                        {row.oid.slice(0, 7)}
                      </span>
                      <span style={{ flexShrink: 0, color: "var(--text-dim)", fontSize: 11, width: 74, textAlign: "right" }}>
                        {formatDate(row.date)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "branches" && (
          <div style={{ flex: 1, overflow: "auto", padding: 12 }}>
            <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "center" }}>
              <input
                value={newBranch}
                onChange={(e) => setNewBranch(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void createBranch(); }}
                placeholder={t("git.newBranchPlaceholder")}
                style={{
                  flex: 1,
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: 13,
                }}
              />
              <button
                onClick={() => void createBranch()}
                disabled={creating || !newBranch.trim()}
                style={{
                  padding: "6px 14px",
                  borderRadius: 6,
                  border: "none",
                  cursor: creating ? "default" : "pointer",
                  background: "var(--accent)",
                  color: "#fff",
                  fontSize: 13,
                }}
              >
                {creating ? "…" : t("git.createSwitch")}
              </button>
            </div>
            {createError && <div style={{ color: "#f87171", fontSize: 12, marginBottom: 10 }}>{createError}</div>}
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {branchRows.map((branch) => (
                <div
                  key={branch.name}
                  onClick={() => void openBranch(branch)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "7px 10px",
                    borderRadius: 6,
                    cursor: "pointer",
                    background: branch.isCurrent ? "var(--bg-selected)" : "transparent",
                  }}
                >
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: branch.isCurrent ? "var(--accent)" : "var(--text)" }}>
                    {branch.name.replace(/^refs\/heads\//, "").replace(/^refs\/remotes\//, "")}
                  </span>
                  {branch.isCurrent && (
                    <span style={{ fontSize: 10, color: "var(--accent)", border: "1px solid var(--accent)", borderRadius: 4, padding: "0 5px", lineHeight: "15px" }}>
                      {t("git.current")}
                    </span>
                  )}
                  <span style={{ marginLeft: "auto", color: "var(--text-dim)", fontSize: 11, fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {branch.worktreePath ?? t("git.notCheckedOut")}
                  </span>
                </div>
              ))}
              {branchRows.length === 0 && (
                <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13, textAlign: "center" }}>{t("git.noBranches")}</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function toRefsMap(commits: GitGraphData["commits"]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const c of commits) {
    if (c.refs.length > 0) map.set(c.oid, c.refs);
  }
  return map;
}