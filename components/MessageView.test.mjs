import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { MessageView, resolveThinkingSummary } = await jiti.import("./MessageView.tsx");
const { I18nProvider } = await jiti.import("../hooks/useI18n.tsx");

function renderMessage(message) {
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, { message }),
    ),
  );
}

test("renders a provider error when the assistant message has no content", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [],
    stopReason: "error",
    errorMessage: "OpenAI API error (403): <html>request forbidden</html>",
  });

  assert.match(html, /role="alert"/);
  assert.match(html, /Error: OpenAI API error \(403\)/);
  assert.match(html, /&lt;html&gt;request forbidden&lt;\/html&gt;/);
});

test("renders partial assistant content before the provider error", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [{ type: "text", text: "Partial response" }],
    stopReason: "error",
    errorMessage: "Connection closed",
  });

  assert.match(html, /Partial response/);
  assert.match(html, /Error: Connection closed/);
});

test("renders shell blocks as themed terminal content", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: {
          role: "assistant",
          provider: "openai",
          model: "gpt-test",
          content: [{
            type: "toolCall",
            toolCallId: "shell-1",
            toolName: "bash",
            input: { command: "git status --short" },
          }],
        },
        toolResults: new Map([
          ["shell-1", {
            role: "toolResult",
            toolCallId: "shell-1",
            content: [{ type: "text", text: "staged 0, unstaged 1\n M components/MessageView.tsx" }],
          }],
        ]),
      }),
    ),
  );

  assert.match(html, /class="shell-output-preview/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /git<\/span>/);
  assert.match(html, /--short/);
  assert.match(html, /Output/);
  assert.match(html, /components\/MessageView\.tsx/);
});

test("uses i/title in the standard header for grep, read, write, glob, and eval blocks", () => {
  const cases = [
    ["read", "i", "Verifico bridge startSessionReplay e campionamento", { i: "Verifico bridge startSessionReplay e campionamento", path: "lib/main.dart" }, "lib/main.dart"],
    ["grep", "i", "Individuo avvio e stop del session replay", { i: "Individuo avvio e stop del session replay", path: "lib/main.dart" }, "lib/main.dart"],
    ["write", "i", "Individuo simbolo Main dell'app Flutter", { i: "Individuo simbolo Main dell'app Flutter", path: "lib/main.dart" }, "lib/main.dart"],
    ["glob", "i", "Individuo componenti TypeScript", { i: "Individuo componenti TypeScript", path: "components/**/*.tsx" }, "components/**/*.tsx"],
    ["eval", "title", "Valuto il risultato del parser", { title: "Valuto il risultato del parser", code: "return 42" }, "return 42"],
  ];

  for (const [toolName, property, preview, input, fallback] of cases) {
    const html = renderMessage({
      role: "assistant",
      provider: "openai",
      model: "gpt-test",
      content: [{
        type: "toolCall",
        toolCallId: `${toolName}-preview`,
        toolName,
        input,
      }],
    });

    const renderedPreview = preview.replaceAll("'", "&#x27;");
    const previewPosition = html.indexOf(renderedPreview);
    const toolPosition = html.indexOf(`>${toolName}</span>`);
    assert.ok(previewPosition > toolPosition, `expected ${property} from ${toolName} in the standard header`);
    assert.doesNotMatch(html, /class="tool-intent-preview"/);
    assert.ok(!html.includes(fallback), `expected ${toolName} fallback to stay out of the header`);
  }
});

test("shows an operation icon beside every standard tool label", () => {
  const cases = [
    ["read", "read", "var(--accent)"],
    ["write", "write", "var(--warning)"],
    ["glob", "glob", "var(--accent-hover)"],
    ["grep", "grep", "var(--accent)"],
    ["edit", "edit", "var(--warning)"],
    ["eval", "eval", "var(--accent-hover)"],
    ["functions.task", "task", "var(--accent)"],
    ["unknown_tool", "generic", "var(--text-dim)"],
  ];

  for (const [toolName, iconKind, themeColor] of cases) {
    const html = renderMessage({
      role: "assistant",
      provider: "openai",
      model: "gpt-test",
      content: [{
        type: "toolCall",
        toolCallId: `${toolName}-icon`,
        toolName,
        input: {},
      }],
    });

    const iconPosition = html.indexOf(`data-tool-icon="${iconKind}"`);
    const iconEnd = html.indexOf(">", iconPosition);
    const toolPosition = html.indexOf(`>${toolName}</span>`);
    assert.ok(iconPosition >= 0, `expected ${iconKind} icon for ${toolName}`);
    assert.ok(html.slice(iconPosition, iconEnd).includes(`color:${themeColor}`), `expected ${toolName} icon to use ${themeColor}`);
    assert.ok(iconPosition < toolPosition, `expected ${iconKind} icon before ${toolName}`);
  }
});


test("renders every todo task in an integrated checklist", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: {
          role: "assistant",
          provider: "openai",
          model: "gpt-test",
          content: [{
            type: "toolCall",
            toolCallId: "todo-1",
            toolName: "todo",
            input: {
              list: [{
                phase: "Implementation",
                items: ["First task", "Second task", "Third task", "Fourth task"],
              }],
            },
          }],
        },
        toolResults: new Map([
          ["todo-1", {
            role: "toolResult",
            toolCallId: "todo-1",
            details: {
              phases: [{
                name: "Implementation",
                tasks: [
                  { content: "First task", status: "completed" },
                  { content: "Second task", status: "completed" },
                  { content: "Third task", status: "in_progress" },
                  { content: "Fourth task", status: "pending" },
                ],
              }],
            },
            content: [],
          }],
        ]),
      }),
    ),
  );

  assert.match(html, /class="todo-checklist-preview"/);
  assert.match(html, /Todo 4 tasks/);
  assert.match(html, /First task/);
  assert.match(html, /Second task/);
  assert.match(html, /Third task/);
  assert.match(html, /Fourth task/);
  assert.doesNotMatch(html, /… 1/);
});

