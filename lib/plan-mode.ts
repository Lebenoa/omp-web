import { enterPlanTools, leavePlanTools, snapshotPlanTools, type PlanToolSnapshot } from "@oh-my-pi/pi-coding-agent/plan-mode/plan-tools";
import type { PlanProposalHandler as SdkPlanProposalHandler } from "@oh-my-pi/pi-coding-agent/tools/resolve";
import type { AgentSessionLike } from "./omp-types";

/**
 * Plan mode for the browser, mirroring omp's `RpcPlanController`
 * (modes/rpc/rpc-plan.ts) against the browser's dialog surface. `/plan` enters
 * and leaves through this controller. While plan mode is on, the agent's
 * `propose` reaches the browser through the session's plan proposal handler,
 * which rpc-manager routes to its plan_review dialog. Plan mode belongs to one
 * transcript: a new, switched or forked session starts outside it.
 */

/** The session surface plan mode drives, as omp's `RpcPlanSession` picks it. */
type PlanSession = AgentSessionLike & {
  sessionManager: {
    appendModeChange(mode: string, data?: Record<string, unknown>): void;
    getSessionId(): string;
  };
  getPlanModeState: NonNullable<AgentSessionLike["getPlanModeState"]>;
  setPlanModeState: NonNullable<AgentSessionLike["setPlanModeState"]>;
  // The SDK handler type is the one the real session enforces; the web type
  // narrows `content` to text blocks only, which is a structural subset.
  setPlanProposalHandler(handler: SdkPlanProposalHandler | null): void;
  getMountedToolCommandNames(): string[];
  hasBuiltInTool(name: string): boolean;
  restoreNonMCPToolPresentation(
    enabled: string[],
    mounted: string[],
    registered: readonly string[],
    options?: { leavingPlanMode?: boolean },
  ): Promise<void>;
  proposeHeadRefresh(): Promise<void>;
  sendPlanModeContext(options?: { deliverAs?: "steer" | "followUp" | "nextTurn" | "aside" }): Promise<void>;
};

export type PlanProposalHandler = SdkPlanProposalHandler;
export type PlanProposalResult = Awaited<ReturnType<SdkPlanProposalHandler>>;

export class WebPlanController {
  readonly #session: PlanSession;
  readonly #handleProposal: (title: string) => Promise<PlanProposalResult>;
  /** The tool selection plan mode replaced; set while plan mode is on. */
  #previousTools: PlanToolSnapshot | undefined;
  /** Bumped when plan mode is left or superseded, so stale transitions bail out. */
  #epoch = 0;
  /** Serialized enter/exit; a second toggle waits for the first to settle. */
  #transition: Promise<void> = Promise.resolve();

  constructor(session: AgentSessionLike, handleProposal: (title: string) => Promise<PlanProposalResult>) {
    this.#session = session as PlanSession;
    this.#handleProposal = handleProposal;
    // A transcript reopened in plan mode (session reload) starts outside it;
    // the approved-plan exit in rpc-manager owns the persisted-state path.
    this.#epoch++;
  }

  /** Enters or leaves plan mode; a request for the current state changes nothing. */
  async setEnabled(enabled: boolean): Promise<void> {
    const transition = this.#transition.then(() => (enabled ? this.#enter() : this.#exit()));
    this.#transition = transition.catch(() => {});
    return transition;
  }

  /** Whether plan mode is currently on. */
  get enabled(): boolean {
    return this.#session.getPlanModeState()?.enabled === true;
  }

  async #enter(): Promise<void> {
    const session = this.#session;
    const sessionId = session.sessionManager.getSessionId();
    const epoch = this.#epoch;
    const superseded = () => epoch !== this.#epoch || session.sessionManager.getSessionId() !== sessionId;
    const previous = session.getPlanModeState();
    if (previous?.enabled) return;

    const planFilePath = previous?.planFilePath ?? "local://PLAN.md";
    const presentation = snapshotPlanTools(session);
    this.#previousTools = presentation;
    try {
      await enterPlanTools(session, {
        enabled: true,
        planFilePath,
        workflow: previous?.workflow,
        reentry: previous !== undefined,
      });
    } catch (error) {
      if (epoch === this.#epoch) this.#previousTools = undefined;
      throw error;
    }
    if (superseded()) return;
    session.setPlanProposalHandler(this.#handleProposal);
    if (session.isStreaming) {
      await session.sendPlanModeContext({ deliverAs: "steer" });
      if (superseded()) return;
    }
    session.sessionManager.appendModeChange("plan", { planFilePath });
  }

  async #exit(): Promise<void> {
    const wasPlanning = this.#session.getPlanModeState()?.enabled === true;
    const sessionId = this.#session.sessionManager.getSessionId();
    const left = await this.#reset();
    if (this.#session.sessionManager.getSessionId() !== sessionId) return;
    if (left && wasPlanning) {
      this.#session.sessionManager.appendModeChange("none");
    }
  }

  /** Restores the prior tool set and drops the proposal handler. */
  async #reset(): Promise<boolean> {
    this.#epoch++;
    const previous = this.#previousTools;
    if (!previous) return false;
    this.#previousTools = undefined;
    const session = this.#session;
    if (session.getPlanModeState()?.enabled !== true) {
      // An approved-plan exit or fork reset the state under us: restore the
      // tool set anyway so a failed exit cannot leave plan tools mounted.
      await leavePlanTools(session, previous).catch(() => {});
      session.setPlanProposalHandler(null);
      return true;
    }
    await leavePlanTools(session, previous);
    session.setPlanProposalHandler(null);
    return true;
  }
}
