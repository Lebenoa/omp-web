import { NextResponse } from "next/server";
import { existsSync } from "fs";
import { loadGitGraph } from "@/lib/git-graph-server";
import { getAllowedFileRoots, isExistingFilePathAllowed, isFilePathAllowed } from "@/lib/file-access";
import { isApiRequestAllowed } from "@/lib/request-security";

// GET /api/git?cwd=  →  { isGit, currentBranch, branches, commits }
// Same allow-list gate as /api/worktrees: graph data only for session cwds,
// project roots and explicitly allowed directories.
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const cwd = new URL(req.url).searchParams.get("cwd");
    if (!cwd) {
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    const allowedRoots = await getAllowedFileRoots();
    if (!isFilePathAllowed(cwd, allowedRoots) || !isExistingFilePathAllowed(cwd, allowedRoots)) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }
    if (!existsSync(cwd)) {
      return NextResponse.json({ error: "Directory does not exist" }, { status: 400 });
    }
    const data = await loadGitGraph(cwd);
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}