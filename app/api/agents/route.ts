import { NextResponse } from "next/server";
import { homedir } from "os";
import { join } from "path";
import { mkdirSync, writeFileSync } from "fs";
import { isApiRequestAllowed } from "@/lib/request-security";
import { discoverAgents } from "@oh-my-pi/pi-coding-agent/task/discovery";
import { sortAgents, summarizeAgent } from "@/lib/agent-roster";

// GET /api/agents?cwd=  →  { agents, projectAgentsDir, searchedDirs }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const cwd = new URL(req.url).searchParams.get("cwd") ?? homedir();
    const { agents, projectAgentsDir, searchedDirs } = await discoverAgents(cwd, homedir());
    const roster = sortAgents(agents.map(summarizeAgent));
    return NextResponse.json({ agents: roster, projectAgentsDir, searchedDirs });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/agents  body: { cwd, name, description }  →  writes .omp/agents/<name>.md
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { cwd?: unknown; name?: unknown; description?: unknown } | null;
    const cwd = typeof body?.cwd === "string" && body.cwd ? body.cwd : null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!cwd || !/^[a-z0-9][a-z0-9-]{0,39}$/i.test(name)) {
      return NextResponse.json({ error: "cwd and a valid agent name are required" }, { status: 400 });
    }
    const description = typeof body?.description === "string" ? body.description.trim().slice(0, 200) : "";

    const { projectAgentsDir } = await discoverAgents(cwd, homedir());
    const targetDir = projectAgentsDir ?? join(cwd, ".omp", "agents");
    mkdirSync(targetDir, { recursive: true });

    const filePath = join(targetDir, `${name}.md`);
    const content = `---\nname: ${name}\ndescription: ${description || "Custom task agent."}\n---\n\nInstructions for the ${name} agent.\n`;
    writeFileSync(filePath, content, "utf8");
    return NextResponse.json({ created: filePath });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}