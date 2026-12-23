import type { configureHttpDispatcher as ConfigureHttpDispatcher } from "@/lib/http-dispatcher";

type DispatcherModule = { configureHttpDispatcher: typeof ConfigureHttpDispatcher };

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  if (typeof process.versions.bun === "string") {
    // Bun server: the omp SDK loads natively here. dsh-style auto-resume —
    // sessions a previous process left cut mid-run are picked up at boot,
    // before any browser has to ask. Non-blocking: the server listens while
    // the sweep opens wrappers in the background.
    console.log("[startup] auto-resume sweep begins");
    void import("@/lib/resume-sweep")
      .then(async ({ sweepInterruptedSessions }) => {
        const result = await sweepInterruptedSessions();
        console.log(
          "[startup] auto-resume sweep done:",
          JSON.stringify({ resumed: result.resumed.length, skipped: result.skipped.length, errors: result.errors.length }),
        );
      })
      .catch((error: unknown) => {
        console.error("Startup auto-resume sweep failed:", error);
      });
    return;
  }

  // Keep the Node-only undici graph out of Next's browser/edge instrumentation
  // bundles. Node 22 can load this local TypeScript module directly.
  const importRuntimeModule = Function("specifier", "return import(specifier)") as (
    specifier: string,
  ) => Promise<DispatcherModule>;
  const moduleUrl = `file://${encodeURI(process.cwd())}/lib/http-dispatcher.ts`;
  const { configureHttpDispatcher } = await importRuntimeModule(moduleUrl);
  await configureHttpDispatcher();
}
