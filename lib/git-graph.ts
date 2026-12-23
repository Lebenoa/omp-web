/**
 * Pure git-graph data helpers: log/ref parsing and gitk-style lane layout.
 * No node imports — this module also runs in the browser bundle (GitPanel).
 * The `git` exec that feeds it lives in ./git-graph-server.ts.
 */

export interface GitGraphCommit {
  oid: string;
  parents: string[];
  author: string;
  /** Unix seconds */
  date: number;
  subject: string;
  /** Branch names (heads and remotes, shortest first) pointing at this commit */
  refs: string[];
}

export interface GitGraphBranch {
  name: string;
  tip: string;
  isCurrent: boolean;
  /** Worktree path when this branch has one, else null (not checked out) */
  worktreePath: string | null;
}

export interface GitGraphData {
  isGit: boolean;
  branches: GitGraphBranch[];
  commits: GitGraphCommit[];
  currentBranch: string | null;
  error?: string;
}

export interface GraphRowEdge {
  oid: string;
  row: number;
  lane: number;
}

export interface GraphRow {
  oid: string;
  subject: string;
  author: string;
  date: number;
  refs: string[];
  row: number;
  lane: number;
  edges: GraphRowEdge[];
}

/** Parses `git log --format` output (NUL-separated records, one commit each). */
export function parseGitLog(output: string): Array<Omit<GitGraphCommit, "refs">> {
  const commits: Array<Omit<GitGraphCommit, "refs">> = [];
  for (const line of output.split("\n")) {
    if (!line) continue;
    const [oid, parentsField = "", author, dateField = "", subject = ""] = line.split("\0");
    if (!oid) continue;
    const date = Number(dateField);
    commits.push({
      oid,
      parents: parentsField ? parentsField.split(" ") : [],
      author,
      date: Number.isFinite(date) ? date : 0,
      subject,
    });
  }
  return commits;
}

/** Parses `for-each-ref` output into (tip -> branch names) map, shortest names first. */
export function parseForEachRef(output: string): Map<string, string[]> {
  return parseRefRecords(output, "\x1f");
}

/** Parses `for-each-ref` output with an explicit separator (luck of the caller). */
export function parseRefRecords(output: string, sep: string): Map<string, string[]> {
  const byTip = new Map<string, string[]>();
  for (const line of output.split("\n")) {
    if (!line) continue;
    const [tip, name] = line.split(sep);
    if (!tip || !name) continue;
    const list = byTip.get(tip) ?? [];
    list.push(name);
    byTip.set(tip, list);
  }
  for (const names of byTip.values()) {
    names.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  }
  return byTip;
}

/**
 * Lane assignment for a gitk-style graph over newest-first commits.
 * Each commit claims the lane whose waiting edge tip it is (the edge from the
 * commit above ends here), else the first free lane; its first parent
 * continues the lane downward, other parents each open a fresh lane. Parent
 * lanes resolve in a second pass.
 */
export function layoutGitGraph(commits: Array<Omit<GitGraphCommit, "refs">>, refsByTip: Map<string, string[]>): GraphRow[] {
  const oidToRow = new Map<string, number>();
  commits.forEach((c, i) => oidToRow.set(c.oid, i));

  const laneOf = new Map<string, number>();
  const active: Array<string | null> = [];
  const rows: Array<{ commit: Omit<GitGraphCommit, "refs">; lane: number; edges: Array<{ oid: string; row: number }> }> = [];

  for (let i = 0; i < commits.length; i++) {
    const commit = commits[i];
    let lane = -1;
    for (let l = 0; l < active.length; l++) {
      if (active[l] === commit.oid) {
        lane = l;
        break;
      }
    }
    if (lane === -1) {
      lane = active.indexOf(null);
      if (lane === -1) {
        lane = active.length;
        active.push(null);
      }
    }
    laneOf.set(commit.oid, lane);

    const edges: Array<{ oid: string; row: number }> = [];
    const firstParent = commit.parents[0];
    active[lane] = firstParent ?? null;
    if (firstParent !== undefined && oidToRow.has(firstParent)) {
      edges.push({ oid: firstParent, row: oidToRow.get(firstParent) as number });
    }
    for (const parent of commit.parents.slice(1)) {
      if (!oidToRow.has(parent)) continue;
      let parentLane = active.indexOf(null);
      if (parentLane === -1) {
        parentLane = active.length;
        active.push(null);
      }
      active[parentLane] = parent;
      edges.push({ oid: parent, row: oidToRow.get(parent) as number });
    }

    rows.push({ commit, lane, edges });
  }

  return rows.map(({ commit, lane, edges }, row) => ({
    oid: commit.oid,
    subject: commit.subject,
    author: commit.author,
    date: commit.date,
    refs: refsByTip.get(commit.oid) ?? [],
    row,
    lane,
    edges: edges
      .filter((e) => laneOf.has(e.oid))
      .map((e) => ({ oid: e.oid, row: e.row, lane: laneOf.get(e.oid) as number })),
  }));
}