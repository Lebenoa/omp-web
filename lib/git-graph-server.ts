import { execFile } from "child_process";
import { promisify } from "util";
import {
  parseForEachRef,
  parseGitLog,
  type GitGraphBranch,
  type GitGraphData,
} from "./git-graph";

const execFileAsync = promisify(execFile);

const LOG_FORMAT = "%H%x00%P%x00%an%x00%at%x00%s";
// for-each-ref does not expand %x00 on older gits, and a literal NUL byte in
// an argv string throws in execFile — use the unit separator instead.
const REF_SEP = "\x1f";
const REF_FORMAT = `%(objectname)${REF_SEP}%(refname:short)`;
const LOG_LIMIT = 300;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args], {
    timeout: 15_000,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, LC_ALL: "C" },
  });
  return stdout;
}

/** Loads the commit DAG, branch refs and current branch for a repo root. */
export async function loadGitGraph(cwd: string): Promise<GitGraphData> {
  try {
    const [logOut, refOut, headOut, worktreeOut] = await Promise.all([
      git(cwd, ["log", "--all", "--date-order", `--format=${LOG_FORMAT}`, `-n ${LOG_LIMIT}`]),
      git(cwd, ["for-each-ref", `--format=${REF_FORMAT}`, "refs/heads", "refs/remotes"]),
      git(cwd, ["symbolic-ref", "--short", "HEAD"]).catch(() => ""),
      git(cwd, ["worktree", "list", "--porcelain"]),
    ]);

    const commits = parseGitLog(logOut);
    const refsByTip = parseForEachRef(refOut);
    const worktreeBranch: Record<string, string> = {};
    {
      let path: string | null = null;
      for (const line of worktreeOut.split("\n")) {
        if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
        else if (line.startsWith("branch ")) {
          const branch = line.slice("branch ".length).replace(/^refs\/heads\//, "");
          if (path) worktreeBranch[branch] = path;
        }
      }
    }

    const currentBranch = (headOut || null) as string | null;
    const branchNames = new Set<string>();
    for (const names of refsByTip.values()) {
      for (const name of names) {
        if (!name.startsWith("refs/remotes/")) branchNames.add(name);
      }
    }
    const branches: GitGraphBranch[] = [...branchNames].sort((a, b) => (a < b ? -1 : 1)).map((name) => ({
      name,
      tip: [...refsByTip.entries()].find(([, names]) => names.includes(name))?.[0] ?? "",
      isCurrent: name === currentBranch,
      worktreePath: worktreeBranch[name] ?? null,
    }));

    return {
      isGit: true,
      branches,
      commits: commits.map((c) => ({ ...c, refs: refsByTip.get(c.oid) ?? [] })),
      currentBranch,
    };
  } catch (error) {
    return {
      isGit: false,
      branches: [],
      commits: [],
      currentBranch: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}