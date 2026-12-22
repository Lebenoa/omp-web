import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { TurnWrittenFiles } = await jiti.import("./TurnWrittenFiles.tsx");
const { I18nProvider } = await jiti.import("../hooks/useI18n.tsx");

function render(files) {
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(TurnWrittenFiles, { files }),
    ),
  );
}

test("renders change-count chips when the diff counts are known", () => {
  const html = render([
    { filePath: "/abs/src/a.ts", addedLines: 2, removedLines: 1 },
    { filePath: "/abs/src/b.ts", addedLines: 5 },
    { filePath: "/abs/new/file.txt" },
  ]);
  assert.match(html, />\+2</);
  assert.match(html, />−1</);
  assert.match(html, />\+5</);
  assert.match(html, />file\.txt</);
  // No counts here — the chip must not render an empty +/− pair.
  assert.doesNotMatch(html, />\+0</);
});

test("renders nothing when no files were written", () => {
  const html = render([]);
  assert.equal(html, "");
});