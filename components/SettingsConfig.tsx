"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ModelsConfig } from "./ModelsConfig";
import { SkillsConfig } from "./SkillsConfig";
import { PluginsConfig } from "./PluginsConfig";
import { AccessConfig } from "./AccessConfig";
import { SyncConfig } from "./SyncConfig";
import { PairConfig } from "./PairConfig";
import { BotConfig } from "./BotConfig";
import { FeedbackCenter } from "./FeedbackCenter";
import { UsageConfig } from "./UsageConfig";
import { PermissionsConfig } from "./PermissionsConfig";
import { SearchableSelect } from "./SearchableSelect";
import { refreshOmpTheme, useTheme } from "@/hooks/useTheme";
import { useI18n } from "@/hooks/useI18n";
import { refreshDisplaySettings } from "@/hooks/useDisplaySettings";
import { setBlockCollapsedDefault, useBlockCollapseDefaults } from "@/hooks/useBlockCollapse";
import { setSendKeybinding, useSendKeybinding } from "@/hooks/useSendKeybinding";
import { sendAgentCommand, type RuntimeSessionBinding } from "@/lib/agent-client";
import type {
  McpConfigResponse,
  McpScopeConfig,
  McpServerConfig,
  McpServerEntry,
  McpTransport,
  SettingsField,
  SettingsResponse,
  SettingsValue,
  WebThemePalette,
} from "@/lib/settings-api";
import styles from "./SettingsConfig.module.css";

type SettingsSection = "models" | "themes" | "skills" | "plugins" | "mcp" | "access" | "permissions" | "sync" | "pair" | "bots" | "feedback" | "usage" | `settings:${string}`;

/** MCP config keys with a dedicated form control; everything else is advanced JSON. */
const MCP_FORM_KEYS = new Set(["type", "command", "args", "env", "cwd", "url", "headers", "timeout"]);

interface SettingsConfigProps {
  cwd?: string | null;
  sessionId: string | null;
  runtimeId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
  initialSection?: SettingsSection;
  onClose: () => void;
  onModelsChanged?: () => void;
  onReloaded?: (runtimeId: string | null) => void;
}

const CORE_SECTIONS: Array<{ id: SettingsSection; label: string; labelKey: string; icon: string; requiresCwd?: boolean }> = [
  { id: "models", label: "Models", labelKey: "common.models", icon: "model" },
  { id: "themes", label: "UI", labelKey: "settings.sectionUi", icon: "theme" },
  { id: "skills", label: "Skills", labelKey: "common.skills", icon: "skill", requiresCwd: true },
  { id: "plugins", label: "Plugins", labelKey: "common.plugins", icon: "plugin", requiresCwd: true },
  { id: "mcp", label: "MCP", labelKey: "settings.sectionMcp", icon: "mcp" },
  { id: "access", label: "Access", labelKey: "settings.sectionAccess", icon: "access" },
  { id: "permissions", label: "Permissions", labelKey: "settings.sectionPermissions", icon: "permissions" },
  { id: "sync", label: "Sync", labelKey: "settings.sectionSync", icon: "sync" },
  { id: "pair", label: "Remote control", labelKey: "settings.sectionPair", icon: "pair" },
  { id: "bots", label: "Task agents", labelKey: "settings.sectionBots", icon: "bots" },
  { id: "feedback", label: "Feedback", labelKey: "settings.sectionFeedback", icon: "feedback" },
  { id: "usage", label: "Usage", labelKey: "settings.sectionUsage", icon: "usage" },
];

const ICON_PATHS: Record<string, React.ReactNode> = {
  model: <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9zM9 1v3m6-3v3M9 20v3m6-3v3M1 9h3m16 0h3M1 15h3m16 0h3"/></>,
  theme: <><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z"/></>,
  skill: <><path d="m12 3 8 4-8 4-8-4 8-4Z"/><path d="m4 12 8 4 8-4M4 17l8 4 8-4"/></>,
  plugin: <><path d="M8 3v5m8-5v5M6 8h12v5a6 6 0 0 1-12 0V8Zm6 11v3"/></>,
  mcp: <><circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M8 7.5 11 16m5-8.5L13 16M8 6h8"/></>,
  access: <><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v2"/></>,
  permissions: <><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></>,
  sync: <><path d="M21 12a9 9 0 1 1-2.6-6.3M21 3v6h-6"/><path d="M3 12a9 9 0 0 1 2.6-6.3"/><path d="M3 21v-6h6"/></>,
  pair: <><rect x="8" y="4" width="8" height="10" rx="1.5"/><path d="M12 14v4m-4 0h8"/><path d="M4 8h0M4 16h0M20 8h0M20 16h0"/></>,
  bots: <><circle cx="12" cy="7" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/><circle cx="9" cy="7" r="1"/><circle cx="15" cy="7" r="1"/></>,
  feedback: <><path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8m-8 3h5"/></>,
  usage: <><path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-6"/></>,
  appearance: <><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/></>,
  interaction: <><path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8m-8 3h5"/></>,
  context: <><path d="M5 3h11l3 3v15H5z"/><path d="M15 3v4h4M8 11h8m-8 4h8"/></>,
  memory: <><path d="M9 4a3 3 0 0 0-3 3v1a3 3 0 0 0-1 5v1a3 3 0 0 0 3 3h1m6-13a3 3 0 0 1 3 3v1a3 3 0 0 1 1 5v1a3 3 0 0 1-3 3h-1M9 4v16m6-16v16"/></>,
  files: <><path d="M3 6h7l2 2h9v11H3z"/></>,
  shell: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/></>,
  tools: <><path d="m14 6 4-4 4 4-4 4M3 18l8-8m-6 4 5 5-3 3-5-5 3-3Z"/></>,
  tasks: <><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2m-3 7 1 1 2-2m-3 7 1 1 2-2"/></>,
  providers: <><path d="M7 4h10v5H7zM4 15h6v5H4zm10 0h6v5h-6zM12 9v3m-5 0h10M7 12v3m10-3v3"/></>,
};

function SettingsIcon({ kind }: { kind: string }) {
  return <svg className={styles.navIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICON_PATHS[kind] ?? ICON_PATHS.tools}</svg>;
}

