/**
 * Shared syntax highlighting for code surfaces (chat fences, shell previews,
 * the file viewer) and the Blood language.
 *
 * Engine: Shiki (a TextMate-grammar tokenizer, not a regex tokenizer). One
 * lazy singleton; grammars load on first use. The Blood grammar ships with
 * the app (MIT — anomalyco/blood, editors/textmate/blood.tmLanguage.json).
 * Hints that resolve to no grammar produce plain text (null result).
 */

import type { Highlighter, ThemedToken } from "shiki";
import type { LanguageRegistration } from "@shikijs/types";
import bloodGrammar from "./highlight/grammars/blood.tmLanguage.json";

export interface HighlightedLines {
  /** Resolved Shiki language id after alias normalization. */
  langId: string;
  /** One ThemedToken[] per line; colors are already applied for `theme`. */
  tokens: ThemedToken[][];
}

export type ThemeName = "github-light" | "github-dark";

/** Alias table: fence hints (and file-extension-ish hints) → Shiki grammar ids. */
const LANG_ALIASES: Readonly<Record<string, string>> = {
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  css: "css",
  html: "html",
  xml: "xml",
  go: "go",
  java: "java",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  jsx: "jsx",
  markdown: "markdown",
  md: "markdown",
  python: "python",
  py: "python",
  rs: "rust",
  rust: "rust",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  yaml: "yaml",
  yml: "yaml",
  blood: "blood",
};

/** Grammar ids Shiki lazy-loads on demand; `blood` is bundled with the app. */
const SHIKI_LANGS = [
  "bash",
  "c",
  "cpp",
  "css",
  "go",
  "html",
  "java",
  "javascript",
  "json",
  "jsx",
  "markdown",
  "python",
  "rust",
  "typescript",
  "tsx",
  "yaml",
] as const;

/** The official Blood TextMate grammar (see grammars/LICENSE.md).
 *  The JSON import's inferred type is looser than RawGrammar; the file is a
 *  validated TextMate grammar, so widen once at the boundary. Register under
 *  the lowercase id shiki keys languages by. */
const BLOOD_LANG = {
  ...(bloodGrammar as unknown as LanguageRegistration),
  name: "blood",
};

let highlighterPromise: Promise<Highlighter> | undefined;

// Dynamic import on purpose: Shiki is the heaviest client dependency here.
// A static top-level import would put it in every session's initial bundle;
// this defers loading until the first code fence actually renders.
async function loadHighlighter(): Promise<Highlighter> {
  const { createHighlighter, createJavaScriptRegexEngine } = await import("shiki");
  return createHighlighter({
    langs: [BLOOD_LANG, ...SHIKI_LANGS],
    themes: ["github-light", "github-dark"],
    // Pure JS regex engine: no Oniguruma WASM to load, works in the browser
    // and under bun test alike.
    engine: createJavaScriptRegexEngine(),
  });
}

function getHighlighter(): Promise<Highlighter> {
  highlighterPromise ??= loadHighlighter();
  return highlighterPromise;
}

/**
 * Resolve a user-supplied fence hint to a registered grammar id.
 * @param lang - Fence hint (may be capitalized or aliased).
 * @returns The grammar id, or undefined when nothing supports the hint.
 */
export function grammarForHint(lang: string | undefined): string | undefined {
  if (!lang) return undefined;
  return LANG_ALIASES[lang.toLowerCase()];
}

/**
 * Tokenize `code` for `lang` into per-line themed tokens.
 * @returns Null when the hint resolves to no grammar (caller renders plain text).
 */
export async function highlightCode(
  code: string,
  lang: string | undefined,
  theme: ThemeName,
): Promise<HighlightedLines | null> {
  const langId = grammarForHint(lang);
  if (!langId) return null;
  const highlighter = await getHighlighter();
  // The instance's lang union is closed over bundled ids; custom and alias
  // ids are registered at boot and valid at runtime — widen just this call.
  const { tokens } = highlighter.codeToTokens(code, { lang: langId as never, theme });
  return { langId, tokens };
}