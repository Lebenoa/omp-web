import { randomBytes } from "crypto";
import { shDoubleQuote } from "./remotes";
import type { RemoteRunRequest, RemoteRunResult, RemoteRunner } from "./remote-tools";

/**
 * The ssh transport behind remote workspace tools. Two channels:
 *
 * - one-shot (kind "safe"): the script is single-quote-free, so it rides inside
 *   `sh -c '…'` — the remote login shell (nushell, fish, …) parses a string.
 * - via-file (kind "file"): arbitrary script content is piped to a remote temp
 *   file (`cat > .omp-remote-<id>.sh` — a safe single quote-free command), then
 *   executed as `sh <file>` from the workspace root. PTY-capable for bash.
 *
 * Busy-wait-free: one ssh child per call, 120s default deadline.
 */

const SSH_OPTS = [
  "-o", "BatchMode=yes",
  "-o", "ConnectTimeout=5",
  "-o", "StrictHostKeyChecking=accept-new",
];

export function createSshRemoteRunner(host: string): RemoteRunner {
  const runOneShot = async (request: RemoteRunRequest): Promise<RemoteRunResult> => {
    if (request.script.includes("'")) {
      return { stdout: "script contains a single quote (cannot escape portably)", exit: 2 };
    }
    // ssh joins argv after the host into one command line, so the remote
    // command must arrive pre-quoted as a single argument.
    return runSsh(host, `sh -c '${request.script}'`, request);
  };

  const runViaFile = async (request: RemoteRunRequest): Promise<RemoteRunResult> => {
    const scriptName = `.omp-remote-${randomBytes(6).toString("hex")}.sh`;
    const scriptPath = `/tmp/${scriptName}`;
    const staged = await runSsh(
      host,
      `sh -c 'cat > ${shDoubleQuote(scriptPath)}'`,
      { ...request, pty: false, input: request.script },
    );
    if (staged.exit !== 0) return staged;
    const executed = await runSsh(
      host,
      `sh -c 'sh ${shDoubleQuote(scriptPath)}; code=$?; rm -f ${shDoubleQuote(scriptPath)}; exit $code'`,
      request,
    );
    return executed;
  };

  return async (request) => {
    try {
      return request.kind === "safe" ? await runOneShot(request) : await runViaFile(request);
    } catch (error) {
      return { stdout: error instanceof Error ? error.message : String(error), exit: 255 };
    }
  };
}

async function runSsh(
  host: string,
  remoteCommand: string,
  request: Pick<RemoteRunRequest, "input" | "pty" | "onUpdate">,
): Promise<RemoteRunResult> {
  return new Promise((resolve) => {
    // Bun's runtime supports pty:true + stdin:"pipe" (the terminal pane's
    // proven pattern) though the published bun-types lack the pty option —
    // cast past the stale typing the same way lib/terminal.ts does.
    const proc = Bun.spawn({
      cmd: ["ssh", ...SSH_OPTS, ...(request.pty ? ["-tt"] : []), host, remoteCommand],
      pty: request.pty ?? undefined,
      stdin: "pipe" as const,
      stdout: "pipe",
      stderr: "pipe",
    } as unknown as Parameters<typeof Bun.spawn>[0]) as unknown as import("bun").Subprocess<"pipe", "pipe", "pipe">;

    let stdout = "";
    let stderr = "";
    let settled = false;
    const cap = 4 * 1024 * 1024;
    const finish = (exit: number) => {
      if (settled) return;
      settled = true;
      if (exit !== 0 && stderr.length > 0 && stdout.length === 0) {
        resolve({ stdout: stderr.trim(), exit });
      } else {
        resolve({ stdout, exit });
      }
    };

    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch { /* already gone */ }
      finish(255);
    }, request.pty ? 120_000 : 30_000);

    const reader = proc.stdout?.getReader();
    void (async () => {
      if (!reader) return;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            let text = Buffer.from(value).toString("utf8");
            if (request.pty) text = text.replace(/\r\n/g, "\n");
            stdout += text;
            request.onUpdate?.(text);
          }
        }
      } catch { /* stream closed on kill */ }
    })();

    const errorReader = proc.stderr?.getReader();
    void (async () => {
      if (!errorReader) return;
      try {
        for (;;) {
          const { done, value } = await errorReader.read();
          if (done) break;
          if (value) stderr += Buffer.from(value).toString("utf8");
        }
      } catch { /* stream closed on kill */ }
    })();

    void proc.exited.then((code) => {
      clearTimeout(timer);
      finish(code);
    });

    const stdinSink = proc.stdin as unknown as { write(data: Uint8Array | string): unknown; end(): unknown } | undefined;

    if (request.input !== undefined) {
      void (async () => {
        if (!stdinSink) return;
        try {
          await stdinSink.write(new TextEncoder().encode(request.input ?? ""));
        } catch { /* pipe closed */ }
        try {
          await stdinSink.end();
        } catch { /* already closed */ }
      })();
    } else if (stdinSink) {
      void (async () => {
        try {
          await stdinSink.end();
        } catch { /* already closed */ }
      })();
    }
  });
}