function conditionVisible(field: SettingsField, values: Map<string, SettingsValue>): boolean {
  switch (field.condition) {
    case undefined: return true;
    case "hasImageProtocol": return false;
    case "advisorEnabled": return values.get("advisor.enabled") === true;
    case "hindsightActive": return values.get("memory.backend") === "hindsight";
    case "mnemopiActive": return values.get("memory.backend") === "mnemopi";
    case "autolearnActive": return values.get("autolearn.enabled") === true;
    case "autoThinkingActive": return values.get("defaultThinkingLevel") === "auto";
    case "usageAwareFallbackEnabled": return values.get("retry.usageAwareFallback") === true;
    case "planModeEnabled": return values.get("plan.enabled") === true;
    case "unexpectedStopDetection": return values.get("features.unexpectedStopDetection") === true;
    default: return true;
  }
}

function TextSetting({ field, busy, onSave }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void }) {
  const [value, setValue] = useState(field.type === "secret" ? "" : String(field.value ?? ""));
  useEffect(() => {
    setValue(field.type === "secret" ? "" : String(field.value ?? ""));
  }, [field.path, field.type, field.value]);
  const persisted = field.type === "secret" ? "" : String(field.value ?? "");
  return (
    <input
      className={styles.textInput}
      type={field.type === "secret" ? "password" : "text"}
      value={value}
      disabled={busy}
      placeholder={field.type === "secret" && field.configured ? "Configured — enter to replace" : undefined}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => { if (value !== persisted && (field.type !== "secret" || value.length > 0)) onSave(value); }}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  );
}

function ProviderLimitsSetting({ field, busy, onSave }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void }) {
  const serialized = JSON.stringify(field.value ?? {}, null, 2);
  const [value, setValue] = useState(serialized);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setValue(serialized); setError(null); }, [serialized]);
  return (
    <div style={{ width: "100%" }}>
      <textarea
        className={styles.jsonEditor}
        style={{ minHeight: 92 }}
        value={value}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (value === serialized) return;
          try {
            onSave(JSON.parse(value) as Record<string, number>);
            setError(null);
          } catch (caught) {
            setError(caught instanceof Error ? caught.message : String(caught));
          }
        }}
      />
      {error && <div className={styles.error}>{error}</div>}
    </div>
  );
}

function MultiSelectSetting({ field, busy, onSave }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void }) {
  const selected = Array.isArray(field.value) ? field.value : [];
  const toggle = (value: string) => onSave(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const next = [...selected];
    [next[index], next[target]] = [next[target], next[index]];
    onSave(next);
  };
  return (
    <div className={styles.multiSelect}>
      {field.options?.map((option) => {
        const index = selected.indexOf(option.value);
        return (
          <span key={option.value} className={styles.choice} data-selected={index >= 0} title={option.description}>
            <button type="button" className={styles.choiceToggle} disabled={busy} onClick={() => toggle(option.value)}>{option.label}</button>
            {field.ordered && index >= 0 && <span className={styles.reorder}><button type="button" disabled={busy || index === 0} onClick={() => move(index, -1)}>←</button><button type="button" disabled={busy || index === selected.length - 1} onClick={() => move(index, 1)}>→</button></span>}
          </span>
        );
      })}
    </div>
  );
}

function SettingControl({ field, busy, onSave }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void }) {
  if (field.type === "boolean") return <button type="button" className={styles.switch} data-on={field.value === true} disabled={busy} aria-pressed={field.value === true} onClick={() => onSave(field.value !== true)} />;
  if (field.type === "select") {
    return <SearchableSelect value={String(field.value ?? "")} disabled={busy} ariaLabel={field.label} options={(field.options ?? []).map((option) => ({ value: option.value, label: option.label, description: option.description }))} onChange={(value) => onSave(typeof field.value === "number" || typeof field.defaultValue === "number" ? Number(value) : value)} />;
  }
  if (field.type === "multiselect") return <MultiSelectSetting field={field} busy={busy} onSave={onSave} />;
  if (field.type === "providerLimits") return <ProviderLimitsSetting field={field} busy={busy} onSave={onSave} />;
  return <TextSetting field={field} busy={busy} onSave={onSave} />;
}

function SettingRow({ field, busy, error, onSave, id, flash }: { field: SettingsField; busy: boolean; error?: string; onSave: (value: SettingsValue) => void; id?: string; flash?: boolean }) {
  return (
    <div id={id} className={id ? `${styles.settingRow} ${flash ? styles.targetFlash : ""}`.trim() : styles.settingRow}>
      <div><div className={styles.settingLabel}>{field.label}</div><div className={styles.settingDescription}>{field.description}</div>{error && <div className={styles.error}>{error}</div>}</div>
      <div className={styles.settingControl}><SettingControl field={field} busy={busy} onSave={onSave} /></div>
    </div>
  );
}

function ThemePreview({ palette }: { palette: WebThemePalette }) {
  const vars = palette.variables;
  return (
    <div className={styles.themePreview} style={{ background: vars["--bg"] }}>
      <div className={styles.themePreviewBar} style={{ background: vars["--accent"] }} />
      <div className={styles.themePreviewPanel} style={{ background: vars["--bg-panel"], borderColor: vars["--border"] }}>
        <div className={styles.themePreviewLine} style={{ background: vars["--text"] }} />
        <div className={styles.themePreviewLine} style={{ background: vars["--text-muted"] }} />
      </div>
    </div>
  );
}

/** Settings the web client applies itself, without reloading the agent. */
const DISPLAY_SETTING_PATHS = new Set(["hideThinkingBlock"]);

