import { NextResponse } from "next/server";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "fs";
import type { Dirent } from "fs";
import { join } from "path";
import { isApiRequestAllowed } from "@/lib/request-security";
import { scanMigrationCandidates, migrationDestination } from "@/lib/migration-scan";

function walkTree(root: string, base = "", deep = false): string[] {
  const out: string[] = [];
  let entries: Dirent[] = [];
  try {
    entries = readdirSync(join(root, base), { withFileTypes: true });
  } catch {
    return out;
  }
  const inLegacyRoot = base === ""
    || base === ".claude" || base.startsWith(".claude/")
    || base === ".codex" || base.startsWith(".codex/")
    || base === ".agents" || base.startsWith(".agents/")
    || base === ".gemini" || base.startsWith(".gemini/");
  for (const entry of entries) {
    if (entry.name.startsWith(".git")) continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      // Only descend into candidate roots (and anything already inside one);
      // the project's own .omp tree is walked fully so imports don't duplicate.
      if (deep || inLegacyRoot || entry.name === ".claude" || entry.name === ".codex" || entry.name === ".agents" || entry.name === ".gemini") {
        out.push(...walkTree(root, rel, deep));
      }
    } else {
      out.push(rel);
    }
  }
  return out;
}

// POST /api/migrate/scan  body: { cwd }  →  { candidates: MigrationSource[] }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { cwd?: unknown } | null;
    const cwd = typeof body?.cwd === "string" && body.cwd ? body.cwd : null;
    if (!cwd || !existsSync(cwd)) {
      return NextResponse.json({ error: "cwd is required and must exist" }, { status: 400 });
    }
    const tree = walkTree(cwd);
    const ompDir = join(cwd, ".omp");
    const existing: string[] = [];
    try {
      existing.push(...walkTree(ompDir, "", true).map((path) => `.omp/${path}`));
    } catch {
      // no .omp yet
    }
    const candidates = scanMigrationCandidates(tree, new Set(existing));
    return NextResponse.json({ candidates });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/migrate/apply  body: { cwd, paths: string[] }  →  { imported: [{ from, to }] }
export async function PUT(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { cwd?: unknown; paths?: unknown } | null;
    const cwd = typeof body?.cwd === "string" && body.cwd ? body.cwd : null;
    const paths = Array.isArray(body?.paths) ? body.paths.filter((p): p is string => typeof p === "string") : [];
    if (!cwd || !existsSync(cwd) || paths.length === 0) {
      return NextResponse.json({ error: "cwd and paths are required" }, { status: 400 });
    }
    const tree = walkTree(cwd);
    const candidates = scanMigrationCandidates(tree, new Set());
    const wanted = candidates.filter((candidate) => paths.includes(candidate.relPath));
    const imported: Array<{ from: string; to: string }> = [];

    for (const candidate of wanted) {
      const destination = migrationDestination(candidate);
      if (!destination) continue;
      const from = join(cwd, candidate.relPath);
      const toDir = join(cwd, destination.dir);
      const toFile = join(cwd, destination.file);
      if (!from.startsWith(cwd) || !toFile.startsWith(cwd)) continue;
      if (existsSync(toFile)) continue; // never overwrite existing omp config
      mkdirSync(toDir, { recursive: true });
      if (candidate.kind === "skill") {
        // copy the skill's own files (SKILL.md + references) keeping the folder
        copySkillDir(cwd, candidate, destination);
      } else {
        copyFileSync(from, toFile);
      }
      imported.push({ from: candidate.relPath, to: destination.file });
    }
    return NextResponse.json({ imported });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

function copySkillDir(cwd: string, candidate: { relPath: string }, destination: { dir: string; file: string }): void {
  const sourceDir = join(cwd, candidate.relPath.slice(0, candidate.relPath.lastIndexOf("/")));
  const destDir = join(cwd, destination.dir);
  const skillMain = join(sourceDir, "SKILL.md");
  if (existsSync(skillMain)) {
    mkdirSync(destDir, { recursive: true });
    writeFileSync(join(destDir, "SKILL.md"), readFileSync(skillMain, "utf8"));
    // Bundle sibling assets the skill references (scripts, templates).
    for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
      if (entry.name === "SKILL.md") continue;
      const from = join(sourceDir, entry.name);
      if (entry.isFile()) copyFileSync(from, join(destDir, entry.name));
      else if (entry.isDirectory()) {
        cpSync(from, join(destDir, entry.name), { recursive: true });
      }
    }
  }
}