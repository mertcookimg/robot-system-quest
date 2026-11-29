// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

export type BtRouteStatus = "IDLE" | "RUNNING" | "SUCCESS" | "FAILURE";
export type BtRouteNode = "root" | "direct" | "condition" | "move" | "detour";
export type BtRouteScenario = "open" | "blocked";
export type BtRouteRule = "sequence" | "fallback";
type Action = "move" | "detour";
type Result = "SUCCESS" | "FAILURE";
type Point = { x: number; y: number };

export interface BtRouteConfig {
  root: BtRouteRule;
  direct: BtRouteRule;
  detourFirst: boolean;
}

export const BT_ROUTE = {
  start: { x: 0.1, y: 0.55 },
  goal: { x: 0.9, y: 0.55 },
  barrier: { x: 0.5, y: 0.55 },
  stopX: 0.43,
  detourY: 0.15,
  speed: 0.25,
  decisionSeconds: 0.4,
  stepSeconds: 0.5,
} as const;

export const DEFAULT_BT_ROUTE_CONFIG: Readonly<BtRouteConfig> = {
  root: "sequence",
  direct: "fallback",
  detourFirst: false,
};

export interface BtRouteEvent {
  id: number;
  time: number;
  kind: "enter" | "condition" | "action" | "next" | "return" | "complete";
  node: BtRouteNode;
  status: BtRouteStatus;
  child?: BtRouteNode;
  next?: BtRouteNode;
  rule?: BtRouteRule;
  reason:
    | "start"
    | "clear"
    | "blocked"
    | "moving"
    | "arrived"
    | "already-arrived"
    | "advance-success"
    | "advance-failure"
    | "stop-success"
    | "stop-failure"
    | "exhausted";
}

export interface BtRouteSnapshot {
  config: BtRouteConfig;
  scenario: BtRouteScenario;
  statuses: Record<BtRouteNode, BtRouteStatus>;
  x: number;
  y: number;
  /** Heading in screen coordinates: positive angles turn clockwise. */
  heading: number;
  /** Speed in normalized scene units per second; zero during decisions. */
  commandedSpeed: number;
  active: BtRouteNode | null;
  elapsed: number;
  arrived: boolean;
  blockedAttempts: number;
  usedRoutes: Action[];
  done: boolean;
  missionSuccess: boolean;
  trace: BtRouteEvent[];
}

interface Frame {
  node: "root" | "direct";
  rule: BtRouteRule;
  children: BtRouteNode[];
  index: number;
}

type Pending =
  | { kind: "visit"; node: BtRouteNode }
  | { kind: "return"; node: BtRouteNode; status: Result }
  | { kind: "motion"; node: Action; points: Point[]; blocked: boolean };

/**
 * A visual interpreter for a fixed five-node Behavior Tree. Only the two
 * composite rules and the root's child order are editable. RUNNING children
 * retain their execution position; this is not a ReactiveSequence/Fallback.
 *
 * The interpreter exposes visits and child-result propagation separately so
 * learners can step through them. The artificial decision delay is for viewing
 * the evaluation, not a claim that a real BT needs 400 ms to evaluate a node.
 * Motion follows prescribed paths; no planner, sensor or ROS process runs here.
 */
export class BtRouteDemo {
  private config: BtRouteConfig;
  private scenario: BtRouteScenario;
  private statuses = this.emptyStatuses();
  private x: number = BT_ROUTE.start.x;
  private y: number = BT_ROUTE.start.y;
  private heading = 0;
  private commandedSpeed = 0;
  private active: BtRouteNode | null = null;
  private elapsed = 0;
  private blockedAttempts = 0;
  private usedRoutes: Action[] = [];
  private done = false;
  private trace: BtRouteEvent[] = [];
  private frames: Frame[] = [];
  private pending: Pending = { kind: "visit", node: "root" };
  private decisionElapsed = 0;

  constructor(
    config: BtRouteConfig = { ...DEFAULT_BT_ROUTE_CONFIG },
    scenario: BtRouteScenario = "open",
  ) {
    this.config = { ...config };
    this.scenario = scenario;
  }

  private emptyStatuses(): Record<BtRouteNode, BtRouteStatus> {
    return { root: "IDLE", direct: "IDLE", condition: "IDLE", move: "IDLE", detour: "IDLE" };
  }

