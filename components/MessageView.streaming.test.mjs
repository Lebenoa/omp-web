import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const React = await import("react");
const { act } = await import("react-dom/test-utils");
const { createRoot } = await import("react-dom/client");
const { Window } = await import("happy-dom");

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { MessageView } = await jiti.import("./MessageView.tsx");
const { I18nProvider } = await jiti.import("../hooks/useI18n.tsx");
const { setBlockCollapsedDefault } = await jiti.import("../hooks/useBlockCollapse.ts");

// Client-side render environment so component state, effects and
// localStorage-backed preferences actually run.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.navigator = window.navigator;
globalThis.localStorage = window.localStorage;
globalThis.CustomEvent = window.CustomEvent;
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
// Keep outbound effects (display settings sync) inert in the test.
globalThis.fetch = async () => {
  throw new Error("fetch should not be reached in this test");
};

const container = window.document.createElement("div");
window.document.body.appendChild(container);
const root = createRoot(container);

// React's act() needs the environment flag to be marked as supported.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function render(message, props = {}) {
  return act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(MessageView, { message, ...props }),
      ),
    );
  });
}

const thinkingMessage = (thinking, isStreaming = true) => ({
  role: "assistant",
  provider: "openai",
  model: "gpt-test",
  content: [{ type: "thinking", thinking }],
  isStreaming,
});

test("collapsed streaming thinking shows a live last-line preview", async () => {
  setBlockCollapsedDefault("thinking", true);

  await render(thinkingMessage("line one\nline two"), { isStreaming: true });

  const toggle = window.document.querySelector(".markdown-thinking-toggle");
  assert.ok(toggle, "thinking toggle rendered");
  assert.equal(toggle.getAttribute("aria-expanded"), "false", "collapsed by default");

  const summary = window.document.querySelector('[data-testid="markdown-thinking-summary"]');
  assert.ok(summary, "streaming preview present while collapsed");
  assert.equal(summary.textContent, "line two", "preview is the last non-empty line");

  // Tokens keep arriving: the preview rolls to the newest line.
  await render(thinkingMessage("line one\nline two\nline three"), { isStreaming: true });
  assert.equal(
    window.document.querySelector('[data-testid="markdown-thinking-summary"]').textContent,
    "line three",
  );

  // Streaming ends: the preview goes away, the block stays collapsed.
  await render(thinkingMessage("line one\nline two\nline three"), { isStreaming: false });
  assert.equal(
    window.document.querySelector('[data-testid="markdown-thinking-summary"]'),
    null,
    "preview only exists while streaming",
  );
  assert.equal(
    window.document.querySelector(".markdown-thinking-toggle").getAttribute("aria-expanded"),
    "false",
  );
});

test("expanded or non-streaming thinking never shows the preview", async () => {
  setBlockCollapsedDefault("thinking", false);

  await render(thinkingMessage("first line\nsecond line"), { isStreaming: true });
  assert.equal(
    window.document.querySelector(".markdown-thinking-toggle").getAttribute("aria-expanded"),
    "true",
  );
  assert.equal(
    window.document.querySelector('[data-testid="markdown-thinking-summary"]'),
    null,
    "no preview while expanded even when streaming",
  );

  await render(thinkingMessage("first line"), { isStreaming: false });
  assert.equal(
    window.document.querySelector('[data-testid="markdown-thinking-summary"]'),
    null,
  );
});