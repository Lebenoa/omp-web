import { RpcLoopController } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-loop";
import { buildRpcSkillPrompt, resolveRpcSkillInvocation, runRpcSkillCommand, type RpcSkillCommandSession } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-mode";
import type { AgentSessionLike } from "./omp-types";

/**
 * Loop mode for the browser, wrapping omp's `RpcLoopController` (the exact one
 * `omp --mode rpc` uses). `/loop` enters and leaves through it; iterations are
 * re-sent by the controller after the session settles, and state changes reach
 * the client as `loop_updated` events.
 */

/** The open-record event shape the browser stream treats SDK events as. */
export interface LoopHostEvent {
  type: string;
  [key: string]: unknown;
}

export class WebLoopController {
  readonly #controller: RpcLoopController;
  readonly #emit: (event: LoopHostEvent) => void;

  constructor(session: AgentSessionLike, emit: (event: LoopHostEvent) => void) {
    const skillSession = session as unknown as RpcSkillCommandSession;
    this.#emit = emit;
    this.#controller = new RpcLoopController(session as never, {
      onUpdate: (loop) => {
        this.#emit({ type: "loop_updated", loop });
      },
      onNotice: (level, message) => {
        this.#emit({ type: "notice", level, message, source: "loop" });
      },
      onIterationDropped: () => {},
      prepare: async (prompt, stale) => {
        // A skill loop prompt is built (file read) before the send, so the send
        // itself admits at once. Without a match the plain prompt is sent.
        const invocation = resolveRpcSkillInvocation(skillSession, prompt);
        if (!invocation) return () => session.prompt(prompt);
        const built = await buildRpcSkillPrompt(session as never, invocation, () => !stale());
        if (built === "cancelled") return null;
        return () => runRpcSkillCommand(session as never, invocation, "steer", built);
      },
    });
  }

  /** `/loop <args>`; resolves a refusal or a status line and/or prompt. */
  command(args: string): { error: string } | { message?: string; prompt?: string } {
    return this.#controller.command(args);
  }

  /** Whether loop mode is on, waiting, running or paused. */
  get enabled(): boolean {
    return this.#controller.enabled;
  }

  /** The state reported in `loop_updated`; `null` when off. */
  get state() {
    return this.#controller.state;
  }

  /** True while a scheduled iteration will start a turn. */
  get iterationPending(): boolean {
    return this.#controller.iterationPending;
  }

  /** Feed every session event so the controller can schedule iterations. */
  observe(event: unknown): void {
    this.#controller.observe(event as never);
  }

  /** A host abort ends the loop: iterations stop, state goes off. */
  stopForHostAbort(): void {
    this.#controller.stopForHostAbort();
  }

  /** The session changed transcript: the loop belongs to the old one. */
  checkSession(): void {
    this.#controller.checkSession();
  }

  dispose(): void {
    this.#controller.dispose();
  }
}