test("renders thinking in a collapsible block, open by default", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: {
          role: "assistant",
          provider: "openai",
          model: "gpt-test",
          content: [{ type: "thinking", thinking: "**Direct thought**" }],
        },
      }),
    ),
  );

  assert.match(html, /class="markdown-thinking"/);
  assert.match(html, /class="markdown-thinking-toggle"/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /<strong>Direct thought<\/strong>/);
  // The collapsed streaming preview is client-only state: it must never leak
  // into the server-rendered markup.
  assert.doesNotMatch(html, /markdown-thinking-summary/);
});

test("resolveThinkingSummary picks the last non-empty thinking line", () => {
  assert.equal(resolveThinkingSummary(null), null);
  assert.equal(resolveThinkingSummary("   \n\n  "), null);
  assert.equal(
    resolveThinkingSummary("first line\nsecond line\n\n"),
    "second line",
  );
  assert.equal(
    resolveThinkingSummary("one line\r\n\n\n"),
    "one line",
  );
  assert.equal(resolveThinkingSummary("  trailing  \n"), "trailing");
});

function renderToolCall({ toolName, input, resultContent, isError }) {
  const content = [
    { type: "toolCall", toolCallId: "tool-1", toolName, input },
    { type: "text", text: "done" },
  ];
  const toolResults = new Map();
  if (resultContent !== undefined) {
    toolResults.set("tool-1", {
      role: "toolResult",
      toolCallId: "tool-1",
      isError: isError ?? false,
      content: Array.isArray(resultContent) ? resultContent : [{ type: "text", text: resultContent }],
    });
  }
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: { role: "assistant", provider: "openai", model: "gpt-test", content },
        toolResults,
      }),
    ),
  );
}

test("renders an answered ask tool as questions with their answers", () => {
  const html = renderToolCall({
    toolName: "ask",
    input: { html: "<form><fieldset><legend>Pick a store</legend><p>Which store should the data live in?</p></fieldset></form>" },
    resultContent: JSON.stringify({
      answers: [{ name: "store", question: "Pick a store", answer: "sqlite" }],
      notes: [],
    }),
  });

  assert.match(html, />ask<\/span>/);
  assert.match(html, /Pick a store/);
  assert.match(html, /sqlite/);
  assert.doesNotMatch(html, /Auto-selected/);
});

test("flags an ask tool result that auto-selected after timeout", () => {
  const html = renderToolCall({
    toolName: "ask",
    input: { html: "<form><label>Language <input name=\"lang\"></label></form>" },
    resultContent: JSON.stringify({
      answers: [{ name: "lang", question: "Language", answer: "en" }],
      timedOut: true,
    }),
  });

  assert.match(html, /Auto-selected after timeout/);
});

test("shows unchosen option notes in an ask result", () => {
  const html = renderToolCall({
    toolName: "ask",
    input: { html: "<form><p>Pick a stack</p></form>" },
    resultContent: JSON.stringify({
      answers: [{ name: "stack", question: "Pick a stack", answer: "bun" }],
      notes: [{ question: "Pick a stack", option: "node", text: "needs cold start", unchosen: true }],
    }),
  });

  assert.match(html, /✎/);
  assert.match(html, /needs cold start/);
  assert.match(html, /unchosen/);
});

test("renders screenshots from a computer-use tool result as images", () => {
  const html = renderToolCall({
    toolName: "computer_screenshot",
    input: { bounds: "fullscreen" },
    resultContent: [
      { type: "text", text: "viewport captured" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgoAAAANSUhEUg==" } },
    ],
  });

  assert.match(html, />computer_screenshot<\/span>/);
  assert.match(html, /viewport captured/);
  assert.match(html, /<img/);
  assert.match(html, /data:image\/png;base64,iVBORw0KGgo/);
});

test("shows a proposed plan with its status when approved", () => {
  const html = renderToolCall({
    toolName: "propose",
    input: { title: "Refactor the sidebar" },
    resultContent: JSON.stringify({ approved: true }),
  });

  assert.match(html, />propose<\/span>/);
  assert.match(html, /Refactor the sidebar/);
  assert.match(html, /Approved/);
  assert.doesNotMatch(html, /Rejected/);
});

test("shows a rejected plan with its status", () => {
  const html = renderToolCall({
    toolName: "propose",
    input: { title: "Rewrite in Rust" },
    resultContent: JSON.stringify({ approved: false }),
  });

  assert.match(html, /Rewrite in Rust/);
  assert.match(html, /Rejected/);
  assert.doesNotMatch(html, /Approved/);
});

test("marks a pending ask tool as waiting instead of rendering answers", () => {
  const html = renderToolCall({
    toolName: "ask",
    input: { html: "<form><legend>Deploy now?</legend></form>" },
  });

  assert.match(html, /Deploy now\?/);
  assert.match(html, /Agent needs your input/);
});