export function SettingsConfig({ cwd, sessionId, runtimeId, onRuntimeIdentity, initialSection = "models", onClose, onModelsChanged, onReloaded }: SettingsConfigProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [needsReload, setNeedsReload] = useState(false);
  const [reloading, setReloading] = useState(false);
  const { theme, preference, toggleTheme, setPreference } = useTheme();
  const { locale, setLocale, supportedLocales, t } = useI18n();
  const collapseDefaults = useBlockCollapseDefaults();
  const sendKeybinding = useSendKeybinding();

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
      const response = await fetch(`/api/settings${suffix}`, { cache: "no-store" });
      const data = await response.json() as SettingsResponse & { error?: string };
      if (!response.ok || data.error) throw new Error(data.error ?? `HTTP ${response.status}`);
      setSettings(data);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  useEffect(() => { void loadSettings(); }, [loadSettings]);

  const saveSetting = useCallback(async (field: SettingsField, value: SettingsValue) => {
    setSaving((current) => new Set(current).add(field.path));
    setSaveErrors((current) => { const next = { ...current }; delete next[field.path]; return next; });
    try {
      const response = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: field.path, value }) });
      const result = await response.json() as { value?: SettingsValue; error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      setSettings((current) => current ? { ...current, fields: current.fields.map((item) => item.path === field.path ? { ...item, value: result.value ?? value, configured: true } : item) } : current);
      if (field.path === "theme.dark" || field.path === "theme.light") {
        await refreshOmpTheme(cwd);
        await loadSettings();
      } else if (DISPLAY_SETTING_PATHS.has(field.path)) {
        // Render-only settings take effect in the open transcript right away,
        // so the toggle is not a dead control until the next reload.
        await refreshDisplaySettings(cwd);
      } else {
        setNeedsReload(true);
      }
    } catch (error) {
      setSaveErrors((current) => ({ ...current, [field.path]: error instanceof Error ? error.message : String(error) }));
    } finally {
      setSaving((current) => { const next = new Set(current); next.delete(field.path); return next; });
    }
  }, [cwd, loadSettings]);

  const values = useMemo(() => new Map(settings?.fields.map((field) => [field.path, field.value]) ?? []), [settings?.fields]);
  const visibleFields = useMemo(() => settings?.fields.filter((field) => conditionVisible(field, values)) ?? [], [settings?.fields, values]);
  const activeTab = section.startsWith("settings:") ? section.slice("settings:".length) : null;
  const filteredFields = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized) return [];
    if (!activeTab) return [];
    return visibleFields.filter((field) => field.tab === activeTab && !(activeTab === "appearance" && field.group === "Theme"));
  }, [activeTab, query, visibleFields]);

  // Localized settings index: navigation, OMP tabs, canonical fields and the
  // web-specific controls (theme mode, language, thinking collapse, mappings).
  // Searching matches the label as rendered in the current locale, plus the
  // description and the owning section label; jumping opens the section and
  // scrolls to the exact control.
  interface SettingsSearchEntry {
    key: string;
    label: string;
    description: string;
    section: string;
    anchorId?: string;
    requiresCwd?: boolean;
  }
  const tabLabel = useCallback((section: string) => {
    if (section.startsWith("settings:")) {
      const id = section.slice("settings:".length);
      return settings?.tabs.find((tab) => tab.id === id)?.label ?? id;
    }
    return CORE_SECTIONS.find((item) => item.id === section)?.label ?? section;
  }, [settings?.tabs]);
  const settingsIndex = useMemo<SettingsSearchEntry[]>(() => {
    const entries: SettingsSearchEntry[] = [];
    for (const item of CORE_SECTIONS) {
      entries.push({ key: `nav:${item.id}`, label: t(item.labelKey), description: "", section: item.id, requiresCwd: item.requiresCwd });
    }
    if (settings) {
      for (const tab of settings.tabs) {
        entries.push({ key: `tab:${tab.id}`, label: tab.label, description: "", section: `settings:${tab.id}` });
      }
      for (const field of visibleFields) {
        const inThemePage = field.tab === "appearance" && field.group === "Theme";
        if (!field.tab && !inThemePage) continue;
        entries.push({
          key: `field:${field.path}`,
          label: field.label,
          description: field.description ?? "",
          section: inThemePage ? "themes" : `settings:${field.tab}`,
          anchorId: `setting-${field.path}`,
        });
      }
    }
    entries.push(
      { key: "web:themeMode", label: t("settings.themeMode"), description: t("settings.themeModeDesc"), section: "themes", anchorId: "setting-web-themeMode" },
      { key: "web:language", label: t("common.language"), description: t("settings.languageDesc"), section: "themes", anchorId: "setting-web-language" },
      { key: "web:collapseThinking", label: t("settings.collapseThinking"), description: t("settings.collapseThinkingDesc"), section: "themes", anchorId: "setting-web-collapseThinking" },
      { key: "web:collapseBash", label: t("settings.collapseBash"), description: t("settings.collapseBashDesc"), section: "themes", anchorId: "setting-web-collapseBash" },
      { key: "web:collapseTodo", label: t("settings.collapseTodo"), description: t("settings.collapseTodoDesc"), section: "themes", anchorId: "setting-web-collapseTodo" },
      { key: "web:collapseEdit", label: t("settings.collapseEdit"), description: t("settings.collapseEditDesc"), section: "themes", anchorId: "setting-web-collapseEdit" },
      { key: "web:collapseAsk", label: t("settings.collapseAsk"), description: t("settings.collapseAskDesc"), section: "themes", anchorId: "setting-web-collapseAsk" },
      { key: "web:sendShortcut", label: t("settings.sendShortcut"), description: t("settings.sendShortcutDesc"), section: "themes", anchorId: "setting-web-sendShortcut" },
      { key: "web:themeDark", label: t("settings.themeMapping", { mode: "dark" }), description: "", section: "themes", anchorId: "setting-theme-dark" },
      { key: "web:themeLight", label: t("settings.themeMapping", { mode: "light" }), description: "", section: "themes", anchorId: "setting-theme-light" },
    );
    return entries;
  }, [settings, visibleFields, t]);
  const searchResults = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];
    return settingsIndex.filter((entry) => {
      const haystack = `${entry.label} ${entry.description} ${tabLabel(entry.section)}`.toLowerCase();
      return haystack.includes(normalized);
    });
  }, [query, settingsIndex, tabLabel]);

  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);
  const [flashing, setFlashing] = useState<string | null>(null);
  const jumpToSetting = useCallback((entry: SettingsSearchEntry) => {
    setQuery("");
    setSection(entry.section as SettingsSection);
    setPendingAnchor(entry.anchorId ?? null);
  }, []);
  // Scroll and flash the target control after its section rendered; runs post-
  // commit, so the anchor exists by the time this fires. The flash clear lives
  // in a separate effect: clearing pendingAnchor here would re-run this effect
  // and its cleanup would cancel the timer.
  useEffect(() => {
    if (!pendingAnchor) return;
    const el = document.getElementById(pendingAnchor);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setFlashing(pendingAnchor);
    setPendingAnchor(null);
  }, [pendingAnchor]);
  useEffect(() => {
    if (!flashing) return;
    const timer = window.setTimeout(() => setFlashing(null), 1400);
    return () => window.clearTimeout(timer);
  }, [flashing]);
  const settingRowClass = useCallback((anchorId: string) => `${styles.settingRow} ${flashing === anchorId ? styles.targetFlash : ""}`.trim(), [flashing]);

  const close = useCallback(() => { onModelsChanged?.(); onClose(); }, [onClose, onModelsChanged]);
  const reloadActiveSession = useCallback(async () => {
    if (!sessionId) return;
    setReloading(true);
    try {
      const binding = { current: runtimeId ?? null, onIdentity: onRuntimeIdentity };
      await sendAgentCommand(sessionId, { type: "reload" }, binding);
      setNeedsReload(false);
      onReloaded?.(binding.current);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setReloading(false);
    }
  }, [onReloaded, onRuntimeIdentity, runtimeId, sessionId]);
  const selectedTab = settings?.tabs.find((tab) => tab.id === activeTab);
  const pageTitle = query.trim() ? `Search · ${searchResults.length}` : selectedTab?.label ?? "Settings";

  const renderFields = (fields: SettingsField[], groups: string[]) => {
    const orderedGroups = [...groups, ...fields.map((field) => field.group ?? "General").filter((group) => !groups.includes(group))];
    return [...new Set(orderedGroups)].map((group) => {
      const groupFields = fields.filter((field) => (field.group ?? "General") === group);
      if (!groupFields.length) return null;
      return <section className={styles.group} key={group}><h3 className={styles.groupTitle}>{group}</h3>{groupFields.map((field) => <SettingRow key={field.path} id={`setting-${field.path}`} flash={flashing === `setting-${field.path}`} field={field} busy={saving.has(field.path)} error={saveErrors[field.path]} onSave={(value) => void saveSetting(field, value)} />)}</section>;
    });
  };

  const renderThemeSection = () => {
    if (!settings) return <div className={styles.empty}>{loading ? "Loading UI…" : loadError ?? "UI unavailable"}</div>;
    return (
      <div className={styles.scrollContent}>
        <header className={styles.contentHeader}><h2 className={styles.contentTitle}>{t("settings.sectionUi")}</h2><p className={styles.contentDescription}>Interface preferences for the web client — theme mode, language and the send shortcut — plus the same dark and light theme mappings omp uses, persisted to <code>~/.omp/agent/config.yml</code> and applied here immediately.</p></header>
        <div className={styles.settingsBody}>
          <div className={styles.group}>
            <h3 className={styles.groupTitle}>{t("settings.sectionInterface")}</h3>
            <div id="setting-web-themeMode" className={settingRowClass("setting-web-themeMode")}>
              <div>
                <div className={styles.settingLabel}>{t("settings.themeMode")}</div>
                <div className={styles.settingDescription}>{t("settings.themeModeDesc")}</div>
              </div>
              <div className={styles.settingControl}><div className={styles.multiSelect} style={{ flexWrap: "nowrap" }}>
                {(["light", "dark", "auto"] as const).map((mode) => (
                  <span key={mode} className={styles.choice} data-selected={preference === mode}>
                    <button type="button" className={styles.choiceToggle} onClick={() => setPreference(mode)}>{mode === "auto" ? "System" : mode === "light" ? "Light" : "Dark"}</button>
                  </span>
                ))}
              </div></div>
            </div>
<div id="setting-web-language" className={settingRowClass("setting-web-language")}>
              <div>
                <div className={styles.settingLabel}>{t("common.language")}</div>
                <div className={styles.settingDescription}>{t("settings.languageDesc")}</div>
              </div>
              <div className={styles.settingControl}>
                <SearchableSelect
                  value={locale}
                  ariaLabel={t("common.language")}
                  options={supportedLocales.map((plugin) => ({ value: plugin.id, label: plugin.label }))}
                  onChange={(value) => setLocale(value as Parameters<typeof setLocale>[0])}
                />
              </div>
            </div>
            <div id="setting-web-sendShortcut" className={settingRowClass("setting-web-sendShortcut")}>
              <div>
                <div className={styles.settingLabel}>{t("settings.sendShortcut")}</div>
                <div className={styles.settingDescription}>{t("settings.sendShortcutDesc")}</div>
              </div>
              <div className={styles.settingControl}><div className={styles.multiSelect} style={{ flexWrap: "nowrap" }}>
                {(["enter", "ctrl-enter"] as const).map((mode) => (
                  <span key={mode} className={styles.choice} data-selected={sendKeybinding === mode}>
                    <button type="button" className={styles.choiceToggle} onClick={() => setSendKeybinding(mode)}>{mode === "enter" ? "Enter" : "Ctrl+Enter"}</button>
                  </span>
                ))}
              </div></div>
            </div>
            <div id="setting-web-collapseThinking" className={settingRowClass("setting-web-collapseThinking")}>
              <div>
                <div className={styles.settingLabel}>{t("settings.collapseThinking")}</div>
                <div className={styles.settingDescription}>{t("settings.collapseThinkingDesc")}</div>
              </div>
              <div className={styles.settingControl}>
                <button type="button" className={styles.switch} data-on={collapseDefaults.thinking} aria-pressed={collapseDefaults.thinking} aria-label={t("settings.collapseThinking")} onClick={() => setBlockCollapsedDefault("thinking", !collapseDefaults.thinking)} />
              </div>
            </div>
            <div id="setting-web-collapseBash" className={settingRowClass("setting-web-collapseBash")}>
              <div>
                <div className={styles.settingLabel}>{t("settings.collapseBash")}</div>
                <div className={styles.settingDescription}>{t("settings.collapseBashDesc")}</div>
              </div>
              <div className={styles.settingControl}>
                <button type="button" className={styles.switch} data-on={collapseDefaults.bash} aria-pressed={collapseDefaults.bash} aria-label={t("settings.collapseBash")} onClick={() => setBlockCollapsedDefault("bash", !collapseDefaults.bash)} />
              </div>
            </div>
            <div id="setting-web-collapseTodo" className={settingRowClass("setting-web-collapseTodo")}>
              <div>
                <div className={styles.settingLabel}>{t("settings.collapseTodo")}</div>
                <div className={styles.settingDescription}>{t("settings.collapseTodoDesc")}</div>
              </div>
              <div className={styles.settingControl}>
                <button type="button" className={styles.switch} data-on={collapseDefaults.todo} aria-pressed={collapseDefaults.todo} aria-label={t("settings.collapseTodo")} onClick={() => setBlockCollapsedDefault("todo", !collapseDefaults.todo)} />
              </div>
            </div>
            <div id="setting-web-collapseEdit" className={settingRowClass("setting-web-collapseEdit")}>
              <div>
                <div className={styles.settingLabel}>{t("settings.collapseEdit")}</div>
                <div className={styles.settingDescription}>{t("settings.collapseEditDesc")}</div>
              </div>
              <div className={styles.settingControl}>
                <button type="button" className={styles.switch} data-on={collapseDefaults.edit} aria-pressed={collapseDefaults.edit} aria-label={t("settings.collapseEdit")} onClick={() => setBlockCollapsedDefault("edit", !collapseDefaults.edit)} />
              </div>
            </div>
            <div id="setting-web-collapseAsk" className={settingRowClass("setting-web-collapseAsk")}>
              <div>
                <div className={styles.settingLabel}>{t("settings.collapseAsk")}</div>
                <div className={styles.settingDescription}>{t("settings.collapseAskDesc")}</div>
              </div>
              <div className={styles.settingControl}>
                <button type="button" className={styles.switch} data-on={collapseDefaults.ask} aria-pressed={collapseDefaults.ask} aria-label={t("settings.collapseAsk")} onClick={() => setBlockCollapsedDefault("ask", !collapseDefaults.ask)} />
              </div>
            </div>
          </div>
          <div className={styles.themeGrid}>{(["dark", "light"] as const).map((mode) => {
            const field = settings.fields.find((item) => item.path === `theme.${mode}`)!;
            const palette = settings.theme.palettes[mode];
            const anchorId = `setting-theme-${mode}`;
            return <div id={anchorId} className={`${styles.themeCard} ${flashing === anchorId ? styles.targetFlash : ""}`.trim()} key={mode}><ThemePreview palette={palette} /><div className={styles.themeCardBody}><div className={styles.themeCardHeader}><span className={styles.themeSlot}>{t("settings.themeMapping", { mode })}</span>{theme === mode && <span className={styles.themeActive}>Active on web</span>}</div><SearchableSelect value={String(field.value)} disabled={saving.has(field.path)} ariaLabel={`${mode} theme`} options={(field.options ?? []).map((option) => ({ value: option.value, label: option.label, description: option.description }))} onChange={(value) => void saveSetting(field, value)} />{theme !== mode && <button type="button" className={styles.closeButton} style={{ marginTop: 8 }} onClick={() => toggleTheme()}>Preview {mode}</button>}</div></div>;
          })}</div>
          {renderFields(settings.fields.filter((field) => field.tab === "appearance" && field.group === "Theme" && !field.path.startsWith("theme.")), ["Theme"])}
        </div>
      </div>
    );
  };

  const renderGenericSettings = () => {
    if (loading) return <div className={styles.empty}>Loading omp settings…</div>;
    if (loadError || !settings) return <div className={styles.empty}>{loadError ?? "Settings unavailable"}</div>;
    return (
      <div className={styles.scrollContent}>
        <header className={styles.contentHeader}>
          <h2 className={styles.contentTitle}>{pageTitle}</h2>
          <p className={styles.contentDescription}>
            {query.trim()
              ? t("settings.results")
              : "Canonical omp /settings values. Changes are saved immediately to the shared agent configuration."}
          </p>
          {needsReload && sessionId && (
            <div className={styles.reloadNotice}>
              <span>Saved. Reload the active session to apply runtime settings.</span>
              <button type="button" onClick={() => void reloadActiveSession()} disabled={reloading}>
                {reloading ? "Reloading…" : "Reload session"}
              </button>
            </div>
          )}
        </header>
        <div className={styles.settingsBody}>
          {query.trim()
            ? (searchResults.length
              ? <div className={styles.searchResults}>{searchResults.map((entry) => (
                <button key={entry.key} type="button" className={styles.resultRow} disabled={entry.requiresCwd && !cwd} onClick={() => jumpToSetting(entry)}>
                  <div className={styles.resultText}>
                    <div className={styles.settingLabel}>{entry.label}</div>
                    {entry.description ? <div className={styles.settingDescription}>{entry.description}</div> : null}
                  </div>
                  <div className={styles.resultMeta}>
                    <span className={styles.resultSection}>{tabLabel(entry.section)}</span>
                    <span className={styles.resultJump}>{t("settings.jump")} →</span>
                  </div>
                </button>
              ))}</div>
              : <div className={styles.empty}>{t("settings.noResults")}</div>)
            : (filteredFields.length
              ? renderFields(filteredFields, selectedTab?.groups ?? [])
              : <div className={styles.empty}>No settings in this section.</div>)}
        </div>
      </div>
    );
  };

  return (
    <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className={styles.window} role="dialog" aria-modal="true" aria-label="Settings">
        <aside className={styles.sidebar}>
          <div className={styles.brand}><div className={styles.eyebrow}>omp /settings</div><h1 className={styles.title}>Settings</h1><code className={styles.context} title={cwd ?? "Global configuration"}>{cwd ?? "Global configuration"}</code></div>
          <div className={styles.searchWrap}><svg className={styles.searchIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input className={styles.search} value={query} placeholder={t("settings.searchPlaceholder")} aria-label={t("settings.searchPlaceholder")} onChange={(event) => setQuery(event.target.value)} /></div>
          <nav className={styles.nav}>
            <div className={styles.navLabel}>Configuration</div>
            {CORE_SECTIONS.map((item) => <button key={item.id} type="button" className={styles.navButton} data-active={!query && section === item.id} disabled={item.requiresCwd && !cwd} title={item.requiresCwd && !cwd ? `${item.label} requires a project` : item.label} onClick={() => { setQuery(""); setSection(item.id); }}><SettingsIcon kind={item.icon}/><span>{t(item.labelKey)}</span></button>)}
            <div className={styles.navLabel}>OMP settings</div>
            {settings?.tabs.map((tab) => <button key={tab.id} type="button" className={styles.navButton} data-active={!query && activeTab === tab.id} onClick={() => { setQuery(""); setSection(`settings:${tab.id}`); }}><SettingsIcon kind={tab.id}/><span>{tab.label}</span></button>)}
          </nav>
          <div className={styles.closeRail}><button type="button" className={styles.closeButton} onClick={close}><span>Close settings</span><span aria-hidden="true">×</span></button></div>
        </aside>
        <main className={styles.content}>
          {query.trim() ? renderGenericSettings() : section === "models" ? <ModelsConfig cwd={cwd} embedded onClose={close} onModelsChanged={onModelsChanged} /> : section === "themes" ? renderThemeSection() : section === "skills" && cwd ? <SkillsConfig cwd={cwd} embedded onClose={close} /> : section === "plugins" && cwd ? <PluginsConfig cwd={cwd} sessionId={sessionId} runtimeId={runtimeId} onRuntimeIdentity={onRuntimeIdentity} embedded onClose={close} onReloaded={onReloaded} /> : section === "mcp" ? <McpSettings cwd={cwd} sessionId={sessionId} runtimeId={runtimeId} onRuntimeIdentity={onRuntimeIdentity} onReloaded={onReloaded} /> : section === "access" ? <AccessConfig /> : section === "permissions" ? <PermissionsConfig /> : section === "sync" ? <SyncConfig /> : section === "pair" ? <PairConfig /> : section === "bots" ? <BotConfig cwd={cwd ?? undefined} /> : section === "feedback" ? <FeedbackCenter cwd={cwd ?? undefined} /> : section === "usage" ? <UsageConfig /> : renderGenericSettings()}
        </main>
      </div>
    </div>
  );
}