  reset(config = this.config, scenario = this.scenario): BtRouteSnapshot {
    this.config = { ...config };
    this.scenario = scenario;
    this.statuses = this.emptyStatuses();
    this.x = BT_ROUTE.start.x;
    this.y = BT_ROUTE.start.y;
    this.heading = 0;
    this.commandedSpeed = 0;
    this.active = null;
    this.elapsed = 0;
    this.blockedAttempts = 0;
    this.usedRoutes = [];
    this.done = false;
    this.trace = [];
    this.frames = [];
    this.pending = { kind: "visit", node: "root" };
    this.decisionElapsed = 0;
    return this.snapshot;
  }

  get snapshot(): BtRouteSnapshot {
    const arrived = this.atGoal();
    const expected: Action = this.scenario === "open" ? "move" : "detour";
    return {
      config: { ...this.config },
      scenario: this.scenario,
      statuses: { ...this.statuses },
      x: this.x,
      y: this.y,
      heading: this.heading,
      commandedSpeed: this.commandedSpeed,
      active: this.active,
      elapsed: this.elapsed,
      arrived,
      blockedAttempts: this.blockedAttempts,
      usedRoutes: [...this.usedRoutes],
      done: this.done,
      missionSuccess:
        this.done &&
        this.statuses.root === "SUCCESS" &&
        arrived &&
        this.blockedAttempts === 0 &&
        this.usedRoutes.length === 1 &&
        this.usedRoutes[0] === expected,
      trace: this.trace.map((event) => ({ ...event })),
    };
  }

  /** One evaluation decision, or up to half a second of the active motion. */
  step(): BtRouteSnapshot {
    if (this.done) return this.snapshot;
    if (this.pending.kind === "motion") this.move(BT_ROUTE.stepSeconds);
    else {
      this.elapsed += Math.max(0, BT_ROUTE.decisionSeconds - this.decisionElapsed);
      this.decisionElapsed = 0;
      this.evaluate();
    }
    return this.snapshot;
  }

  /** Continuous execution uses exactly the same decisions as step(). */
  tick(dt: number): BtRouteSnapshot {
    if (!Number.isFinite(dt) || dt <= 0 || this.done) return this.snapshot;
    let remaining = dt;
    while (remaining > 1e-12 && !this.done) {
      if (this.pending.kind === "motion") remaining -= this.move(remaining);
      else {
        const used = Math.min(remaining, BT_ROUTE.decisionSeconds - this.decisionElapsed);
        this.elapsed += used;
        this.decisionElapsed += used;
        remaining -= used;
        if (this.decisionElapsed + 1e-10 >= BT_ROUTE.decisionSeconds) {
          this.decisionElapsed = 0;
          this.evaluate();
        }
      }
    }
    return this.snapshot;
  }

  private record(event: Omit<BtRouteEvent, "id" | "time">): void {
    this.trace.push({ id: this.trace.length + 1, time: this.elapsed, ...event });
  }

  private evaluate(): void {
    const pending = this.pending;
    if (pending.kind === "motion") return;
    this.commandedSpeed = 0;
    this.active = pending.node;
    if (pending.kind === "return") {
      this.propagate(pending.node, pending.status);
      return;
    }
    const node = pending.node;
    if (node === "root" || node === "direct") {
      const children: BtRouteNode[] =
        node === "direct"
          ? ["condition", "move"]
          : this.config.detourFirst
            ? ["detour", "direct"]
            : ["direct", "detour"];
      const rule = this.config[node];
      this.frames.push({ node, rule, children, index: 0 });
      this.statuses[node] = "RUNNING";
      this.record({
        kind: "enter",
        node,
        status: "RUNNING",
        next: children[0],
        rule,
        reason: "start",
      });
      this.pending = { kind: "visit", node: children[0] };
    } else if (node === "condition") {
      const clear = this.scenario === "open";
      const status = clear ? "SUCCESS" : "FAILURE";
      this.statuses.condition = status;
      this.record({ kind: "condition", node, status, reason: clear ? "clear" : "blocked" });
      this.pending = { kind: "return", node, status };
    } else this.beginMove(node);
  }

