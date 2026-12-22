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
const { CommandCenter, matches } = await jiti.import("./CommandCenter.tsx");
const { I18nProvider } = await jiti.import("../hooks/useI18n.tsx");

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.navigator = window.navigator;
globalThis.localStorage = window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.fetch = async (url) => {
  if (String(url) === "/api/sessions") {
    return {
      ok: true,
      json: async () => ({
        sessions: [
          { id: "sess-1", cwd: "/repo/a", firstMessage: "Add a parser" },
          { id: "sess-2", cwd: "/repo/b", firstMessage: "Fix the theme toggle" },
        ],
      }),
    };
  }
  throw new Error(`unexpected fetch ${String(url)}`);
};

const container = window.document.createElement("div");
window.document.body.appendChild(container);
const root = createRoot(container);

const props = {
  open: true,
  activeCwd: "/repo/a",
  canExport: true,
  onClose: () => {},
  onSelectSession: () => {},
  onNewChat: () => {},
  onOpenSettings: () => {},
  onExport: () => {},
};

async function render(overrides = {}) {
  const calls = { close: 0, select: null, newChat: null, settings: 0, export: 0 };
  const p = {
    ...props,
    ...overrides,
    onClose: () => { calls.close += 1; },
    onSelectSession: (s) => { calls.select = s; },
    onNewChat: () => { calls.newChat = 1; },
    onOpenSettings: () => { calls.settings += 1; },
    onExport: () => { calls.export += 1; },
  };
  await act(async () => {
    root.render(React.createElement(I18nProvider, null, React.createElement(CommandCenter, p)));
  });
  return calls;
}

function labels() {
  return [...window.document.querySelectorAll(".command-center-item-label")].map((e) => e.textContent);
}
function input() {
  return window.document.querySelector(".command-center-input");
}
async function press(key) {
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

test("query matcher uses case-insensitive subsequence", () => {
  assert.equal(matches("", "anything"), true);
  assert.equal(matches("togtheme", "Toggle theme"), true);
  assert.equal(matches("parser", "Add a parser"), true);
  assert.equal(matches("tdlst", "TodoList"), true);
  assert.equal(matches("xyz", "Toggle theme"), false);
  assert.equal(matches("", ""), true);
});

test("command center lists actions and sessions on open", async () => {
  await render();
  const all = labels();
  assert.ok(all.some((l) => l === "New chat"), "action listed");
  assert.ok(all.some((l) => l === "Toggle theme"), "action listed");
  assert.ok(all.some((l) => l === "Add a parser"), "session listed");
  assert.ok(all.some((l) => l === "Fix the theme toggle"), "session listed");
});

test("arrow keys move the highlight; enter activates the highlighted action", async () => {
  const calls = await render();
  // With an empty query the list is: 5 actions then 2 sessions.
  // Travel to the "Export current session" action (index 3) and run it.
  for (let i = 0; i < 3; i += 1) await press("ArrowDown");
  await press("Enter");
  assert.equal(calls.export, 1, "enter runs the highlighted action");
});

test("mouse click on a session row jumps to that session", async () => {
  const calls = await render();
  const rows = [...window.document.querySelectorAll(".command-center-item")];
  const row = rows.find((r) => r.querySelector(".command-center-item-label")?.textContent === "Fix the theme toggle");
  assert.ok(row, "session row rendered");
  await act(async () => {
    row.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
  });
  assert.equal(calls.select?.id, "sess-2", "clicked session passed to onSelectSession");
});

test("escape closes the palette", async () => {
  const calls = await render();
  await press("Escape");
  assert.equal(calls.close, 1, "onClose fired");
});

test("new chat action is disabled without a project cwd", async () => {
  const calls = await render({ activeCwd: null });
  const rows = [...window.document.querySelectorAll(".command-center-item")];
  const row = rows.find((r) => r.querySelector(".command-center-item-label")?.textContent === "New chat");
  assert.ok(row, "new-chat row rendered");
  await act(async () => {
    row.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
  });
  assert.equal(calls.newChat, null, "no new chat without cwd");
});