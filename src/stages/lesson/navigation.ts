// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import {
  navigationStars,
  GOAL_SPACING_M,
  EXPERT_GOAL_SPACING_M,
  NAV_GOAL_COUNT,
} from "../../lib/lesson_stars";
import { stageColor } from "../../lib/stage_colors";
import { getTheme, theme, themeColor, withA } from "../../core/theme";

// navigation: Nav2 Goal
// Reproduces RViz2's "2D Nav Goal".
// Click+drag the map to publish goal_pose → A* computes /plan → robot
// tracks it with a simplified lookahead heading-error controller.
// The most basic use of Nav2's NavigateToPose action.
import { W, H, type Stage, type GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { lessonFlow } from "../../learning/lesson_flow";
import {
  drawGrid,
  drawZone,
  drawRobotBody,
  drawRobotLabel,
  drawTimer,
  drawHint,
  fmtCanvasTwist,
  COLORS,
  clearBackground,
} from "../../lib/draw";
import { rosAngularFromCanvas } from "../../lib/control_math";
import { Particles } from "../../lib/particles";
import { formatPose, formatTwist } from "../../lib/hud";
import { t, tx } from "../../i18n";

const PX_PER_M = 100;
const ROBOT_R = 14;
const TOPIC_CMD = "/cmd_vel";
const TOPIC_GOAL = "/goal_pose";
const TOPIC_PLAN = "/plan";

const CELL = 10;
const COLS = Math.floor(W / CELL);
const ROWS = Math.floor(H / CELL);
const INFLATION = ROBOT_R + 8;

const MAX_LIN = 1.4 * PX_PER_M;
const MAX_ANG = 1.8;
const KW = 1.5; // turn gain — too high overshoots and oscillates
const REACH_TOL = 14;
const YAW_TOL = 0.07;
const LOOKAHEAD = 50; // larger value → smoother tracking

const START = { x: 80, y: 80, theta: 0 };

const walls = [
  { x: 250, y: 100, w: 24, h: 220 },
  { x: 250, y: 380, w: 200, h: 24 },
  { x: 450, y: 200, w: 24, h: 220 },
  { x: 550, y: 60, w: 200, h: 24 },
];

interface Cell {
  col: number;
  row: number;
}
interface Pt {
  x: number;
  y: number;
}
interface GoalPose {
  x: number;
  y: number;
  theta: number;
}
interface ClosestOnPath {
  seg: number;
  t: number;
  pt: Pt;
  dist: number;
}

export function makeNav2Goal(): Stage {
  let g!: GameContext;
  const robot = { x: START.x, y: START.y, theta: START.theta };
  const particles = new Particles();
  const trail: Pt[] = [];
  let trailAcc = 0;

  let goal: GoalPose | null = null;
  let plan: Pt[] = [];
  let pathIndex = 0; // path-following progress (prevents backtracking)
  let isFollowing = false;
  let elapsed = 0;
  let pubAcc = 0;
  let bumpFlash = 0;
  const arrivals: Pt[] = [];
  let spacedGoals = 0;
  let expertGoals = 0;

  // At most five arrivals. Checking all subsets avoids discarding a pair of
  // valid destinations because a point between them happened to arrive first.
  function countSpaced(metres: number): number {
    const chosen: Pt[] = [];
    function search(start: number): number {
      let best = chosen.length;
      for (let i = start; i < arrivals.length; i++) {
        const point = arrivals[i];
        if (chosen.some((p) => Math.hypot(point.x - p.x, point.y - p.y) < metres * PX_PER_M))
          continue;
        chosen.push(point);
        best = Math.max(best, search(i + 1));
        chosen.pop();
      }
      return best;
    }
    return search(0);
  }
  let cleared = false;

  // Drag state — click → drag → release commits the goal pose.
  let dragging = false;
  let dragStart: Pt | null = null;
  let dragCurrent: Pt | null = null;
  let hover: Pt | null = null;
  let lastPlanInfo = "";

  // -- Hide the block editor for this stage.
  let editorEl: HTMLElement | null = null;

  function reset() {
    robot.x = START.x;
    robot.y = START.y;
    robot.theta = START.theta;
    particles.reset();
    trail.length = 0;
    goal = null;
    plan = [];
    pathIndex = 0;
    isFollowing = false;
    elapsed = 0;
    pubAcc = 0;
    bumpFlash = 0;
    dragging = false;
    dragStart = null;
    dragCurrent = null;
    hover = null;
    lastPlanInfo = "";
    arrivals.length = 0;
    spacedGoals = 0;
    expertGoals = 0;
    cleared = false;
    g.ghost.startRecording();
    g.setStatus(t("navigation.status.tip"), "");
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    if (editorEl) editorEl.style.display = "none"; // hide the block-editor panel

    g.canvas.style.cursor = "crosshair";
    g.canvas.addEventListener("mousedown", onMouseDown);
    g.canvas.addEventListener("mousemove", onMouseMove);
    g.canvas.addEventListener("mouseup", onMouseUp);
    g.canvas.addEventListener("mouseleave", onMouseLeave);

    reset();
  }

  function dispose() {
    g.canvas.style.cursor = "";
    g.canvas.removeEventListener("mousedown", onMouseDown);
    g.canvas.removeEventListener("mousemove", onMouseMove);
    g.canvas.removeEventListener("mouseup", onMouseUp);
    g.canvas.removeEventListener("mouseleave", onMouseLeave);
  }

  function canvasCoords(e: MouseEvent): Pt {
    const rect = g.canvas.getBoundingClientRect();
    const sx = g.canvas.width / rect.width;
    const sy = g.canvas.height / rect.height;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }

  function onMouseDown(e: MouseEvent) {
    if (cleared || e.button !== 0) return;
    const p = canvasCoords(e);
    if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return;
    dragging = true;
    hover = null;
    dragStart = p;
    dragCurrent = p;
  }

  function onMouseMove(e: MouseEvent) {
    if (dragging) dragCurrent = canvasCoords(e);
    else hover = canvasCoords(e);
  }

  function goalHeading(start: Pt, end: Pt): number {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    return Math.hypot(dx, dy) > 4 ? Math.atan2(dy, dx) : 0;
  }

  function onMouseUp(e: MouseEvent) {
    if (!dragging || !dragStart) {
      dragging = false;
      return;
    }
    const end = canvasCoords(e);
    dragging = false;
    const yaw = goalHeading(dragStart, end);
    sendGoal({ x: dragStart.x, y: dragStart.y, theta: yaw });
    dragStart = null;
    dragCurrent = null;
  }

  function onMouseLeave() {
    dragging = false;
    hover = null;
    dragStart = null;
    dragCurrent = null;
  }

  function sendGoal(gp: GoalPose) {
    // 1) Reject goals that fall on blocked cells.
    const goalCell = ptToCell(gp);
    if (isCellBlocked(goalCell.col, goalCell.row)) {
      g.setStatus(t("navigation.status.bad_goal"), "var(--danger)");
      g.sfx.bump();
      return;
    }
    goal = gp;
    g.publish(
      TOPIC_GOAL,
      `geometry_msgs/msg/PoseStamped pose:(x=${(gp.x / PX_PER_M).toFixed(2)} y=${(gp.y / PX_PER_M).toFixed(2)} yaw=${gp.theta.toFixed(2)})`,
    );

    // 2) Compute the plan via A*.
    const startCell = ptToCell({ x: robot.x, y: robot.y });
    const cells = astar(startCell, goalCell);
    if (!cells.length) {
      plan = [];
      isFollowing = false;
      g.setStatus(t("navigation.status.plan_fail"), "var(--danger)");
      g.sfx.bump();
      return;
    }
    plan = simplifyPath(cells.map(cellToPt));
    // Anchor the start of the plan to the current pose for smoother
    // initial tracking.
    plan[0] = { x: robot.x, y: robot.y };
    if (plan.length === 1 && (gp.x !== robot.x || gp.y !== robot.y)) {
      plan.push({ x: gp.x, y: gp.y });
    }
    // Replace the last waypoint with the exact goal so the robot stops
    // precisely on it.
    plan[plan.length - 1] = { x: gp.x, y: gp.y };
    pathIndex = 0;
    trail.length = 0;

    g.publish(
      TOPIC_PLAN,
      `nav_msgs/msg/Path waypoints:${plan.length} length:${pathLength(plan).toFixed(0)}px`,
    );
    lastPlanInfo = `plan: ${plan.length} pts, ${(pathLength(plan) / PX_PER_M).toFixed(2)} m`;
    // A goal already satisfied by the current pose can stop a previous
    // command, but must not add another achievement without any motion.
    if (
      Math.hypot(gp.x - robot.x, gp.y - robot.y) < REACH_TOL &&
      Math.abs(yawError(gp.theta, robot.theta)) < YAW_TOL
    ) {
      isFollowing = false;
      g.publish(TOPIC_CMD, fmtCanvasTwist(0, 0));
      g.setStatus(t("navigation.status.already_reached"), "");
      return;
    }
    isFollowing = true;
    g.setStatus(t("navigation.status.navigating", { info: lastPlanInfo }), "var(--ok)");
    particles.burst(gp.x, gp.y, "#087764", 16, 180);
    g.sfx.click();
  }

  // -- Grid conversion.
  function ptToCell(p: Pt): Cell {
    return { col: Math.floor(p.x / CELL), row: Math.floor(p.y / CELL) };
  }
  function cellToPt(c: Cell): Pt {
    return { x: c.col * CELL + CELL / 2, y: c.row * CELL + CELL / 2 };
  }
  function isCellBlocked(col: number, row: number): boolean {
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return true;
    const cx = col * CELL + CELL / 2;
    const cy = row * CELL + CELL / 2;
    if (cx < ROBOT_R || cx > W - ROBOT_R || cy < ROBOT_R || cy > H - ROBOT_R) return true;
    for (const w of walls) {
      const wx = Math.max(w.x, Math.min(cx, w.x + w.w));
      const wy = Math.max(w.y, Math.min(cy, w.y + w.h));
      const dx = cx - wx,
        dy = cy - wy;
      if (dx * dx + dy * dy < INFLATION * INFLATION) return true;
    }
    return false;
  }

  // -- A* (8-connected).
  function astar(start: Cell, goal: Cell): Cell[] {
    interface Node {
      col: number;
      row: number;
      g: number;
      f: number;
      parent?: Node;
    }
    const startNode: Node = { col: start.col, row: start.row, g: 0, f: heuristic(start, goal) };
    const open: Node[] = [startNode];
    const inOpen = new Map<string, Node>();
    const closed = new Set<string>();
    inOpen.set(`${start.col},${start.row}`, startNode);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ];

    let safety = 8000;
    while (open.length && safety-- > 0) {
      // Pop the lowest-f node — array is small enough for a linear scan.
      let bestI = 0;
      for (let i = 1; i < open.length; i++) if (open[i].f < open[bestI].f) bestI = i;
      const cur = open.splice(bestI, 1)[0];
      const ckey = `${cur.col},${cur.row}`;
      inOpen.delete(ckey);
      closed.add(ckey);

      if (cur.col === goal.col && cur.row === goal.row) {
        const path: Cell[] = [];
        let n: Node | undefined = cur;
        while (n) {
          path.unshift({ col: n.col, row: n.row });
          n = n.parent;
        }
        return path;
      }

      for (const [dc, dr] of dirs) {
        const nc = cur.col + dc,
          nr = cur.row + dr;
        const nkey = `${nc},${nr}`;
        if (closed.has(nkey)) continue;
        if (isCellBlocked(nc, nr)) continue;
        // For diagonal moves, both adjacent 4-neighbors must be free
        // (no corner cutting).
        if (dc !== 0 && dr !== 0) {
          if (isCellBlocked(cur.col + dc, cur.row) && isCellBlocked(cur.col, cur.row + dr))
            continue;
        }
        const stepCost = dc !== 0 && dr !== 0 ? 1.414 : 1;
        const ng = cur.g + stepCost;
        const ex = inOpen.get(nkey);
        if (ex && ex.g <= ng) continue;
        const nf = ng + heuristic({ col: nc, row: nr }, goal);
        const node: Node = { col: nc, row: nr, g: ng, f: nf, parent: cur };
        if (ex) {
          ex.g = ng;
          ex.f = nf;
          ex.parent = cur;
        } else {
          open.push(node);
          inOpen.set(nkey, node);
        }
      }
    }
    return [];
  }

  function heuristic(a: Cell, b: Cell): number {
    const dx = a.col - b.col,
      dy = a.row - b.row;
    return Math.hypot(dx, dy);
  }

  // Simplify the path with line-of-sight checks (drop redundant waypoints).
  function simplifyPath(pts: Pt[]): Pt[] {
    if (pts.length <= 2) return pts.slice();
    const out: Pt[] = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !lineOfSight(pts[i], pts[j])) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }
  function lineOfSight(a: Pt, b: Pt): boolean {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL / 2));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const c = ptToCell({ x, y });
      if (isCellBlocked(c.col, c.row)) return false;
    }
    return true;
  }
  function pathLength(p: Pt[]): number {
    let L = 0;
    for (let i = 1; i < p.length; i++) L += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
    return L;
  }

  // ── lookahead heading-error controller
  function yawError(target: number, current: number): number {
    return Math.atan2(Math.sin(target - current), Math.cos(target - current));
  }

  function followStep(): { v: number; w: number; done: boolean } {
    if (!plan.length || !goal) return { v: 0, w: 0, done: false };
    const last = plan[plan.length - 1];
    const goalDist = Math.hypot(last.x - robot.x, last.y - robot.y);
    if (goalDist < REACH_TOL) {
      // Reached the goal — now align yaw to the goal heading.
      const yawErr = yawError(goal.theta, robot.theta);
      if (Math.abs(yawErr) < YAW_TOL) return { v: 0, w: 0, done: true };
      const w = Math.max(-MAX_ANG, Math.min(MAX_ANG, yawErr * KW));
      return { v: 0, w, done: false };
    }

    // Find the closest projection on the segment, then aim lookahead
    // ahead of it.
    const closest = closestPointOnPath(robot, plan, pathIndex);
    pathIndex = closest.seg;
    const target = advanceAlongPath(plan, closest.seg, closest.t, LOOKAHEAD);
    const dx = target.x - robot.x;
    const dy = target.y - robot.y;
    const desired = Math.atan2(dy, dx);
    let err = desired - robot.theta;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;

    // Forward speed decays smoothly via cos(err); only fully stop and
    // turn-in-place when |err| > 90°.
    let v = 0;
    if (Math.abs(err) < Math.PI / 2) {
      // Slow down based on angle error and goal distance to dampen
      // late-stage overshoot.
      const turnScale = Math.max(0.15, Math.cos(err));
      const goalScale = Math.min(1, Math.max(0.25, goalDist / (LOOKAHEAD * 1.2)));
      v = MAX_LIN * turnScale * goalScale;
    }
    const w = Math.max(-MAX_ANG, Math.min(MAX_ANG, err * KW));
    return { v, w, done: false };
  }

  function closestPointOnPath(pos: Pt, path: Pt[], startSeg: number): ClosestOnPath {
    let best: ClosestOnPath = {
      seg: Math.max(0, Math.min(path.length - 2, startSeg)),
      t: 0,
      pt: path[Math.max(0, Math.min(path.length - 2, startSeg))],
      dist: Infinity,
    };
    for (let i = Math.max(0, startSeg); i < path.length - 1; i++) {
      const a = path[i],
        b = path[i + 1];
      const vx = b.x - a.x,
        vy = b.y - a.y;
      const wx = pos.x - a.x,
        wy = pos.y - a.y;
      const vv = vx * vx + vy * vy;
      const t = vv > 1e-6 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / vv)) : 0;
      const px = a.x + vx * t,
        py = a.y + vy * t;
      const d = Math.hypot(pos.x - px, pos.y - py);
      if (d < best.dist) best = { seg: i, t, pt: { x: px, y: py }, dist: d };
    }
    return best;
  }

  function advanceAlongPath(path: Pt[], seg: number, t: number, distance: number): Pt {
    let i = Math.max(0, Math.min(path.length - 2, seg));
    const a0 = path[i],
      b0 = path[i + 1];
    const sx = a0.x + (b0.x - a0.x) * t;
    const sy = a0.y + (b0.y - a0.y) * t;
    let cur = { x: sx, y: sy };
    let remain = Math.max(0, distance);
    while (i < path.length - 1) {
      const end = path[i + 1];
      const segLen = Math.hypot(end.x - cur.x, end.y - cur.y);
      if (segLen > remain) {
        const r = remain / segLen;
        return { x: cur.x + (end.x - cur.x) * r, y: cur.y + (end.y - cur.y) * r };
      }
      remain -= segLen;
      i++;
      cur = { x: path[i].x, y: path[i].y };
    }
    return path[path.length - 1];
  }

  function canMoveTo(x: number, y: number): boolean {
    if (x < ROBOT_R || x > W - ROBOT_R) return false;
    if (y < ROBOT_R || y > H - ROBOT_R) return false;
    for (const wall of walls) {
      const cx = Math.max(wall.x, Math.min(x, wall.x + wall.w));
      const cy = Math.max(wall.y, Math.min(y, wall.y + wall.h));
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < ROBOT_R * ROBOT_R) return false;
    }
    return true;
  }

  function update(dt: number) {
    particles.update(dt);
    if (cleared) return;
    elapsed += dt;
    if (bumpFlash > 0) bumpFlash = Math.max(0, bumpFlash - dt);

    if (!isFollowing) {
      g.setHud([
        `mode:    nav2 (waiting for goal)`,
        `goals: ${arrivals.length}/${NAV_GOAL_COUNT} · ≥${GOAL_SPACING_M}m: ${spacedGoals} · ≥${EXPERT_GOAL_SPACING_M}m: ${expertGoals}`,
        `pose:    ${formatPose(robot, { pxPerM: PX_PER_M })}`,
        `tip:     ${t("navigation.tip_hud")}`,
      ]);
      g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);
      return;
    }

    const r = followStep();
    if (r.done) {
      isFollowing = false;
      // Use the goal coordinates so tracking error cannot change the grade.
      if (goal) {
        arrivals.push({ x: goal.x, y: goal.y });
        spacedGoals = countSpaced(GOAL_SPACING_M);
        expertGoals = countSpaced(EXPERT_GOAL_SPACING_M);
      }
      particles.burst(robot.x, robot.y, COLORS.OK, 28);
      g.shake(0.3);
      g.sfx.deliver();
      g.publish(TOPIC_CMD, fmtCanvasTwist(0, 0));
      if (arrivals.length >= NAV_GOAL_COUNT && !cleared) {
        cleared = true;
        g.setStatus(t("navigation.status.cleared"), "var(--ok)");
        const stats =
          `Time      <b>${elapsed.toFixed(2)} s</b><br>` +
          `Goals     <b>${arrivals.length} / ${NAV_GOAL_COUNT}</b><br>` +
          `Locations ≥ ${GOAL_SPACING_M} m apart <b>${spacedGoals}</b><br>` +
          `Locations ≥ ${EXPERT_GOAL_SPACING_M} m apart <b>${expertGoals}</b>`;
        const stars = navigationStars(spacedGoals, expertGoals);
        const timeSeconds = elapsed;
        g.setTimeout(() => {
          g.sfx.clear();
          g.showClear(stars, stats, { timeSeconds });
        }, 700);
      } else {
        g.setStatus(
          t("navigation.status.reached_n", { n: arrivals.length, total: NAV_GOAL_COUNT }),
          "var(--ok)",
        );
      }
      return;
    }

    robot.theta += r.w * dt;
    const nx = robot.x + r.v * Math.cos(robot.theta) * dt;
    const ny = robot.y + r.v * Math.sin(robot.theta) * dt;
    if (canMoveTo(nx, ny)) {
      robot.x = nx;
      robot.y = ny;
    } else {
      // On collision reset; re-planning happens on the next click.
      bumpFlash = 1;
      g.shake(0.4);
      particles.burst(robot.x, robot.y, "#be2949", 20, 220);
      isFollowing = false;
      g.sfx.bump();
      g.setStatus(t("navigation.status.collision"), "var(--danger)");
      robot.x = START.x;
      robot.y = START.y;
      robot.theta = START.theta;
      trail.length = 0;
      plan = [];
      pathIndex = 0;
      goal = null;
      return;
    }

    trailAcc += dt;
    if (trailAcc > 0.04) {
      trailAcc = 0;
      trail.push({ x: robot.x, y: robot.y });
      if (trail.length > 400) trail.shift();
    }

    pubAcc += dt;
    if (pubAcc > 1 / 10) {
      pubAcc = 0;
      g.publish(TOPIC_CMD, fmtCanvasTwist(r.v / PX_PER_M, r.w));
    }

    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    g.setHud([
      `mode:        navigating`,
      `goal:        x=${goal!.x.toFixed(0)}px y=${goal!.y.toFixed(0)}px yaw=${goal!.theta.toFixed(2)}`,
      `${lastPlanInfo}`,
      `cmd_vel:     ${formatTwist({ v: r.v, w: rosAngularFromCanvas(r.w) }, { pxPerM: PX_PER_M })}`,
      `pose:        ${formatPose(robot, { pxPerM: PX_PER_M })}`,
    ]);
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);

    // Walls.
    for (const wall of walls) {
      c.fillStyle = stageColor("rgba(170, 188, 212, 0.75)");
      c.strokeStyle = themeColor("#586a82", "rgba(164, 181, 205, 0.5)");
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(wall.x, wall.y, wall.w, wall.h, 4);
      c.fill();
      c.stroke();
    }

    // Start marker.
    c.save();
    c.strokeStyle = themeColor("#075f93", "rgba(125, 211, 252, 0.45)");
    c.lineWidth = 1.5;
    c.setLineDash([4, 4]);
    c.beginPath();
    c.arc(START.x, START.y, 18, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = theme.accent;
    c.font = "700 11px ui-monospace, monospace";
    c.textAlign = "center";
    c.fillText("START", START.x, START.y - 24);
    c.restore();

    // Plan (polyline + waypoints).
    if (plan.length > 1) {
      c.save();
      c.strokeStyle = stageColor("rgba(7, 95, 147, 0.85)");
      c.lineWidth = 2;
      c.setLineDash([8, 5]);
      c.beginPath();
      c.moveTo(plan[0].x, plan[0].y);
      for (let i = 1; i < plan.length; i++) c.lineTo(plan[i].x, plan[i].y);
      c.stroke();
      c.setLineDash([]);
      // Waypoint.
      c.fillStyle = stageColor("#075f93");
      for (const p of plan) {
        c.beginPath();
        c.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    const hint = drawGoalHistory(c);

    // Goal arrow during drag (preview).
    if (dragging && dragStart && dragCurrent) {
      const cell = ptToCell(dragStart);
      drawGoalArrow(
        c,
        dragStart.x,
        dragStart.y,
        goalHeading(dragStart, dragCurrent),
        isCellBlocked(cell.col, cell.row) ? "#be2949" : "rgba(8, 119, 100, 0.85)",
      );
    }

    // Committed goal arrow.
    if (goal) {
      drawGoalArrow(c, goal.x, goal.y, goal.theta, "#087764");
    }

    // Trail.
    for (let i = 1; i < trail.length; i++) {
      const a = i / trail.length;
      c.strokeStyle = withA(theme.accent2, getTheme() === "light" ? 0.45 + a * 0.45 : a * 0.65);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(trail[i - 1].x, trail[i - 1].y);
      c.lineTo(trail[i].x, trail[i].y);
      c.stroke();
    }

    particles.draw(c);

    g.ghost.draw(c, elapsed, elapsed);

    c.save();
    c.translate(robot.x, robot.y);
    c.rotate(robot.theta);
    drawRobotBody(c, bumpFlash, elapsed);
    drawRobotLabel(c);
    c.restore();

    if (goal) {
      drawZone(c, { x: goal.x, y: goal.y, r: REACH_TOL + 4 }, "#087764", "GOAL", elapsed);
    }

    drawTimer(c, elapsed, g.getBestTime());
    drawHint(c, hint);
  }

  function drawGoalHistory(c: CanvasRenderingContext2D): string {
    if (cleared) return t("navigation.status.cleared");
    c.save();
    c.font = "700 14px ui-monospace, monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    arrivals.forEach((p, i) => {
      c.beginPath();
      c.arc(p.x, p.y, 11, 0, Math.PI * 2);
      c.fillStyle = theme.accent;
      c.fill();
      c.fillStyle = theme.onAccent;
      c.fillText(String(i + 1), p.x, p.y);
    });
    c.restore();
    // Only the press location is a destination. Moving while held sets its heading.
    const point = dragStart ?? hover ?? (isFollowing ? goal : null);
    if (point) {
      const cell = ptToCell(point);
      if (isCellBlocked(cell.col, cell.row)) return t("navigation.status.bad_goal");
    }
    if (!arrivals.length && !dragStart && isFollowing)
      return tx(
        "自動走行中。向きがそろうまで待とう。新しい目的地を送ると経路が変わります。",
        "Driving automatically. Wait for the robot to face the arrow. Sending another goal replaces this route.",
      );
    if (!arrivals.length)
      return dragStart
        ? tx(
            "押した場所が目的地。矢印で向きを決めて離すと送信。キー操作はEsc、🎮 はBで取消。",
            "The press sets the goal. Aim the arrow, then release to send. Keyboard Esc / 🎮 B cancels.",
          )
        : t("navigation.hint");
    const action = dragStart
      ? tx(" · 離して送信", " · Release to send")
      : isFollowing
        ? tx(" · 自動走行中", " · Driving")
        : "";
    const range = EXPERT_GOAL_SPACING_M;
    if (expertGoals < arrivals.length)
      return (
        tx(
          `到達点の間隔が${range}m未満です。${NAV_GOAL_COUNT}回でクリア。★3に再挑戦するにはリセット。`,
          `Two goals are less than ${range} m apart. Reach ${NAV_GOAL_COUNT} to finish, or reset to try for ★3.`,
        ) + action
      );
    if (!point)
      return t("navigation.status.reached_n", { n: arrivals.length, total: NAV_GOAL_COUNT });
    const distance = (p: Pt) => Math.hypot(point.x - p.x, point.y - p.y);
    const nearest = arrivals.reduce((a, b) => (distance(a) <= distance(b) ? a : b));
    const px = distance(nearest);
    const fits = px >= range * PX_PER_M;
    c.save();
    c.strokeStyle = fits ? theme.ok : theme.warn;
    c.lineWidth = 2;
    c.setLineDash([5, 5]);
    c.beginPath();
    c.moveTo(nearest.x, nearest.y);
    c.lineTo(point.x, point.y);
    c.stroke();
    c.restore();
    // Truncate so a gap just below the threshold cannot appear to qualify.
    const metres = (Math.floor((px * 100) / PX_PER_M) / 100).toFixed(2);
    const guidance = fits
      ? tx("★3の間隔を満たします", "Spacing OK for ★3")
      : tx(`★3には${range}m以上離そう`, `Leave at least ${range} m for ★3`);
    return (
      tx(
        `最も近い到達点まで${metres}m · ${guidance}`,
        `Nearest previous goal: ${metres} m · ${guidance}`,
      ) + action
    );
  }

  function drawGoalArrow(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    yaw: number,
    color: string,
  ) {
    c.save();
    c.translate(x, y);
    c.rotate(yaw);
    // Shaft.
    c.strokeStyle = stageColor(color);
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(28, 0);
    c.stroke();
    // Arrowhead.
    c.fillStyle = stageColor(color);
    c.beginPath();
    c.moveTo(28, 0);
    c.lineTo(20, -6);
    c.lineTo(20, 6);
    c.closePath();
    c.fill();
    // Center dot.
    c.beginPath();
    c.arc(0, 0, 4, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  return {
    id: "navigation",
    name: "Navigation",
    lesson: "Path planning and following",
    lessonCmd: "ros2 topic echo /plan",
    ros2: {
      title: tx(
        "Navigation — Goalを送り、A*の経路を追従する",
        "Navigation — send a goal and follow an A* path",
      ),
      summary:
        "RViz2の2D Nav Goalと同様に、地図上でGoalを指定します。" +
        "PoseStampedを/goal_poseへpublishすると、Global Plannerが/plan（nav_msgs/msg/Path）を計算し、" +
        "Local Controller（ここでは先読み点への向きの誤差を使う簡易経路追従）が/cmd_velを出力します。" +
        "このステージは、Nav2でGoalの指定から自動走行までが行われる仕組みを単純化したものです。",
      msgTypes: ["geometry_msgs/msg/PoseStamped", "nav_msgs/msg/Path", "geometry_msgs/msg/Twist"],
      cli: ["ros2 topic echo /goal_pose", "ros2 topic echo /plan", "ros2 topic echo /cmd_vel"],
      python: `# Example for an already configured and localized Nav2 system.
import rclpy
from nav2_simple_commander.robot_navigator import BasicNavigator
from geometry_msgs.msg import PoseStamped

rclpy.init()
nav = BasicNavigator()
nav.waitUntilNav2Active()

goal = PoseStamped()
goal.header.frame_id = 'map'
goal.header.stamp = nav.get_clock().now().to_msg()
goal.pose.position.x = 2.0
goal.pose.position.y = 1.0
goal.pose.orientation.w = 1.0

nav.goToPose(goal)
while not nav.isTaskComplete():
    feedback = nav.getFeedback()
    if feedback is not None:
        print(f'distance remaining: {feedback.distance_remaining:.2f} m')
result = nav.getResult()
nav.destroy_node()
rclpy.shutdown()`,
      realWorld: tx(
        "実機のNav2では、地図・自己位置・Costmap・各種Serverを正しく構成すると、RVizからGoalを送れます。PlannerにはNavFn、ControllerにはDWBやRegulated Pure PursuitなどのPluginを選べます。このステージは、A*と簡略化した経路追従を組み合わせた一例です。",
        "On a physical robot, Nav2 can accept RViz goals after the map, localization, costmaps, and servers are configured. Plugins may include NavFn for planning and DWB or Regulated Pure Pursuit for control. This stage models one simplified configuration using A* and path following.",
      ),
      state: {
        nodes: ["/goal_input", "/nav2_planner", "/nav2_controller", "/robot_node"],
        topics: [
          {
            name: TOPIC_GOAL,
            type: "geometry_msgs/msg/PoseStamped",
            pub: ["/goal_input"],
            sub: ["/nav2_planner"],
          },
          {
            name: TOPIC_PLAN,
            type: "nav_msgs/msg/Path",
            pub: ["/nav2_planner"],
            sub: ["/nav2_controller"],
          },
          {
            name: TOPIC_CMD,
            type: "geometry_msgs/msg/Twist",
            pub: ["/nav2_controller"],
            sub: ["/robot_node"],
          },
        ],
      },
    },
    init,
    update,
    draw,
    reset,
    dispose,
  };
}

export default defineStage({
  mode: "lesson",
  order: 12,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "行き先を決めると、経路を探す処理と走行を制御する処理が働きます。",
        en: "Choose a destination, then watch planning and motion control work together.",
      },
      steps: [
        {
          icon: "goal",
          title: {
            ja: "位置と向きを指定",
            en: "Choose a goal pose",
          },
          text: {
            ja: "空いている場所からドラッグし、向きを決めます。",
            en: "Drag from a free location to set the goal heading.",
          },
        },
        {
          icon: "map",
          title: {
            ja: "壁を避ける経路を探す",
            en: "Plan around walls",
          },
          text: {
            ja: "A*で地図上の通れる経路を求めます。",
            en: "A* searches the map for a traversable path.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "経路をたどって到着",
            en: "Follow and orient",
          },
          text: {
            ja: "経路を追従し、最後に指定の向きへ回転します。",
            en: "Follow the path, then turn to the requested heading.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "行き先を決め、経路計画と走行を見比べる",
      en: "Set a goal and watch the robot navigate",
    },
    learn: {
      ja: "壁を避ける道を探す「経路計画」と、その道に沿って動かす「走行制御」を観察します。到着後に向きを合わせるところまでが、1つの目標です。",
      en: "Observe path planning around walls and motion control along that path. Reaching the requested heading after arrival is part of each goal.",
    },
    goal: {
      ja: "移動または回転が必要な目標を5回達成しましょう。現在と同じ位置・向きの目標は加算されません。",
      en: "Complete five goals that require movement or rotation. Repeating the current position and heading does not add a goal.",
    },
    first: {
      ja: "地図の空いている場所をマウスか指で押し、向かせたい方向へドラッグして離します。経路が表示され、ロボットが自動で走り始めます。",
      en: "Press a free location on the map with a mouse or finger, drag toward the desired heading, and release. A path appears and the robot starts following it.",
    },
    details: {
      ja: "この教材は、A*（A-star search）による経路計画と、経路の少し先を目指す走行制御を簡略化して示します。ROS 2のNav2そのものは実行しません。経路を/plan、速度指令を/cmd_velとして教材内に表示します。実機では地図や自己位置の誤差、動く障害物なども考慮します。キーボードは矢印で位置を決め、Enter／Spaceを押しながら矢印で向きを指定し、離して送信します。ゲームパッドは左スティック／十字キーで位置、Aを押しながら向きを決めて離します。向きの指定中はEsc／Bで取り消せます。",
      en: "This lesson simplifies A* path planning and a controller that steers toward a point ahead on the path. It does not run ROS 2 Nav2 itself. Paths appear as /plan and velocity commands as /cmd_vel inside the simulation. Real navigation must also account for map errors, localization errors, and moving obstacles. With a keyboard, use arrows to position the cursor, hold Enter/Space while choosing the heading, then release to send. With a gamepad, position with the left stick/D-pad, hold A to choose the heading, then release. Esc/B cancels while choosing the heading.",
    },
  },
  strings: {
    ja: {
      hint: "空いた場所を押してドラッグ。矢印キーで移動＋Enter / Space長押し、🎮 左スティック＋A長押しでも指定。",
      "status.bad_goal": "× ゴールが障害物 / 範囲外です。別の場所を指定",
      "status.collision": "衝突 — START へリセット",
      "status.navigating": "navigating — {info}",
      "status.plan_fail": "× plan 失敗 (障害物に囲まれている?)",
      "status.reached": "Goal reached. 次のゴールを指定",
      "status.already_reached":
        "この位置と向きには到達済みです。別の位置か向きを指定しましょう（加算なし）",
      "status.reached_n": "Goal reached ({n}/{total}) — 次のゴールを指定",
      "status.cleared": "5 ゴール達成 — クリア",
      "status.tip": "ドラッグ、矢印＋Enter、左スティック＋AでGoalの位置と向きを指定（Rでリセット）",
      tip_hud: "位置・向きを指定してGoal送信 — 移動／回転が必要な5ゴールでクリア",
    },
    en: {
      hint: "Drag from an open spot. Or use arrows and hold Enter/Space. 🎮 Left stick and hold A.",
      "status.bad_goal": "× Goal is in an obstacle or out of bounds. Choose another position",
      "status.collision": "Collision — reset to START",
      "status.navigating": "navigating — {info}",
      "status.plan_fail": "× plan failed (surrounded by obstacles?)",
      "status.reached": "Goal reached. Set the next goal",
      "status.already_reached":
        "This position and heading are already reached. Choose a different position or heading (no added goal)",
      "status.reached_n": "Goal reached ({n}/{total}) — set the next goal",
      "status.cleared": "5 goals completed — stage clear",
      "status.tip": "Set goal pose: drag, arrows + Enter, or left stick + A (R to reset)",
      tip_hud: "Send a position and heading — clear after 5 goals requiring motion",
    },
  },
  build: makeNav2Goal,
});
