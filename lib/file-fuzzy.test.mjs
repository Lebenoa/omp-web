import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  return import("./file-fuzzy.ts");
}

test("builds closed file mentions and quotes paths containing spaces", async () => {
  const { buildAtMentionText, buildFileAtMentionsText } = await loadSubject();

  assert.equal(buildAtMentionText("notes/todo.md", false), "@notes/todo.md ");
  assert.equal(buildAtMentionText("project files/design brief.md", false), "@\"project files/design brief.md\" ");
  assert.equal(
    buildFileAtMentionsText(["notes/todo.md", "project files/design brief.md"]),
    "@notes/todo.md @\"project files/design brief.md\" ",
  );
});

test("builds line-scoped file mentions", async () => {
  const { buildFileLineMentionText } = await loadSubject();

  assert.equal(buildFileLineMentionText("src/app.ts", 12, 12), "@src/app.ts:12 ");
  assert.equal(buildFileLineMentionText("src/app.ts", 18, 12), "@src/app.ts:12-18 ");
  assert.equal(
    buildFileLineMentionText("project files/app.ts", 3, 9),
    "@\"project files/app.ts\":3-9 ",
  );
  assert.equal(buildFileLineMentionText("src/app.ts", 0, 0), "@src/app.ts:1 ");
});

test("detects $ role tokens with the same boundary rules as @", async () => {
  const { extractSigilQuery } = await loadSubject();
  assert.deepEqual(extractSigilQuery("use the $slow"), { start: 8, query: "slow", quoted: false, sigil: "$" });
  assert.deepEqual(extractSigilQuery("$slow"), { start: 0, query: "slow", quoted: false, sigil: "$" });
  // Not after a word character (e.g. prices "$5" inside prose after "x").
  assert.equal(extractSigilQuery("cost x$5"), null);
  assert.equal(extractSigilQuery("no sigil here"), null);
});

test("detects # skill tokens and prefers the quoted form when present", async () => {
  const { extractSigilQuery } = await loadSubject();
  assert.deepEqual(extractSigilQuery('use #"my skill'), { start: 4, query: "my skill", quoted: true, sigil: "#" });
  assert.deepEqual(extractSigilQuery("today #memory"), { start: 6, query: "memory", quoted: false, sigil: "#" });
});

test("extractAtQuery keeps its @-only behaviour with the sigil set", async () => {
  const { extractAtQuery, extractSigilQuery } = await loadSubject();
  assert.deepEqual(extractAtQuery("see @src/app.ts"), { start: 4, query: "src/app.ts", quoted: false, sigil: "@" });
  assert.equal(extractAtQuery("foo@bar"), null);
  assert.deepEqual(extractSigilQuery("see @src/app.ts"), extractAtQuery("see @src/app.ts"));
});

test("builds $ and # completion text with a trailing space", async () => {
  const { buildSigilInsertText } = await loadSubject();
  assert.deepEqual(buildSigilInsertText("$", "slow"), { text: "$slow ", cursorOffset: 6 });
  const skill = buildSigilInsertText("#", "deep memory");
  assert.equal(skill.text, '#"deep memory" ');
  assert.equal(skill.cursorOffset, skill.text.length);
});
