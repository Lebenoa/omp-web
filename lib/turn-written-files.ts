import type { AssistantContentBlock, ToolResultMessage } from "./types";
import { resolveLocalFilePath } from "./file-links";
import { isEditToolName, isWriteToolName } from "./tool-names";

export interface WrittenFile {
  /** Resolved absolute path of a file this turn wrote. */
  filePath: string;
  /** Lines added by this turn's edits to the file, when the diff says so. */
  addedLines?: number;
  /** Lines removed by this turn's edits to the file, when the diff says so. */
  removedLines?: number;
  /** omp's applied-change snapshot(s) for the file, accumulated across edits. */
  diff?: string;
}

/**
 * Count added/removed lines in a diff. Two formats are supported: a unified
 * diff (`---`/`+++` file headers, `-`/`+` change lines) and omp's edit-result
 * snapshot (`+<line>|<text>`, `-<line>|<text>`, ` <line>|<text>`). File header
 * lines are ignored; every other `-`/`+` line counts. Returns null when the
 * text is not a diff or carries no changes.
 */
export function countDiffLines(diff: string | null | undefined): { added: number; removed: number } | null {
  if (!diff) return null;
  let added = 0;
  let removed = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) added += 1;
    else if (line.startsWith("-")) removed += 1;
  }
  if (added === 0 && removed === 0) return null;
  return { added, removed };
}

function readEditDiff(result: ToolResultMessage): { added: number; removed: number; raw: string } | null {
  const details = result.details as { diff?: string } | null | undefined;
  const counts = countDiffLines(details?.diff);
  if (!counts) return counts;
  return { ...counts, raw: details!.diff! };
}

function isFileWritingToolName(toolName: string): boolean {
  return isWriteToolName(toolName) || isEditToolName(toolName);
}

function readToolPath(input: Record<string, unknown> | undefined): string | null {
  if (!input) return null;
  const value = input.file_path ?? input.path;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Collect the distinct files a single assistant turn actually wrote.
 *
 * Every entry is derived from a `write`/`edit` tool call whose result arrived
 * and did not error — never from the reply text. A path the assistant merely
 * mentions in prose is not evidence that any file was touched, so it is not a
 * source here; the tool call is the record of what happened.
 *
 * Paths are resolved against `cwd`, deduped, and kept in first-seen order.
 */
export function extractTurnWrittenFiles(
  content: AssistantContentBlock[],
  toolResults: Map<string, ToolResultMessage> | undefined,
  cwd?: string,
): WrittenFile[] {
  const seen = new Set<string>();
  const writtenFiles: WrittenFile[] = [];

  for (const block of content) {
    if (block.type !== "toolCall") continue;
    if (!isFileWritingToolName(block.toolName)) continue;

    // No result yet (still streaming) or the call failed — nothing was written.
    const result = toolResults?.get(block.toolCallId);
    if (!result || result.isError) continue;

    const rawPath = readToolPath(block.input);
    if (!rawPath) continue;

    // Tool arguments are filesystem paths, not hrefs: preserve characters such
    // as #, ?, and :digits that have special meaning in links and source refs.
    const filePath = resolveLocalFilePath(rawPath, cwd);
    if (!filePath) continue;

    // omp's edit results carry the applied changes in details.diff; count
    // its +/- lines for the change summary chip. Writes have no old content.
    const editDiff = isEditToolName(block.toolName) ? readEditDiff(result) : null;

    if (seen.has(filePath)) {
      // Later edits to the same file: accumulate counts and the snapshot so
      // the review shows everything this turn did to the file, not just the
      // first edit.
      const existing = writtenFiles.find((f) => f.filePath === filePath);
      if (existing && editDiff) {
        existing.addedLines = (existing.addedLines ?? 0) + editDiff.added;
        existing.removedLines = (existing.removedLines ?? 0) + editDiff.removed;
        existing.diff = existing.diff ? `${existing.diff}\n${editDiff.raw}` : editDiff.raw;
      }
      continue;
    }
    seen.add(filePath);

    const entry: WrittenFile = { filePath };
    if (editDiff) {
      entry.addedLines = editDiff.added;
      entry.removedLines = editDiff.removed;
      entry.diff = editDiff.raw;
    }

    writtenFiles.push(entry);
  }

  return writtenFiles;
}
