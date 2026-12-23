/**
 * PTY bridge backed by Bun's native pty (pty: true + stdin pipe gives a shell
 * with a writable input; stdout is the pty master). Bun's pty has no winsize
 * ioctl, so COLUMNS/LINES are pinned at spawn for bash-compatible wrapping
 * and resizes are not forwarded server-side — full-screen TUI apps degrade;
 * line-oriented shells, prompts and escape-sequence output work.
 *
 * nushell (the default shell here) additionally requires a tty on stdin to
 * stay interactive — without one it prints the startup config and exits — so
 * nushell gets wrapped in `script -qefc`, which allocates a pty for it.
 */

export interface TerminalSessionInfo {
  id: string;
  cwd: string;
  columns: number;
  rows: number;
  createdAt: number;
}

/** The slice of Bun.spawn's subprocess the bridge uses. */
interface PtyProcess {
  stdout: ReadableStream<Uint8Array>;
  stdin: { write(data: string): void } | undefined;
  kill(): void;
}

interface TerminalSession extends TerminalSessionInfo {
  proc: PtyProcess;
  readers: Set<ReadableStreamDefaultController<string>>;
  exited: boolean;
}

interface TerminalRegistry {
  sessions: Map<string, TerminalSession>;
}

declare global {
  var __ompTerminalSessions: TerminalRegistry | undefined;
}

function getRegistry(): TerminalRegistry {
  if (!globalThis.__ompTerminalSessions) {
    globalThis.__ompTerminalSessions = { sessions: new Map() };
  }
  return globalThis.__ompTerminalSessions;
}

let nextTerminalId = 1;

function shellCommand(columns: number, rows: number): string[] {
  const shell = process.env.SHELL || "bash";
  const base = shell.split("/").pop() ?? "bash";
  // nushell refuses to treat a non-tty stdin as interactive: `nu -i` prints
  // its config (e.g. fastfetch) and exits immediately. `script` gives the
  // shell a real pty on stdin no matter that our own stdin is a pipe. That
  // pty starts at 0x0 (its size comes from the terminal that spawned it — a
  // pipe here), so pin the window size with `stty` before exec'ing the shell;
  // otherwise nushell renders 0-column tables ("Couldn't fit table into 0
  // columns!").
  if (base === "nu" || base === "nushell") {
    return ["script", "-qefc", `stty cols ${columns} rows ${rows}; ${shell}`, "/dev/null"];
  }
  return [shell, "-i"];
}

/**
 * Spawns an interactive shell inside a pty for `cwd`. Output is broadcast to
 * the session's SSE controllers until exit; writes go to the pty stdin.
 */
export async function createTerminalSession(cwd: string, columns: number, rows: number): Promise<TerminalSessionInfo> {
  const registry = getRegistry();
  const id = `term-${Date.now().toString(36)}-${(nextTerminalId++).toString(36)}`;
  // Bun's runtime supports pty:true + stdin:"pipe" (real pseudo-terminal on
  // stdout, writable stdin) even though the published bun-types lack the pty
  // option — cast past the stale typing, verified live before wiring.
  const proc = Bun.spawn({
    cmd: shellCommand(columns, rows),
    pty: true,
    stdin: "pipe",
    cwd,
    env: {
      ...process.env,
      TERM: "xterm-256color",
      COLUMNS: String(columns),
      LINES: String(rows),
    },
  } as unknown as Parameters<typeof Bun.spawn>[0]);

  const session: TerminalSession = {
    id,
    cwd,
    columns,
    rows,
    createdAt: Date.now(),
    proc,
    readers: new Set(),
    exited: false,
  };

  registry.sessions.set(id, session);

  void (async () => {
    try {
      const reader = proc.stdout.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          broadcast(session, value);
        }
      }
    } catch (error) {
      broadcastText(
        session,
        `\r\n[terminal: output stream closed] ${error instanceof Error ? error.message : String(error)}\r\n`,
      );
    } finally {
      session.exited = true;
      broadcastText(session, `\r\n[process exited]\r\n`);
      for (const controller of session.readers) {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
      session.readers.clear();
      // Keep the session entry so DELETE/exit-state queries resolve, but drop
      // it on the next create if the UI never reaped it.
      setTimeout(() => deleteSession(id), 60_000);
    }
  })();

  return { id, cwd, columns, rows, createdAt: session.createdAt };
}

export function writeTerminalInput(id: string, data: string): boolean {
  const session = getRegistry().sessions.get(id);
  if (!session || session.exited) return false;
  try {
    const sink = session.proc.stdin;
    if (sink && typeof (sink as { write?: (d: string) => void }).write === "function") {
      (sink as { write: (d: string) => void }).write(data);
      return true;
    }
  } catch {
    // pty gone — treat as exit
    session.exited = true;
  }
  return false;
}

export function killTerminalSession(id: string): boolean {
  const session = getRegistry().sessions.get(id);
  if (!session) return false;
  try {
    session.proc.kill();
  } catch {
    // already dead
  }
  deleteSession(id);
  return true;
}

export function listTerminalSessions(): TerminalSessionInfo[] {
  const out: TerminalSessionInfo[] = [];
  for (const s of getRegistry().sessions.values()) {
    out.push({ id: s.id, cwd: s.cwd, columns: s.columns, rows: s.rows, createdAt: s.createdAt });
  }
  return out;
}

export function deleteSession(id: string): void {
  getRegistry().sessions.delete(id);
}

export function subscribeTerminalOutput(
  id: string,
  controller: ReadableStreamDefaultController<string>,
): { found: boolean; ended: boolean } {
  const session = getRegistry().sessions.get(id);
  if (!session) return { found: false, ended: false };
  if (session.exited) return { found: true, ended: true };
  session.readers.add(controller);
  return { found: true, ended: false };
}

export function unsubscribeTerminalOutput(id: string, controller: ReadableStreamDefaultController<string>): void {
  getRegistry().sessions.get(id)?.readers.delete(controller);
}

function broadcast(session: TerminalSession, bytes: Uint8Array): void {
  if (session.readers.size === 0) return;
  // SSE transports text; base64 preserves every pty byte (UTF-8 filenames,
  // OSC title sequences, ANSI escapes) through the text channel.
  const line = `data: ${Buffer.from(bytes).toString("base64")}\n\n`;
  for (const controller of session.readers) {
    try {
      controller.enqueue(line);
    } catch {
      session.readers.delete(controller);
    }
  }
}

function broadcastText(session: TerminalSession, text: string): void {
  if (session.readers.size === 0) return;
  broadcast(session, new TextEncoder().encode(text));
}