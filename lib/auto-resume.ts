/**
 * One-shot auto-resume trigger (dsh-style): tells the server to sweep
 * sessions a restart cut mid-run. Fired from the first detection of a dead
 * wrapper on the page — the sidebar's running-state poll noticing a running
 * session vanished, or the reconnect pre-check finding an expired runtime —
 * not just on page load, so an already-open tab picks interrupted runs back
 * up without a reload. Once per page; the server's sweep is idempotent anyway.
 */
export function fireAutoResumeSweepOnce(): void {
  const g = globalThis as { __ompAutoResumeFired?: boolean };
  if (g.__ompAutoResumeFired) return;
  g.__ompAutoResumeFired = true;
  void fetch("/api/agent/resume-interrupted", { method: "POST" }).catch(() => {
    // Server transient (still restarting): allow a later detection to retry.
    g.__ompAutoResumeFired = false;
  });
}