  private propagate(child: BtRouteNode, status: Result): void {
    const parent = this.frames.at(-1);
    if (!parent) {
      this.done = true;
      this.active = null;
      this.commandedSpeed = 0;
      this.record({ kind: "complete", node: "root", status, reason: "exhausted" });
      return;
    }
    this.active = parent.node;
    const advance = parent.rule === "sequence" ? status === "SUCCESS" : status === "FAILURE";
    if (advance && ++parent.index < parent.children.length) {
      const next = parent.children[parent.index];
      this.record({
        kind: "next",
        node: parent.node,
        child,
        next,
        status,
        rule: parent.rule,
        reason: status === "SUCCESS" ? "advance-success" : "advance-failure",
      });
      this.pending = { kind: "visit", node: next };
      return;
    }
    const result = advance ? (parent.rule === "sequence" ? "SUCCESS" : "FAILURE") : status;
    this.statuses[parent.node] = result;
    this.frames.pop();
    this.record({
      kind: "return",
      node: parent.node,
      child,
      status: result,
      rule: parent.rule,
      reason: advance ? "exhausted" : status === "SUCCESS" ? "stop-success" : "stop-failure",
    });
    this.pending = { kind: "return", node: parent.node, status: result };
  }

  private atGoal(): boolean {
    return Math.hypot(this.x - BT_ROUTE.goal.x, this.y - BT_ROUTE.goal.y) < 1e-9;
  }

  private beginMove(node: Action): void {
    if (this.atGoal()) {
      this.statuses[node] = "SUCCESS";
      this.record({ kind: "action", node, status: "SUCCESS", reason: "already-arrived" });
      this.pending = { kind: "return", node, status: "SUCCESS" };
      return;
    }
    const blocked = node === "move" && this.scenario === "blocked";
    const points: Point[] =
      node === "move"
        ? [{ x: blocked ? BT_ROUTE.stopX : BT_ROUTE.goal.x, y: BT_ROUTE.goal.y }]
        : [
            // Return through the open approach before entering the upper lane.
            // A diagonal from a failed direct move would cut through the wall.
            { ...BT_ROUTE.start },
            { x: BT_ROUTE.start.x, y: BT_ROUTE.detourY },
            { x: BT_ROUTE.goal.x, y: BT_ROUTE.detourY },
            { ...BT_ROUTE.goal },
          ];
    while (points.length && Math.hypot(points[0].x - this.x, points[0].y - this.y) < 1e-12)
      points.shift();
    this.usedRoutes.push(node);
    this.statuses[node] = "RUNNING";
    this.record({ kind: "action", node, status: "RUNNING", reason: "moving" });
    this.pending = { kind: "motion", node, points, blocked };
    this.setHeading(points[0]);
    this.commandedSpeed = BT_ROUTE.speed;
  }

  private setHeading(point: Point): void {
    if (Math.hypot(point.x - this.x, point.y - this.y) > 1e-12)
      this.heading = Math.atan2(point.y - this.y, point.x - this.x);
  }

  private move(dt: number): number {
    const motion = this.pending;
    if (motion.kind !== "motion") return 0;
    let remaining = dt;
    let used = 0;
    while (motion.points.length) {
      const target = motion.points[0];
      const distance = Math.hypot(target.x - this.x, target.y - this.y);
      const duration = distance / BT_ROUTE.speed;
      this.setHeading(target);
      if (remaining + 1e-10 < duration) {
        const fraction = (remaining * BT_ROUTE.speed) / distance;
        this.x += (target.x - this.x) * fraction;
        this.y += (target.y - this.y) * fraction;
        this.elapsed += remaining;
        return used + remaining;
      }
      const consumed = Math.min(remaining, duration);
      used += consumed;
      remaining -= consumed;
      this.elapsed += consumed;
      this.x = target.x;
      this.y = target.y;
      motion.points.shift();
      if (!motion.points.length) {
        const status = motion.blocked ? "FAILURE" : "SUCCESS";
        if (motion.blocked) this.blockedAttempts++;
        this.commandedSpeed = 0;
        this.statuses[motion.node] = status;
        this.record({
          kind: "action",
          node: motion.node,
          status,
          reason: motion.blocked ? "blocked" : "arrived",
        });
        this.pending = { kind: "return", node: motion.node, status };
      } else this.setHeading(motion.points[0]);
      if (remaining <= 1e-12) break;
    }
    return used;
  }
}
