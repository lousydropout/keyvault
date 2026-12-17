import { randomBytes } from "node:crypto";
import { operations, scope, type Operation, type Policy, type Reply } from "./policy.ts";
import type { Execute } from "./providers.ts";

type Outcome = "requested" | "approved" | "denied" | "completed" | "failed" | "cancelled";
export type Activity = { operation: Operation; outcome: Outcome; id: string };
type Review = { id: string; answer: (approve: boolean) => void };
const error = (error: string): Reply => ({ ok: false, error });

// One immutable grant per listener. The caller supplies only an operation name.
// Owner decisions travel over a separate terminal or child pipe.
export class Broker {
  readonly policy: Policy;
  readonly expires: number;
  readonly lifetime = new AbortController();
  private readonly deadline: number;
  private readonly execute: Execute;
  private readonly notify: (event: Activity) => void;
  private review?: Review;
  private busy = false;
  private recent: number[] = [];

  constructor(policy: Policy, execute: Execute, notify: (event: Activity) => void) {
    if (policy.github) Object.freeze(policy.github);
    if (policy.vercel) Object.freeze(policy.vercel);
    this.policy = Object.freeze(policy);
    this.execute = execute;
    this.notify = notify;
    this.expires = Date.now() + policy.duration;
    this.deadline = performance.now() + policy.duration;
  }

  private active() {
    return !this.lifetime.signal.aborted && Date.now() < this.expires && performance.now() < this.deadline;
  }

  get capabilities() {
    const { agent, review, demo } = this.policy;
    return {
      agent,
      review,
      demo,
      expiresAt: new Date(this.expires).toISOString(),
      tools: operations
        .filter((name) => scope(this.policy, name))
        .map((name) => ({
          name,
          scope: scope(this.policy, name),
        })),
    };
  }

  decide(id: string, approve: boolean) {
    if (this.review?.id === id) this.review.answer(approve);
  }

  revoke() {
    this.lifetime.abort();
  }

  private ask(id: string, operation: Operation, signal: AbortSignal) {
    return new Promise<boolean>((resolve) => {
      const until = Date.now() + 30_000;
      const cancel = () => answer(false);
      const timer = setTimeout(cancel, 30_000);
      const answer = (approve: boolean) => {
        this.review = undefined;
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        resolve(approve && Date.now() < until);
      };
      this.review = { id, answer };
      signal.addEventListener("abort", cancel, { once: true });
      this.notify({ operation, id, outcome: "requested" });
    });
  }

  async call(name: string, client: AbortSignal): Promise<Reply> {
    const signal = AbortSignal.any([client, this.lifetime.signal]);
    const valid = () => this.active() && !signal.aborted;
    if (!valid()) return error("session_closed");
    if (name === "list_capabilities") return { ok: true, result: this.capabilities };
    const operation = operations.find((op) => op === name);
    if (!operation || !scope(this.policy, operation)) return error("not_granted");
    if (this.busy) return error("busy");
    const now = performance.now();
    this.recent = this.recent.filter((t) => now - t < 60_000);
    if (this.recent.length >= 10) return error("rate_limited");
    this.recent.push(now);
    this.busy = true;
    const id = randomBytes(6).toString("hex");
    const note = (outcome: Outcome) => this.notify({ operation, id, outcome });
    try {
      if (this.policy.review && !(await this.ask(id, operation, signal))) {
        note(valid() ? "denied" : "cancelled");
        return error("denied");
      }
      if (!valid()) {
        note("cancelled");
        return error("session_closed");
      }
      note("approved");
      const result = await this.execute(operation, signal);
      if (!valid()) {
        note("cancelled");
        return error("session_closed");
      }
      note("completed");
      return { ok: true, result };
    } catch {
      // Provider exceptions can contain request data. Never send or log them.
      note(valid() ? "failed" : "cancelled");
      return error("request_failed");
    } finally {
      this.busy = false;
    }
  }
}
