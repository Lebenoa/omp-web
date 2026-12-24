import { NextResponse } from "next/server";
import { existsSync, mkdirSync } from "fs";
import path from "path";
import { allowFileRoot, getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

// POST /api/files/new-folder  body: { parent: string; name: string }
// Creates a folder inside an allowed root and makes it browsable. The name is
// a single path component: no separators, no "." / "..", must not already exist.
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

  const allowedRoots = await getAllowedFileRoots();
  if (!isExistingFilePathAllowed(parent, allowedRoots)) {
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