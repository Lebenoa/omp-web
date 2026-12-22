import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { parseSnapshotDiff } = await jiti.import("./FileViewer.tsx");

test("parses omp edit-result snapshot lines into diff rows", () => {
  const patch = " 186|  prompt(text: string, options?: {\n+191|  /**\n-190|  old line\n+192|   * resume(o)\n";
  const rows = parseSnapshotDiff(patch);
  assert.deepEqual(rows, [
    { type: "unchanged", text: "  prompt(text: string, options?: {", oldLineNo: 186, newLineNo: 186 },
    { type: "added", text: "  /**", oldLineNo: null, newLineNo: 191 },
    { type: "removed", text: "  old line", oldLineNo: 190, newLineNo: null },
    { type: "added", text: "   * resume(o)", oldLineNo: null, newLineNo: 192 },
  ]);
});

test("skips non-row lines and empty input", () => {
  assert.deepEqual(parseSnapshotDiff(""), []);
  assert.deepEqual(parseSnapshotDiff("@@ -1 +1 @@\nnot a row\n"), []);
});

test("keeps content that itself starts with the row marker", () => {
  const rows = parseSnapshotDiff("+191|+foo\n 192|  bar");
  assert.equal(rows[0].type, "added");
  assert.equal(rows[0].text, "+foo");
});