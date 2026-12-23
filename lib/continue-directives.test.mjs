import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  try {
    const { createJiti } = await import("jiti");
    return createJiti(import.meta.url).import("./continue-directives.ts");
  } catch {
    return import("./continue-directives.ts");
  }
}

const { continueShortcutLabel, injectContinueDirectives, recordContinueDirective, SYNTHETIC_CONTINUE_FIELD } = await loadSubject();

function userMsg(ts, content = "hi") {
  return { role: "user", content, timestamp: ts };
}

// jiti caches modules per specifier; the store lives on globalThis so tests
// share it — keep directives to unique session ids per test.
let sessionCounter = 0;
const sid = () => `directive-test-${++sessionCounter}`;

test("injects the bubble before the first message after the resume", () => {
  const messages = [userMsg(100, "before"), userMsg(300, "after")];
  recordContinueDirective(sid(), 200, "Continue");
  const injected = injectContinueDirectives("directive-test-1", messages);
  assert.equal(injected.length, 3);
  assert.equal(injected[1].content, "Continue");
  assert.equal(injected[1][SYNTHETIC_CONTINUE_FIELD], 200);
});

test("appends when the resume has no later message yet", () => {
  const messages = [userMsg(100)];
  recordContinueDirective(sid(), 200, "Continue");
  const injected = injectContinueDirectives("directive-test-2", messages);
  assert.equal(injected.length, 2);
  assert.equal(injected[1].content, "Continue");
});

test("multiple directives keep chronological order", () => {
  const messages = [userMsg(100), userMsg(400)];
  recordContinueDirective("directive-test-3", 350, "Continue");
  recordContinueDirective("directive-test-3", 150, "Continue");
  const injected = injectContinueDirectives("directive-test-3", messages);
  assert.equal(injected.length, 4);
  assert.equal(injected[1][SYNTHETIC_CONTINUE_FIELD], 150);
  assert.equal(injected[2][SYNTHETIC_CONTINUE_FIELD], 350);
});

test("no directives leave the array untouched", () => {
  const messages = [userMsg(100)];
  const injected = injectContinueDirectives("directive-test-none", messages);
  assert.equal(injected, messages);
});

test("label falls back to English outside the browser", () => {
  assert.equal(continueShortcutLabel(), "Continue");
});