function McpSettings({ cwd, sessionId, runtimeId, onRuntimeIdentity, onReloaded }: { cwd?: string | null; sessionId?: string | null; runtimeId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"]; onReloaded?: (runtimeId: string | null) => void }) {
  const [data, setData] = useState<McpConfigResponse | null>(null);
  const [scope, setScope] = useState<"user" | "project">("user");
  const [selected, setSelected] = useState(0);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<McpTransport>("stdio");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState<string[]>([]);
  const [envRows, setEnvRows] = useState<Array<[string, string]>>([]);
  const [workingDir, setWorkingDir] = useState("");
  const [url, setUrl] = useState("");
  const [headersRows, setHeadersRows] = useState<Array<[string, string]>>([]);
  const [timeout, setTimeout] = useState("");
  const [advancedJson, setAdvancedJson] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
      const response = await fetch(`/api/mcp${suffix}`, { cache: "no-store" });
      const result = await response.json() as McpConfigResponse & { error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      setData(result);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [cwd]);

  useEffect(() => { void load(); }, [load]);
  const currentScope: McpScopeConfig | null = data ? (scope === "user" ? data.user : data.project) : null;
  const server = currentScope?.servers[selected] ?? null;
  // Form fields promoted out of the JSON editor. `auth`/`oauth` and any keys
  // without a dedicated control stay editable as JSON in the advanced section.
  useEffect(() => {
    if (!server) return;
    const config = server.config;
    setName(server.name);
    setTransport(config.type ?? (config.command ? "stdio" : config.url ? "http" : "stdio"));
    setCommand(config.command ?? "");
    setArgs(config.args ?? []);
    setEnvRows(Object.entries(config.env ?? {}));
    setWorkingDir(config.cwd ?? "");
    setUrl(config.url ?? "");
    setHeadersRows(Object.entries(config.headers ?? {}));
    setTimeout(config.timeout !== undefined ? String(config.timeout) : "");
    const advanced = Object.fromEntries(Object.entries(config).filter(([key]) => !MCP_FORM_KEYS.has(key)));
    setAdvancedJson(Object.keys(advanced).length ? JSON.stringify(advanced, null, 2) : "");
    setAdvancedOpen(false);
  }, [server]);

  const buildConfigFromForm = (): { config: McpServerConfig; error?: string } => {
    const config: McpServerConfig = { type: transport };
    if (transport === "stdio") {
      if (!command.trim()) return { config, error: "stdio transport requires a command" };
      config.command = command.trim();
      const cleanedArgs = args.map((arg) => arg.trim()).filter(Boolean);
      if (cleanedArgs.length) config.args = cleanedArgs;
      const cleanedEnv = Object.fromEntries(envRows.filter(([key]) => key.trim()).map(([key, value]) => [key.trim(), value]));
      if (Object.keys(cleanedEnv).length) config.env = cleanedEnv;
      if (workingDir.trim()) config.cwd = workingDir.trim();
    } else {
      if (!url.trim()) return { config, error: `${transport} transport requires a URL` };
      config.url = url.trim();
      const cleanedHeaders = Object.fromEntries(headersRows.filter(([key]) => key.trim()).map(([key, value]) => [key.trim(), value]));
      if (Object.keys(cleanedHeaders).length) config.headers = cleanedHeaders;
    }
    if (timeout.trim()) {
      const parsed = Number(timeout);
      if (!Number.isFinite(parsed) || parsed < 0) return { config, error: "timeout must be a non-negative number" };
      config.timeout = parsed;
    }
    if (advancedJson.trim()) {
      let advanced: Record<string, unknown>;
      try {
        advanced = JSON.parse(advancedJson) as Record<string, unknown>;
      } catch {
        return { config, error: "Advanced JSON is not valid" };
      }
      if (!advanced || typeof advanced !== "object" || Array.isArray(advanced)) {
        return { config, error: "Advanced JSON must be an object" };
      }
      // The advanced section is for keys without a form control; form keys
      // typed back in are ignored so the visible fields stay authoritative.
      for (const [key, value] of Object.entries(advanced)) {
        if (!MCP_FORM_KEYS.has(key)) config[key as keyof McpServerConfig] = value as never;
      }
    }
    return { config };
  };

  const updateServers = (servers: McpScopeConfig["servers"]) => {
    setData((current) => {
      if (!current) return current;
      const updated = { ...(scope === "user" ? current.user : current.project!), servers };
      return scope === "user" ? { ...current, user: updated } : { ...current, project: updated };
    });
  };
  const commitDraft = (): Array<Pick<McpServerEntry, "name" | "config">> => {
    const servers = currentScope?.servers ?? [];
    const updated = server?.editable === false
      ? servers
      : servers.map((item, index) => index === selected
        ? { ...item, name, config: buildConfigFromForm().config }
        : item);
    return updated.filter((item) => item.editable !== false).map(({ name: serverName, config }) => ({ name: serverName, config }));
  };
  const reloadSessionMcp = async (): Promise<void> => {
    if (!sessionId) return;
    const binding = { current: runtimeId ?? null, onIdentity: onRuntimeIdentity };
    try {
      const result = await sendAgentCommand<{ success?: boolean; connected?: string[]; errors?: Record<string, string> }>(
        sessionId,
        { type: "reload_mcp" },
        binding,
      );
      const errors = result?.errors ?? {};
      const failed = Object.entries(errors);
      if (failed.length) {
        setError(`Reloaded, but some servers failed: ${failed.map(([name, message]) => `${name} (${message})`).join(", ")}`);
      }
      onReloaded?.(binding.current);
    } catch (caught) {
      // A session too old to know the command still got the config write;
      // surface the failure instead of pretending the reload happened.
      setError(`MCP config saved, but the session reload failed: ${caught instanceof Error ? caught.message : String(caught)}`);
    }
  };

  const save = async () => {
    if (!currentScope) return;
    const built = buildConfigFromForm();
    if (built.error) {
      setError(built.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const servers = commitDraft();
      const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
      const response = await fetch(`/api/mcp${suffix}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, servers }) });
      const result = await response.json() as { error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      await load();
      await reloadSessionMcp();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };
  const toggleServer = async (entry: McpServerEntry) => {
    const key = `${scope}:${entry.name}`;
    setToggling(key);
    setError(null);
    try {
      const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
      const response = await fetch(`/api/mcp${suffix}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, name: entry.name, enabled: !entry.enabled }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      await load();
      await reloadSessionMcp();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setToggling(null);
    }
  };
  const addServer = () => {
    if (!currentScope) return;
    let candidate = "new-server";
    let suffix = 2;
    while (currentScope.servers.some((item) => item.name === candidate)) candidate = `new-server-${suffix++}`;
    const next = [...currentScope.servers, { name: candidate, config: { type: "stdio" as const, command: "" }, enabled: true, editable: true }];
    updateServers(next);
    setSelected(next.length - 1);
  };
  const removeServer = () => {
    if (!currentScope || !server || server.editable === false) return;
    updateServers(currentScope.servers.filter((_, index) => index !== selected));
    setSelected(Math.max(0, selected - 1));
  };

  return (
    <div className={styles.scrollContent}>
      <header className={styles.contentHeader}>
        <h2 className={styles.contentTitle}>MCP servers</h2>
        <p className={styles.contentDescription}>All MCP servers discovered by OMP are listed by scope and can be enabled or disabled here. Native OMP entries are editable; configurations owned by Claude, Codex, Gemini, plugins, or other providers remain read-only at their source.</p>
      </header>
      <div className={styles.settingsBody}>
        {!data ? <div className={styles.empty}>{error ?? "Loading MCP configuration…"}</div> : (
          <div className={styles.mcpLayout}>
            <aside className={styles.mcpList}>
              <div className={styles.scopeTabs}>
                <button type="button" className={styles.scopeButton} data-active={scope === "user"} onClick={() => { setScope("user"); setSelected(0); }}>User · {data.user.servers.length}</button>
                <button type="button" className={styles.scopeButton} data-active={scope === "project"} disabled={!data.project} onClick={() => { setScope("project"); setSelected(0); }}>Project · {data.project?.servers.length ?? 0}</button>
              </div>
              {currentScope?.error ? <div className={styles.error} style={{ padding: 12 }}>{currentScope.error}</div> : (
                <div className={styles.serverRows}>
                  {currentScope?.servers.length ? currentScope.servers.map((item, index) => {
                    const toggleKey = `${scope}:${item.name}`;
                    return (
                      <div key={`${item.name}-${item.source?.path ?? index}`} className={styles.serverRow} data-active={selected === index}>
                        <button type="button" className={styles.serverSelect} title={item.source?.path} onClick={() => setSelected(index)}>
                          <span className={styles.statusDot} data-off={!item.enabled} />
                          <span className={styles.serverName}>{item.name}</span>
                          {item.editable === false && <span className={styles.sourceBadge}>{item.source?.provider ?? "external"}</span>}
                        </button>
                        <button
                          type="button"
                          className={styles.serverToggle}
                          data-on={item.enabled}
                          disabled={toggling === toggleKey}
                          aria-pressed={item.enabled}
                          aria-label={`${item.enabled ? "Disable" : "Enable"} ${item.name}`}
                          title={`${item.enabled ? "Disable" : "Enable"} ${item.name}`}
                          onClick={() => void toggleServer(item)}
                        >
                          {toggling === toggleKey ? "…" : item.enabled ? "ON" : "OFF"}
                        </button>
                      </div>
                    );
                  }) : <div className={styles.serverListEmpty}>No servers in this scope.</div>}
                </div>
              )}
              <button type="button" className={styles.addServer} disabled={Boolean(currentScope?.error)} onClick={addServer}>+ Add OMP server</button>
            </aside>
            <section className={styles.mcpEditor}>
              {server ? (
                <>
                  <div className={styles.editorHeader}>
                    <input className={styles.textInput} value={name} readOnly={server.editable === false} onChange={(event) => setName(event.target.value)} placeholder="server-name" />
                    {server.editable !== false && <button type="button" className={styles.dangerButton} onClick={removeServer}>Delete</button>}
                  </div>
                  {server.editable === false && <div className={styles.readOnlyNotice}>Configuration read-only · managed by {server.source?.provider ?? "an external provider"}. Status can be changed from the server list.</div>}
                  <div className={styles.mcpFields}>
                    <div className={styles.mcpField}>
                      <span className={styles.mcpFieldLabel}>Transport</span>
                      <select className={styles.select} disabled={server.editable === false} value={transport} onChange={(event) => setTransport(event.target.value as McpTransport)}>
                        <option value="stdio">stdio (local command)</option>
                        <option value="http">http (streamable)</option>
                        <option value="sse">sse</option>
                      </select>
                    </div>
                    {transport === "stdio" ? (
                      <>
                        <div className={styles.mcpField}>
                          <span className={styles.mcpFieldLabel}>Command</span>
                          <input className={styles.textInput} value={command} readOnly={server.editable === false} onChange={(event) => setCommand(event.target.value)} placeholder="npx -y @modelcontextprotocol/server-…" />
                        </div>
                        <div className={styles.mcpField}>
                          <span className={styles.mcpFieldLabel}>Args</span>
                          <div className={styles.mcpListRows}>
                            {args.map((arg, index) => (
                              <div key={`arg-${index}`} className={styles.mcpListRow}>
                                <input className={styles.textInput} value={arg} readOnly={server.editable === false} onChange={(event) => setArgs((rows) => rows.map((row, rowIndex) => (rowIndex === index ? event.target.value : row)))} placeholder="--argument" />
                                {server.editable !== false && <button type="button" className={styles.rowRemove} aria-label="Remove argument" onClick={() => setArgs((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>×</button>}
                              </div>
                            ))}
                            {server.editable !== false && <button type="button" className={styles.addRow} onClick={() => setArgs((rows) => [...rows, ""])}>+ Add argument</button>}
                          </div>
                        </div>
                        <div className={styles.mcpField}>
                          <span className={styles.mcpFieldLabel}>Environment</span>
                          <div className={styles.mcpListRows}>
                            {envRows.map(([key, value], index) => (
                              <div key={`env-${index}`} className={styles.mcpListRow}>
                                <input className={styles.textInput} value={key} readOnly={server.editable === false} placeholder="KEY" onChange={(event) => setEnvRows((rows) => rows.map((row, rowIndex) => (rowIndex === index ? [event.target.value, row[1]] : row)))} />
                                <input className={styles.textInput} value={value} readOnly={server.editable === false} placeholder="value" onChange={(event) => setEnvRows((rows) => rows.map((row, rowIndex) => (rowIndex === index ? [row[0], event.target.value] : row)))} />
                                {server.editable !== false && <button type="button" className={styles.rowRemove} aria-label="Remove environment variable" onClick={() => setEnvRows((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>×</button>}
                              </div>
                            ))}
                            {server.editable !== false && <button type="button" className={styles.addRow} onClick={() => setEnvRows((rows) => [...rows, ["", ""]])}>+ Add environment variable</button>}
                          </div>
                        </div>
                        <div className={styles.mcpField}>
                          <span className={styles.mcpFieldLabel}>Working directory</span>
                          <input className={styles.textInput} value={workingDir} readOnly={server.editable === false} onChange={(event) => setWorkingDir(event.target.value)} placeholder="optional: directory the command runs in" />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className={styles.mcpField}>
                          <span className={styles.mcpFieldLabel}>URL</span>
                          <input className={styles.textInput} value={url} readOnly={server.editable === false} onChange={(event) => setUrl(event.target.value)} placeholder="https://mcp.example.com/mcp" />
                        </div>
                        <div className={styles.mcpField}>
                          <span className={styles.mcpFieldLabel}>Headers</span>
                          <div className={styles.mcpListRows}>
                            {headersRows.map(([key, value], index) => (
                              <div key={`header-${index}`} className={styles.mcpListRow}>
                                <input className={styles.textInput} value={key} readOnly={server.editable === false} placeholder="Header-Name" onChange={(event) => setHeadersRows((rows) => rows.map((row, rowIndex) => (rowIndex === index ? [event.target.value, row[1]] : row)))} />
                                <input className={styles.textInput} value={value} readOnly={server.editable === false} placeholder="value" onChange={(event) => setHeadersRows((rows) => rows.map((row, rowIndex) => (rowIndex === index ? [row[0], event.target.value] : row)))} />
                                {server.editable !== false && <button type="button" className={styles.rowRemove} aria-label="Remove header" onClick={() => setHeadersRows((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>×</button>}
                              </div>
                            ))}
                            {server.editable !== false && <button type="button" className={styles.addRow} onClick={() => setHeadersRows((rows) => [...rows, ["", ""]])}>+ Add header</button>}
                          </div>
                        </div>
                      </>
                    )}
                    <div className={styles.mcpField}>
                      <span className={styles.mcpFieldLabel}>Timeout (ms)</span>
                      <input className={styles.numberInput} value={timeout} readOnly={server.editable === false} onChange={(event) => setTimeout(event.target.value)} placeholder="optional, e.g. 30000" inputMode="numeric" />
                    </div>
                    {advancedJson.trim() || server.editable !== false ? (
                      <div className={styles.mcpAdvanced}>
                        <button type="button" className={styles.advancedToggle} onClick={() => setAdvancedOpen((open) => !open)} aria-expanded={advancedOpen}>
                          {advancedOpen ? "▾" : "▸"} Advanced: auth, oauth & raw config
                        </button>
                        {advancedOpen && (
                          <textarea className={styles.jsonEditor} value={advancedJson} readOnly={server.editable === false} spellCheck={false} placeholder='{ "auth": { "type": "apikey", … } }' onChange={(event) => setAdvancedJson(event.target.value)} />
                        )}
                      </div>
                    ) : null}
                  </div>
                  <div className={styles.editorActions}>
                    <div>
                      {error && <div className={styles.error}>{error}</div>}
                      <div className={styles.saveState}>{server.source?.path ?? currentScope?.path}</div>
                    </div>
                    {server.editable !== false && <button type="button" className={styles.primaryButton} disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save MCP"}</button>}
                  </div>
                </>
              ) : <div className={styles.empty}>Add or select an MCP server.</div>}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
