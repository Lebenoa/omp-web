import { NextResponse } from "next/server";
import { accessSync, constants, existsSync, mkdirSync, statSync } from "fs";
import path from "path";
import { allowFileRoot } from "@/lib/file-access";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

// POST /api/files/new-folder  body: { parent: string; name: string }
// Creates a folder inside an existing, writable directory and makes it
// browsable. The name is a single path component: no separators, no "." /
// "..", must not already exist.
//
// Authorization mirrors the directory picker, not the session root allow-list:
// the picker lets the user browse and select ANY existing directory as a
// project (/api/cwd/validate treats any existing dir as selectable), so
// blocking creation under a merely-visited directory — like the parent of the
// current project — was an inconsistent wall. The write itself is guarded by
// existence + directory + fs write-permission checks; the root allow-list
// still governs /api/files *reads*.
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  const body = await req.json().catch(() => null) as { parent?: unknown; name?: unknown } | null;
  const parent = typeof body?.parent === "string" ? body.parent.trim() : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";

  if (!parent) {
    return NextResponse.json({ error: "parent is required" }, { status: 400 });
  }
  if (!name || name === "." || name === ".." || /[/\\]/.test(name) || /\0/.test(name)) {
    return NextResponse.json({ error: "Invalid folder name" }, { status: 400 });
  }

  if (!existsSync(parent)) {
    return NextResponse.json({ error: "Parent directory does not exist" }, { status: 400 });
  }
  let parentStat;
  try {
    parentStat = statSync(parent);
  } catch {
    return NextResponse.json({ error: "Parent directory is not readable" }, { status: 400 });
  }
  if (!parentStat.isDirectory()) {
    return NextResponse.json({ error: "Parent path is not a directory" }, { status: 400 });
  }
  try {
    accessSync(parent, constants.W_OK);
  } catch {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const target = path.join(parent, name);
  if (existsSync(target)) {
    return NextResponse.json({ error: "A file or folder with that name already exists" }, { status: 409 });
  }

  try {
    mkdirSync(target);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }

  // Keep the files-route allowed-roots cache in sync so the new folder (and
  // everything under it) is immediately browsable via /api/files.
  allowFileRoot(target);

  return NextResponse.json({ path: target });
}