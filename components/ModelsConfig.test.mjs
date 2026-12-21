import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  clearEffortMap,
  effectiveEffortMap,
  migrateThinkingLevelMap,
  serializeHeaderRows,
  setCompatBool,
  setEffortMapEntry,
  updateHeaderRow,
} = await jiti.import("./models-config-helpers.ts");

const source = await readFile(new URL("./ModelsConfig.tsx", import.meta.url), "utf8");

test("custom model config exposes provider-level request headers", () => {
  const providerDetail = source.slice(
    source.indexOf("function ProviderDetail"),
    source.indexOf("// ── Thinking effort map editor"),
  );
  assert.match(providerDetail, /<HeaderListEditor/);
  assert.match(providerDetail, /headers=\{provider\.headers\}/);
  assert.match(providerDetail, /set\("headers", headers\)/);
});

test("custom model config exposes model headers and compat toggles", () => {
  // Model-level headers editor, wired to the model entry.
  assert.match(source, /headers=\{model\.headers\}/);
  assert.match(source, /set\("headers", headers\)/);

  // Model-level compat toggles read the effective (provider+model) value so
  // hand-edited models.json settings are reflected, while writes stay on the
  // model entry as an explicit per-model override.
  assert.match(source, /effectiveCompat\(provider, model\)\["supportsDeveloperRole"\] !== false/);
  assert.match(source, /setCompatBool\(model, "supportsDeveloperRole", v\)/);
  // reasoning_effort kill switch next to the map editor.
  assert.match(source, /effectiveCompat\(provider, model\)\["supportsReasoningEffort"\] !== false/);
  assert.match(source, /setCompatBool\(model, "supportsReasoningEffort", v\)/);
  // The effort map editor is bound to thinking.effortMap, not the dead key.
  assert.match(source, /ThinkingEffortMapEditor/);
  // The dead `thinkingLevelMap` key survives only in the migration comment;
  // no type declaration, editor binding or state write may reference it.
  assert.doesNotMatch(source, /thinkingLevelMap\?|set\("thinkingLevelMap"|value=\{model\.thinkingLevelMap\}/);
});

test("disabling the developer role writes an explicit false override", () => {
  assert.deepEqual(
    setCompatBool({ compat: { supportsStore: true } }, "supportsDeveloperRole", false),
    { compat: { supportsStore: true, supportsDeveloperRole: false } },
  );
});

test("setEffortMapEntry creates a schema-valid thinking block on first write", () => {
  const written = setEffortMapEntry({ id: "m" }, "minimal", "none");
  assert.deepEqual(written.thinking, { mode: "effort", efforts: ["minimal", "low", "medium", "high", "xhigh", "max"], effortMap: { minimal: "none" } });
});

test("setEffortMapEntry preserves existing thinking fields", () => {
  const model = { id: "m", thinking: { mode: "budget", efforts: ["low", "high"], defaultLevel: "low" } };
  const written = setEffortMapEntry(model, "high", "3");
  assert.deepEqual(written.thinking, { mode: "budget", efforts: ["low", "high"], defaultLevel: "low", effortMap: { high: "3" } });
});

test("setEffortMapEntry drops the map once empty but keeps the block", () => {
  const model = setEffortMapEntry({ id: "m" }, "low", "small");
  const cleared = setEffortMapEntry(model, "low", undefined);
  assert.deepEqual(cleared.thinking, { mode: "effort", efforts: ["minimal", "low", "medium", "high", "xhigh", "max"] });
  assert.equal(effectiveEffortMap(cleared), undefined);
});

test("effectiveEffortMap reads overrides and ignores empty maps", () => {
  assert.equal(effectiveEffortMap({}), undefined);
  assert.equal(effectiveEffortMap({ thinking: { mode: "effort" } }), undefined);
  assert.deepEqual(
    effectiveEffortMap({ thinking: { mode: "effort", effortMap: { max: "ultra" } } }),
    { max: "ultra" },
  );
});

test("clearEffortMap removes overrides without touching the rest of the block", () => {
  const model = { id: "m", thinking: { mode: "effort", efforts: ["low"], effortMap: { low: "1" }, defaultLevel: "low" } };
  assert.deepEqual(clearEffortMap(model).thinking, { mode: "effort", efforts: ["low"], defaultLevel: "low" });
  assert.deepEqual(clearEffortMap({ id: "m" }), { id: "m" });
});

test("migrateThinkingLevelMap repairs the dead key into thinking.effortMap", () => {
  const migrated = migrateThinkingLevelMap({ id: "m", thinkingLevelMap: { low: "compact", high: "deep" } });
  assert.equal(migrated.thinkingLevelMap, undefined);
  assert.deepEqual(migrated.thinking.effortMap, { low: "compact", high: "deep" });
  assert.equal(migrated.thinking.mode, "effort");
});

test("migrateThinkingLevelMap drops tiers omp cannot express", () => {
  // `off` is not an effort; `null` meant "disabled" and has no wire equivalent.
  const migrated = migrateThinkingLevelMap({ id: "m", thinkingLevelMap: { off: null, medium: null, high: "hi" } });
  assert.deepEqual(migrated.thinking.effortMap, { high: "hi" });
});

test("migrateThinkingLevelMap merges into an existing thinking block", () => {
  const migrated = migrateThinkingLevelMap({
    id: "m",
    thinking: { mode: "budget", efforts: ["low"], effortMap: { low: "tiny" } },
    thinkingLevelMap: { max: "mega" },
  });
  assert.deepEqual(migrated.thinking, { mode: "budget", efforts: ["low"], effortMap: { low: "tiny", max: "mega" } });
});

test("migrateThinkingLevelMap leaves clean models and non-map values alone", () => {
  const clean = { id: "m", reasoning: true };
  assert.deepEqual(migrateThinkingLevelMap(clean), clean);
  assert.deepEqual(migrateThinkingLevelMap({ id: "m", thinkingLevelMap: "garbage" }), { id: "m", thinkingLevelMap: "garbage" });
});

test("editing a header preserves row order and stable identities", () => {
  const rows = [
    { id: 10, name: "X-First", value: "one" },
    { id: 11, name: "X-Second", value: "two" },
  ];
  const updated = updateHeaderRow(rows, 10, { name: "X-First-Edited" });

  assert.deepEqual(updated.map(({ id, name }) => ({ id, name })), [
    { id: 10, name: "X-First-Edited" },
    { id: 11, name: "X-Second" },
  ]);
  assert.deepEqual(serializeHeaderRows(updated), {
    "X-First-Edited": "one",
    "X-Second": "two",
  });
});

test("blank header drafts are omitted until they have a name", () => {
  const rows = [
    { id: 1, name: "X-Existing", value: "kept" },
    { id: 2, name: "", value: "draft value" },
  ];

  assert.deepEqual(serializeHeaderRows(rows), { "X-Existing": "kept" });
  assert.deepEqual(
    serializeHeaderRows(updateHeaderRow(rows, 2, { name: "X-Draft" })),
    { "X-Existing": "kept", "X-Draft": "draft value" },
  );
});
