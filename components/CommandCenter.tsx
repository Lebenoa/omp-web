"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useTheme } from "@/hooks/useTheme";
import { setBlockCollapsedDefault, useBlockCollapseDefault } from "@/hooks/useBlockCollapse";
import type { SessionInfo } from "@/lib/types";

interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  run: () => void;
}

interface CommandCenterProps {
  open: boolean;
  activeCwd: string | null;
  canExport: boolean;
  onClose: () => void;
  onSelectSession: (session: SessionInfo) => void;
  onNewChat: (cwd: string) => void;
  onOpenSettings: () => void;
  onExport: () => void;
}

/** Case-insensitive subsequence match, so "tdlst" finds "TodoList". */
export function matches(query: string, text: string): boolean {
  const q = query.toLowerCase();
  const hay = text.toLowerCase();
  if (q.length === 0) return true;
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i += 1) {
    if (hay[i] === q[qi]) qi += 1;
  }
  return qi === q.length;
}

type Item =
  | { kind: "action"; id: string; label: string; hint?: string; disabled?: boolean; run: () => void }
  | { kind: "session"; id: string; label: string; hint?: string; session: SessionInfo };

/**
 * Command center / quick pick (Ctrl+K or Ctrl+P): app actions plus
 * fuzzy session jump, filtered as you type. Pure client — the only data
 * dependency is the /api/sessions list, loaded when the palette opens.
 */
export function CommandCenter({
  open,
  activeCwd,
  canExport,
  onClose,
  onSelectSession,
  onNewChat,
  onOpenSettings,
  onExport,
}: CommandCenterProps) {
  const { t } = useI18n();
  const { toggleTheme } = useTheme();
  const collapsedByDefault = useBlockCollapseDefault("thinking");
  const [query, setQuery] = useState("");
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Reset + load the session list each time the palette opens.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlight(0);
    setSessions(null);
    let cancelled = false;
    void fetch("/api/sessions", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ sessions: SessionInfo[] }>) : null))
      .then((d) => {
        if (!cancelled) setSessions(d?.sessions ?? []);
      })
      .catch(() => {
        if (!cancelled) setSessions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const list: CommandAction[] = [
      {
        id: "new-chat",
        label: t("commandCenter.newChat"),
        hint: activeCwd ? undefined : t("commandCenter.newChatHint"),
        disabled: !activeCwd,
        run: () => {
          if (!activeCwd) return;
          onClose();
          onNewChat(activeCwd);
        },
      },
      {
        id: "toggle-theme",
        label: t("commandCenter.toggleTheme"),
        run: () => {
          onClose();
          toggleTheme();
        },
      },
      {
        id: "settings",
        label: t("commandCenter.settings"),
        run: () => {
          onClose();
          onOpenSettings();
        },
      },
    ];
    if (canExport) {
      list.push({
        id: "export-session",
        label: t("commandCenter.exportSession"),
        run: () => {
          onClose();
          onExport();
        },
      });
    }
    list.push({
      id: "toggle-collapse",
      label: collapsedByDefault ? t("commandCenter.thinkingExpanded") : t("commandCenter.thinkingCollapsed"),
      run: () => {
        onClose();
        setBlockCollapsedDefault("thinking", !collapsedByDefault);
      },
    });
    return list;
  }, [activeCwd, canExport, collapsedByDefault, onClose, onExport, onNewChat, onOpenSettings, t, toggleTheme]);

  const items = useMemo<Item[]>(() => {
    const actionItems: Item[] = actions
      .filter((a) => matches(query, a.label))
      .map((a) => ({ kind: "action", id: a.id, label: a.label, hint: a.hint, disabled: a.disabled, run: a.run }));
    const sessionItems: Item[] = (sessions ?? [])
      .filter((s) => matches(query, `${s.firstMessage} ${s.cwd} ${s.id}`))
      .slice(0, 20)
      .map((s) => ({ kind: "session", id: s.id, label: s.firstMessage || s.id, hint: s.cwd, session: s }));
    return [...actionItems, ...sessionItems];
  }, [actions, query, sessions]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent): void => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight((h) => (items.length === 0 ? 0 : Math.min(h + 1, items.length - 1)));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((h) => Math.max(h - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = items[Math.min(highlight, items.length - 1)];
        if (!item) return;
        if (item.kind === "action" && item.disabled) return;
        if (item.kind === "session") {
          onClose();
          onSelectSession(item.session);
        } else {
          item.run();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [highlight, items, onClose, onSelectSession, open]);

  if (!open) return null;

  const groups: Array<{ label: string; itemIds: number[] }> = [];
  const actionIds: number[] = [];
  const sessionIds: number[] = [];
  items.forEach((item, index) => {
    if (item.kind === "action") actionIds.push(index);
    else sessionIds.push(index);
  });
  if (actionIds.length > 0) groups.push({ label: t("commandCenter.actions"), itemIds: actionIds });
  if (sessionIds.length > 0) groups.push({ label: t("commandCenter.sessions"), itemIds: sessionIds });

  return (
    <div
      className="command-center-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="command-center" role="dialog" aria-label={t("commandCenter.title")}>
        <input
          ref={inputRef}
          className="command-center-input"
          type="text"
          value={query}
          placeholder={t("commandCenter.placeholder")}
          aria-label={t("commandCenter.title")}
          onChange={(e) => {
            setQuery(e.target.value);
            setHighlight(0);
          }}
        />
        <div className="command-center-list">
          {groups.length === 0 && <div className="command-center-empty">{t("commandCenter.noResults")}</div>}
          {groups.map((group) => (
            <div key={group.label}>
              <div className="command-center-group-label">{group.label}</div>
              {group.itemIds.map((index) => {
                const item = items[index];
                const highlighted = index === highlight;
                return (
                  <div
                    key={item.id}
                    className={`command-center-item${highlighted ? " is-highlighted" : ""}`}
                    role="option"
                    aria-selected={highlighted}
                    onMouseEnter={() => setHighlight(index)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (item.kind === "action" && item.disabled) return;
                      if (item.kind === "session") {
                        onClose();
                        onSelectSession(item.session);
                      } else {
                        item.run();
                      }
                    }}
                  >
                    <span className="command-center-item-label">{item.label}</span>
                    {item.kind === "action" && item.disabled
                      ? <span className="command-center-item-hint">{item.hint}</span>
                      : item.hint ? <span className="command-center-item-hint">{item.hint}</span> : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}