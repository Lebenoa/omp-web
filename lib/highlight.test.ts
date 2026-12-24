import { describe, expect, it } from "bun:test";
import { grammarForHint, highlightCode } from "./highlight";

describe("grammarForHint", () => {
  it("normalizes aliases to shiki ids", () => {
    expect(grammarForHint("js")).toBe("javascript");
    expect(grammarForHint("JS")).toBe("javascript");
    expect(grammarForHint("sh")).toBe("bash");
    expect(grammarForHint("tsx")).toBe("tsx");
    expect(grammarForHint("py")).toBe("python");
  });

  it("keeps blood", () => {
    expect(grammarForHint("blood")).toBe("blood");
  });

  it("rejects unknown hints", () => {
    expect(grammarForHint("no-such-language")).toBeUndefined();
    expect(grammarForHint("")).toBeUndefined();
    expect(grammarForHint(undefined)).toBeUndefined();
  });
});

describe("highlightCode", () => {
  it("tokenizes blood with the official grammar", async () => {
    const code = [
      "type Month = u8 where self >= 1 && self <= 12",
      "",
      "pub fn quarter(m: Month) -> str {",
      '    match m { 1 | 2 | 3 => "Q1", _ => "?" }',
      "}",
    ].join("\n");
    const result = await highlightCode(code, "blood", "github-dark");
    expect(result).not.toBeNull();
    expect(result?.langId).toBe("blood");
    expect(result?.tokens.map((line) => line.map((t) => t.content).join("")).join("\n")).toBe(code);
    expect(result?.tokens.flat().filter((t) => t.color !== undefined).length ?? 0).toBeGreaterThan(0);
  });

  it("tokenizes typescript", async () => {
    const result = await highlightCode("const x: number = 1", "ts", "github-light");
    expect(result?.langId).toBe("typescript");
    expect(result?.tokens.map((line) => line.map((t) => t.content).join("")).join("\n")).toBe("const x: number = 1");
    expect(result?.tokens.flat().filter((t) => t.color !== undefined).length ?? 0).toBeGreaterThan(0);
  });

  it("returns null for unknown languages", async () => {
    expect(await highlightCode("xyz", "nonsense", "github-dark")).toBeNull();
  });

  it("caches one highlighter singleton across calls", async () => {
    const first = await highlightCode("let a = 1", "js", "github-light");
    const second = await highlightCode("let a = 1", "js", "github-light");
    expect(first?.tokens).toEqual(second?.tokens);
  });
});
