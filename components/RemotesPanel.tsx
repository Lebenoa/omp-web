"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";

interface SshHostInfo { name: string; hostName: string; user: string | null; }
interface DockerContext { name: string; current: boolean; }
interface RemoteEntry { name: string; isDir: boolean; size: number | null; }

type BrowseTarget =
  | { kind: "ssh"; host: string; path: string }
  | { kind: "docker"; container: string; path: string };

interface RemotePin {
  kind: "ssh" | "docker";
  /** ssh host or docker container. */
  target: string;
  path: string;
}

const PINS_KEY = "omp-remote-pins";

function loadPins(): RemotePin[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PINS_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((pin): pin is RemotePin => {
      if (!pin || typeof pin !== "object") return false;
      const record = pin as Record<string, unknown>;
      return (record.kind === "ssh" || record.kind === "docker")
        && typeof record.target === "string" && record.target.length > 0
        && typeof record.path === "string" && record.path.length > 0;
    });
  } catch {
    return [];
  }
}

function savePins(pins: RemotePin[]): void {
  try {
    localStorage.setItem(PINS_KEY, JSON.stringify(pins));
  } catch { /* storage unavailable */ }
}

function formatSize(size: number | null): string {
  if (size === null) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function RemotesPanel({ onClose, onOpenWorkspace }: { onClose: () => void; onOpenWorkspace?: (cwd: string) => void }) {
  const { t } = useI18n();
  const [sshHosts, setSshHosts] = useState<SshHostInfo[]>([]);
  const [dockerContexts, setDockerContexts] = useState<DockerContext[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<BrowseTarget | null>(null);
  const [pins, setPins] = useState<RemotePin[]>([]);
  const [justPinned, setJustPinned] = useState(false);
  const [path, setPath] = useState<string>("");
  const [entries, setEntries] = useState<RemoteEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [content, setContent] = useState<{ text: string; size: number; truncated: boolean; at: string } | null>(null);

  useEffect(() => {
    setPins(loadPins());
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/remotes")
      .then((r) => r.json())
      .then((d: { sshHosts?: SshHostInfo[]; dockerContexts?: DockerContext[]; error?: string }) => {
        if (cancelled) return;
        if (d.error) setError(d.error);
        setSshHosts(d.sshHosts ?? []);
        setDockerContexts(d.dockerContexts ?? []);
      })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, []);

  const browse = useCallback(async (next: BrowseTarget) => {
    setBusy(true);
    setError(null);
    setContent(null);
    setTarget(next);
    setPath(next.path);
    try {
      const url = next.kind === "ssh"
        ? `/api/remotes/ssh/${encodeURIComponent(next.host)}?mode=list&path=${encodeURIComponent(next.path)}`
        : `/api/remotes/docker/${encodeURIComponent(next.container)}?path=${encodeURIComponent(next.path)}`;
      const res = await fetch(url);
      const data = await res.json().catch(() => ({})) as { entries?: RemoteEntry[]; error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        setEntries(null);
        return;
      }
      setEntries(data.entries ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setEntries(null);
    } finally {
      setBusy(false);
    }
  }, []);

  const openFile = useCallback(async (at: string, name: string, sizePx: number | null) => {
    if (!target) return;
    if (sizePx === null || sizePx > 1024 * 1024) {
      // Don't stream multi-megabyte files through the inspector.
      setContent({ text: `[file too large to preview (~${formatSize(sizePx)})]`, size: sizePx ?? 0, truncated: true, at });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const url = target.kind === "ssh"
        ? `/api/remotes/ssh/${encodeURIComponent(target.host)}?mode=read&path=${encodeURIComponent(at)}`
        : `/api/remotes/docker/${encodeURIComponent(target.container)}?mode=read&path=${encodeURIComponent(at)}`;
      const res = await fetch(url);
      const data = await res.json().catch(() => ({})) as { content?: string; size?: number; truncated?: boolean; error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setContent({ text: data.content ?? "", size: data.size ?? 0, truncated: data.truncated === true, at: `${at} (${name})` });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [target]);

  const hostLabel = (host: SshHostInfo): string => {
    const base = host.name === host.hostName ? host.name : `${host.name} (${host.hostName})`;
    return host.user ? `${host.user}@${base}` : base;
  };

  const pinKey = (pin: RemotePin): string => `${pin.kind}:${pin.target}:${pin.path}`;
  const currentPin = (): RemotePin | null => {
    if (!target) return null;
    const probe: RemotePin = {
      kind: target.kind,
      target: target.kind === "ssh" ? target.host : target.container,
      path,
    };
    return pins.find((pin) => pinKey(pin) === pinKey(probe)) ?? null;
  };

  const togglePin = useCallback(() => {
    if (!target) return;
    const probe: RemotePin = {
      kind: target.kind,
      target: target.kind === "ssh" ? target.host : target.container,
      path,
    };
    setPins((previous) => {
      const existing = previous.find((pin) => pinKey(pin) === pinKey(probe));
      const next = existing
        ? previous.filter((pin) => pinKey(pin) !== pinKey(probe))
        : [...previous, probe];
      savePins(next);
      return next;
    });
    setJustPinned((previous) => !previous);
  }, [target, path]);

  const removePin = useCallback((pin: RemotePin) => {
    setPins((previous) => {
      const next = previous.filter((other) => pinKey(other) !== pinKey(pin));
      savePins(next);
      return next;
    });
  }, []);

  const openWorkspace = useCallback(async (mode: "sshfs" | "exec") => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/remotes/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: target.kind === "ssh" ? target.host : target.container,
          root: path,
          mode,
        }),
      });
      const data = await res.json().catch(() => ({})) as { cwd?: string; error?: string };
      if (!res.ok || data.error || !data.cwd) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      onOpenWorkspace?.(data.cwd);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [target, path, onOpenWorkspace, onClose]);

  return (
    <div
      role="dialog"
      aria-label={t("remotes.title")}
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
          width: "min(860px, 100%)",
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
          <span style={{ fontWeight: 600, fontSize: 14 }}>{t("remotes.title")}</span>
          <span style={{ marginLeft: "auto" }} />
          <button
            onClick={onClose}
            aria-label={t("chat.close")}
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-dim)", fontSize: 16, lineHeight: 1, padding: "2px 6px" }}
          >
            ✕
          </button>
        </div>

        {error && <div style={{ padding: "8px 16px", color: "#f87171", fontSize: 12 }}>{error}</div>}

        {!target && (
          <div style={{ flex: 1, overflow: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 18 }}>
            {pins.length > 0 && (
              <section>
                <h3 style={{ margin: "0 0 8px", fontSize: 12, color: "var(--text-dim)", fontWeight: 600 }}>{t("remotes.workspaces")}</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {pins.map((pin) => (
                    <div key={pinKey(pin)} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <button
                        onClick={() => pin.kind === "ssh"
                          ? void browse({ kind: "ssh", host: pin.target, path: pin.path })
                          : void browse({ kind: "docker", container: pin.target, path: pin.path })}
                        style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", cursor: "pointer", textAlign: "left", fontSize: 12, fontFamily: "var(--font-mono)", minWidth: 0 }}
                      >
                        <span style={{ color: "var(--accent)", flexShrink: 0 }}>{pin.kind === "ssh" ? "↗" : "◆"}</span>
                        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pin.target} : {pin.path}</span>
                      </button>
                      <button
                        onClick={() => removePin(pin)}
                        title={t("remotes.removePin")}
                        aria-label={t("remotes.removePin")}
                        style={{ flexShrink: 0, background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer", fontSize: 12, padding: "6px 8px" }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <section>
              <h3 style={{ margin: "0 0 8px", fontSize: 12, color: "var(--text-dim)", fontWeight: 600 }}>{t("remotes.sshHosts")}</h3>
              {sshHosts.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("remotes.noSshHosts")}</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {sshHosts.map((host) => (
                    <button
                      key={host.name}
                      onClick={() => void browse({ kind: "ssh", host: host.name, path: "~" })}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", cursor: "pointer", textAlign: "left", fontSize: 12, fontFamily: "var(--font-mono)" }}
                    >
                      <span style={{ color: "var(--accent)" }}>↗</span>
                      {hostLabel(host)}
                    </button>
                  ))}
                </div>
              )}
            </section>
            <section>
              <h3 style={{ margin: "0 0 8px", fontSize: 12, color: "var(--text-dim)", fontWeight: 600 }}>{t("remotes.docker")}</h3>
              {dockerContexts.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("remotes.noDocker")}</div>
              ) : (
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {dockerContexts.map((c) => `${c.current ? "● " : ""}${c.name}`).join("  ·  ")}
                </div>
              )}
            </section>
          </div>
        )}

        {target && (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
              <button
                onClick={() => { setTarget(null); setEntries(null); setContent(null); }}
                style={{ padding: "2px 8px", borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text-muted)", cursor: "pointer", fontSize: 11 }}
              >
                ← {t("remotes.back")}
              </button>
              <span style={{ flex: 1, fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
                {target.kind === "ssh" ? target.host : target.container} : {path}
              </span>
              <button
                onClick={togglePin}
                title={currentPin() ? t("remotes.unpin") : t("remotes.pin")}
                aria-pressed={currentPin() !== null}
                style={{ flexShrink: 0, padding: "3px 10px", borderRadius: 5, border: "1px solid var(--border)", background: currentPin() ? "rgba(37,99,235,0.12)" : "var(--bg)", color: currentPin() ? "var(--accent)" : "var(--text-muted)", cursor: "pointer", fontSize: 11 }}
              >
                {currentPin() ? (justPinned ? "✓ " : "") + t("remotes.pinned") : t("remotes.pin")}
              </button>
              <button
                onClick={() => void openWorkspace("sshfs")}
                disabled={busy}
                title={t("remotes.openMountHint")}
                style={{ flexShrink: 0, padding: "3px 10px", borderRadius: 5, border: "none", background: "var(--accent)", color: "#fff", cursor: busy ? "default" : "pointer", fontSize: 11, opacity: busy ? 0.6 : 1 }}
              >
                {busy ? "…" : t("remotes.openMount")}
              </button>
              <button
                onClick={() => void openWorkspace("exec")}
                disabled={busy}
                title={t("remotes.openExecHint")}
                style={{ flexShrink: 0, padding: "3px 10px", borderRadius: 5, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", cursor: busy ? "default" : "pointer", fontSize: 11, opacity: busy ? 0.6 : 1 }}
              >
                {t("remotes.openExec")}
              </button>
              {busy && <span style={{ color: "var(--text-dim)", fontSize: 11 }}>…</span>}
            </div>
            <div style={{ flex: 1, overflow: "auto", padding: 8 }}>
              {content ? (
                <div>
                  <div style={{ fontSize: 11, color: "var(--text-dim)", marginBottom: 6 }}>{content.at}</div>
                  {content.truncated && <div style={{ fontSize: 11, color: "var(--warning)", marginBottom: 6 }}>{t("remotes.truncated")}</div>}
                  <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>{content.text}</pre>
                </div>
              ) : entries === null ? (
                <div style={{ fontSize: 12, color: "var(--text-dim)", padding: 12 }}>{t("remotes.loading")}</div>
              ) : entries.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-dim)", padding: 12 }}>{t("remotes.empty")}</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                  {path !== "/" && path !== "~" && (
                    <button
                      onClick={() => { const parent = path.split("/").slice(0, -1).join("/") || "/"; void browse({ ...target, path: parent }); }}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", background: "none", border: "none", color: "var(--accent)", cursor: "pointer", textAlign: "left", fontFamily: "var(--font-mono)", fontSize: 12 }}
                    >
                      ..
                    </button>
                  )}
                  {entries.map((entry) => (
                    <button
                      key={entry.name}
                      onClick={() => entry.isDir
                        ? void browse({ ...target, path: `${path === "~" ? "~" : path}/${entry.name}`.replace("~//", "~/") })
                        : void openFile(`${path === "~" ? "~" : path}/${entry.name}`, entry.name, entry.size)}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", background: "none", border: "none", color: entry.isDir ? "var(--text)" : "var(--text-muted)", cursor: "pointer", textAlign: "left", fontFamily: "var(--font-mono)", fontSize: 12, width: "100%" }}
                    >
                      <span style={{ flexShrink: 0, width: 14, color: entry.isDir ? "var(--accent)" : "var(--text-dim)" }}>{entry.isDir ? "▸" : "·"}</span>
                      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.name}</span>
                      {!entry.isDir && <span style={{ flexShrink: 0, color: "var(--text-dim)", fontSize: 10 }}>{formatSize(entry.size)}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}