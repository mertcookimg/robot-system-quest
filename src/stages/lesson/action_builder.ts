// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { stageColor } from "../../lib/stage_colors";
import { drawWrappedText } from "../../lib/canvas_text";

// action: Action Builder — basics of the ROS 2 Action interface.
// The client sends a Goal, the server processes it over a long period
// while emitting periodic Feedback, then returns a final Result.
// Compared to Service: long-running, streams progress, and cancellable.
import { W, type Stage, type GameContext } from "../../types";
import { theme, themeColor, withA } from "../../core/theme";

import { defineStage } from "../../core/stage_def";
import { drawHint, drawRobotBody, drawRobotLabel, COLORS, clearBackground } from "../../lib/draw";
import { Particles } from "../../lib/particles";
import { canvasInteractionRadius } from "../../lib/canvas_touch";
import { readStageGamepads } from "../../lib/stage_gamepads";
import { t, tx } from "../../i18n";

interface Port {
  id: string;
  nodeId: string;
  kind: "in" | "out";
  topic: string;
  msgType: string;
  offX: number;
  offY: number;
}
interface NodeCard {
  id: string;
  name: string;
  desc: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface WireData {
  fromPortId: string;
  toPortId: string;
  valid: boolean;
  errorReason?: string;
}

const NODES: NodeCard[] = [
  { id: "client", name: "nav_client", desc: "", x: 50, y: 80, w: 280, h: 140 },
  { id: "server", name: "nav_server", desc: "", x: 470, y: 80, w: 280, h: 140 },
];

const PORTS: Port[] = [
  {
    id: "c_act",
    nodeId: "client",
    kind: "out",
    topic: "/navigate_to_pose",
    msgType: "nav2_msgs/action/NavigateToPose",
    offX: 280,
    offY: 90,
  },
  {
    id: "s_act",
    nodeId: "server",
    kind: "in",
    topic: "/navigate_to_pose",
    msgType: "nav2_msgs/action/NavigateToPose",
    offX: 0,
    offY: 90,
  },
];

const REQUIRED: { from: string; to: string }[] = [{ from: "c_act", to: "s_act" }];

const TYPE_COLORS: Record<string, string> = {
  "nav2_msgs/action/NavigateToPose": "#6d42b5",
};

const ROBOT_START_X = 100;
const ROBOT_GOAL_X = 700;
const ROBOT_Y = 410;

export function makeAction(): Stage {
  let g!: GameContext;
  const wires: WireData[] = [];
  const particles = new Particles();
  let dragFrom: Port | null = null;
  let mouseX = 0,
    mouseY = 0;
  let robotX = ROBOT_START_X;
  let elapsed = 0;
  let pubAcc = 0;
  let cleared = false;
  let allValid = false;

  // Pad / keyboard navigation.
  let focusedPortIdx = 0;
  const inpPrev = { left: false, right: false, up: false, down: false, a: false, b: false };
  let lastMouseAt = 0;
  let lastPadAt = 0;

  let onMouseDown: ((e: MouseEvent) => void) | null = null;
  let onMouseMove: ((e: MouseEvent) => void) | null = null;
  let onMouseUp: ((e: MouseEvent) => void) | null = null;
  let onMouseLeave: (() => void) | null = null;

  function portAbsPos(p: Port) {
    const node = NODES.find((n) => n.id === p.nodeId)!;
    return { x: node.x + p.offX, y: node.y + p.offY };
  }
  function portAt(x: number, y: number): Port | null {
    const hitRadius = canvasInteractionRadius(g.canvas, 28, 28);
    for (const p of PORTS) {
      const pos = portAbsPos(p);
      const dx = x - pos.x,
        dy = y - pos.y;
      if (dx * dx + dy * dy < hitRadius * hitRadius) return p;
    }
    return null;
  }
  function wireAt(x: number, y: number): number {
    const hitRadius = canvasInteractionRadius(g.canvas, 16, 24);
    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      const p1 = portAbsPos(PORTS.find((p) => p.id === w.fromPortId)!);
      const p2 = portAbsPos(PORTS.find((p) => p.id === w.toPortId)!);
      for (let t = 0.1; t <= 0.9; t += 0.1) {
        const cpx = (p1.x + p2.x) / 2;
        const xi = bezierAt(p1.x, cpx, cpx, p2.x, t);
        const yi = bezierAt(p1.y, p1.y, p2.y, p2.y, t);
        const dx = x - xi,
          dy = y - yi;
        if (dx * dx + dy * dy < hitRadius * hitRadius) return i;
      }
    }
    return -1;
  }
  function snapTarget(from: Port, x: number, y: number): Port | null {
    const maxSideways = canvasInteractionRadius(g.canvas, 48, 32);
    for (const target of PORTS) {
      if (target.kind === from.kind) continue;
      const a = portAbsPos(from);
      const b = portAbsPos(target);
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const lengthSq = vx * vx + vy * vy;
      const progress = ((x - a.x) * vx + (y - a.y) * vy) / lengthSq;
      const sideways = Math.abs((x - a.x) * vy - (y - a.y) * vx) / Math.sqrt(lengthSq);
      if (progress >= 0.42 && sideways <= maxSideways) return target;
    }
    return null;
  }
  function checkAllValid(): boolean {
    return REQUIRED.every((req) =>
      wires.some((w) => w.fromPortId === req.from && w.toPortId === req.to && w.valid),
    );
  }
  function canvasCoords(e: MouseEvent) {
    const rect = g.canvas.getBoundingClientRect();
    const sx = g.canvas.width / rect.width;
    const sy = g.canvas.height / rect.height;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }

  function init(ctx: GameContext) {
    g = ctx;
    reset();
    onMouseDown = (e) => {
      if (cleared) return;
      const { x, y } = canvasCoords(e);
      const p = portAt(x, y);
      if (p) {
        if (dragFrom && dragFrom.id !== p.id) tryConnect(p);
        else if (!dragFrom) selectPort(p);
        return;
      }
      if (dragFrom) {
        cancelSelection();
        return;
      }
      const wIdx = wireAt(x, y);
      if (wIdx >= 0) {
        wires.splice(wIdx, 1);
        g.sfx.click();
      }
    };
    onMouseMove = (e) => {
      const { x, y } = canvasCoords(e);
      mouseX = x;
      mouseY = y;
      lastMouseAt = performance.now();
    };
    onMouseUp = (e) => {
      if (!dragFrom) return;
      const { x, y } = canvasCoords(e);
      const p = portAt(x, y);
      if (p && p.id !== dragFrom.id) tryConnect(p);
      else {
        const target = snapTarget(dragFrom, x, y);
        if (target) tryConnect(target);
      }
    };
    onMouseLeave = () => cancelSelection();
    g.canvas.addEventListener("mousedown", onMouseDown);
    g.canvas.addEventListener("mousemove", onMouseMove);
    g.canvas.addEventListener("mouseup", onMouseUp);
    g.canvas.addEventListener("mouseleave", onMouseLeave);
  }

  function dispose() {
    if (onMouseDown) g.canvas.removeEventListener("mousedown", onMouseDown);
    if (onMouseMove) g.canvas.removeEventListener("mousemove", onMouseMove);
    if (onMouseUp) g.canvas.removeEventListener("mouseup", onMouseUp);
    if (onMouseLeave) g.canvas.removeEventListener("mouseleave", onMouseLeave);
    onMouseDown = onMouseMove = onMouseUp = onMouseLeave = null;
  }

  function reset() {
    wires.length = 0;
    particles.reset();
    dragFrom = null;
    robotX = ROBOT_START_X;
    elapsed = 0;
    pubAcc = 0;
    cleared = false;
    allValid = false;
    focusedPortIdx = 0;
    inpPrev.left = inpPrev.right = inpPrev.up = inpPrev.down = inpPrev.a = inpPrev.b = false;
    lastMouseAt = 0;
    lastPadAt = 0;
    g.ghost.startRecording();
    g.setStatus(t("puzzle.status.connect"), "");
  }

  function selectPort(port: Port) {
    dragFrom = port;
    g.sfx.click();
    g.setStatus(t("action_builder.status.select_other"), "var(--accent)");
  }

  function cancelSelection() {
    if (!dragFrom) return;
    dragFrom = null;
    g.setStatus(t("puzzle.status.connect"), "");
  }

  function tryConnect(otherPort: Port) {
    if (!dragFrom || otherPort.id === dragFrom.id) return;
    if (otherPort.kind === dragFrom.kind) {
      selectPort(otherPort);
      return;
    }
    const fromPort = dragFrom.kind === "out" ? dragFrom : otherPort;
    const toPort = dragFrom.kind === "in" ? dragFrom : otherPort;
    if (wires.some((w) => w.fromPortId === fromPort.id && w.toPortId === toPort.id)) {
      dragFrom = null;
      return;
    }
    const valid = fromPort.msgType === toPort.msgType && fromPort.topic === toPort.topic;
    let errorReason: string | undefined;
    if (!valid) {
      if (fromPort.msgType !== toPort.msgType) errorReason = "ACTION TYPE MISMATCH";
      else errorReason = "ACTION NAME MISMATCH";
    }
    wires.push({ fromPortId: fromPort.id, toPortId: toPort.id, valid, errorReason });
    g.sfx.click();
    if (valid) g.shake(0.1);
    else g.sfx.bump();
    dragFrom = null;
  }

  function pollPuzzleNav() {
    const pads = readStageGamepads();
    let pad: Gamepad | null = null;
    for (const p of pads) {
      if (p) {
        pad = p;
        break;
      }
    }
    const STICK_DEAD = 0.4;
    const ax = pad?.axes[0] ?? 0;
    const ay = pad?.axes[1] ?? 0;
    const inp = {
      left: (pad?.buttons[14]?.pressed ?? false) || ax < -STICK_DEAD || g.keys.has("arrowleft"),
      right: (pad?.buttons[15]?.pressed ?? false) || ax > STICK_DEAD || g.keys.has("arrowright"),
      up: (pad?.buttons[12]?.pressed ?? false) || ay < -STICK_DEAD || g.keys.has("arrowup"),
      down: (pad?.buttons[13]?.pressed ?? false) || ay > STICK_DEAD || g.keys.has("arrowdown"),
      a: (pad?.buttons[0]?.pressed ?? false) || g.keys.has("enter"),
      b: (pad?.buttons[1]?.pressed ?? false) || g.keys.has("backspace"),
    };
    const edge = {
      left: inp.left && !inpPrev.left,
      right: inp.right && !inpPrev.right,
      up: inp.up && !inpPrev.up,
      down: inp.down && !inpPrev.down,
      a: inp.a && !inpPrev.a,
      b: inp.b && !inpPrev.b,
    };
    inpPrev.left = inp.left;
    inpPrev.right = inp.right;
    inpPrev.up = inp.up;
    inpPrev.down = inp.down;
    inpPrev.a = inp.a;
    inpPrev.b = inp.b;
    if (edge.left || edge.right || edge.up || edge.down || edge.a || edge.b) {
      lastPadAt = performance.now();
    }
    if (edge.left || edge.up) {
      focusedPortIdx = (focusedPortIdx - 1 + PORTS.length) % PORTS.length;
      g.sfx.click();
    }
    if (edge.right || edge.down) {
      focusedPortIdx = (focusedPortIdx + 1) % PORTS.length;
      g.sfx.click();
    }
    if (edge.a) {
      const fp = PORTS[focusedPortIdx];
      if (!dragFrom) selectPort(fp);
      else if (dragFrom.id !== fp.id) tryConnect(fp);
    }
    if (edge.b) {
      if (dragFrom) {
        cancelSelection();
        g.sfx.click();
      } else {
        const fp = PORTS[focusedPortIdx];
        const idx = wires.findIndex((w) => w.fromPortId === fp.id || w.toPortId === fp.id);
        if (idx >= 0) {
          wires.splice(idx, 1);
          g.sfx.click();
        }
      }
    }
  }
  function isPadMode(): boolean {
    return lastPadAt > lastMouseAt;
  }

  function publishActionEvent(event: string, detail: Record<string, string | number> = {}) {
    const data = JSON.stringify({ action: "/navigate_to_pose", event, ...detail });
    g.publish("/action_builder/events", `std_msgs/msg/String data: ${JSON.stringify(data)}`);
  }

  function update(dt: number) {
    particles.update(dt);
    if (cleared) return;
    elapsed += dt;
    pollPuzzleNav();

    const valid = checkAllValid();
    if (valid && !allValid) {
      publishActionEvent("goal_accepted");
      g.shake(0.3);
      particles.burst(400, 280, "#6d42b5", 24);
      g.setStatus(t("action_builder.status.success"), "var(--ok)");
    } else if (!valid && allValid) {
      g.setStatus(t("action_builder.status.incomplete"), "var(--warn)");
    }
    allValid = valid;

    if (allValid) {
      // The action runs over time. This simulation emits periodic feedback
      // while the robot moves toward the goal.
      robotX += 70 * dt;
      pubAcc += dt;
      if (pubAcc > 0.3) {
        pubAcc = 0;
        const progress = (robotX - ROBOT_START_X) / (ROBOT_GOAL_X - ROBOT_START_X);
        publishActionEvent("feedback", {
          distance_remaining: Number((Math.max(0, 1 - progress) * 6).toFixed(2)),
        });
      }
      if (robotX >= ROBOT_GOAL_X) {
        cleared = true;
        publishActionEvent("result", { error_code: 0, status: "SUCCEEDED" });
        particles.burst(ROBOT_GOAL_X, ROBOT_Y, "#6d42b5", 36);
        g.shake(0.4);
        const stars = elapsed < 25 ? 3 : elapsed < 50 ? 2 : 1;
        const stats =
          `Time   <b>${elapsed.toFixed(2)} s</b><br>` +
          `result <b>error_code: 0</b><br>` +
          `goal status <b>SUCCEEDED</b>`;
        const timeSeconds = elapsed;
        g.setTimeout(() => {
          g.sfx.clear();
          g.showClear(stars, stats, { timeSeconds });
        }, 350);
      }
    }

    g.setHud([
      `mode:    action goal/feedback/result`,
      `wires:   ${wires.length}  (valid ${wires.filter((w) => w.valid).length})`,
      `progress: ${allValid ? `${Math.floor(((robotX - ROBOT_START_X) / (ROBOT_GOAL_X - ROBOT_START_X)) * 100)}%` : "—"}`,
      `tip:     ${t("action_builder.tip_hud")}`,
    ]);
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);

    c.fillStyle = stageColor("#6d42b5");
    c.font = "700 18px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText(t("action_builder.title"), 40, 32);
    c.fillStyle = stageColor("#425570");
    c.font = "12px ui-monospace, monospace";
    c.fillText(t("action_builder.subtitle"), 40, 52);

    c.strokeStyle = stageColor("rgba(170, 188, 212,0.7)");
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(40, 290);
    c.lineTo(W - 40, 290);
    c.stroke();

    for (const w of wires) {
      const p1 = portAbsPos(PORTS.find((p) => p.id === w.fromPortId)!);
      const p2 = portAbsPos(PORTS.find((p) => p.id === w.toPortId)!);
      drawWire(c, p1.x, p1.y, p2.x, p2.y, w);
    }
    if (dragFrom) {
      const p1 = portAbsPos(dragFrom);
      let endX = mouseX,
        endY = mouseY;
      if (isPadMode()) {
        const focused = PORTS[focusedPortIdx];
        if (focused && focused.id !== dragFrom.id) {
          const fpos = portAbsPos(focused);
          endX = fpos.x;
          endY = fpos.y;
        }
      }
      drawWire(c, p1.x, p1.y, endX, endY, null);
    }
    for (const node of NODES) drawNode(c, node);
    for (const p of PORTS) drawPort(c, p);

    c.fillStyle = theme.canvasPanel;
    c.fillRect(40, 320, W - 80, 160);
    c.strokeStyle = stageColor("rgba(170, 188, 212,0.7)");
    c.strokeRect(40, 320, W - 80, 160);
    c.fillStyle = stageColor("#425570");
    c.font = "12px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText(t("action_builder.sim_label"), 50, 340);

    // Progress bar.
    if (allValid) {
      const progress = Math.min(1, (robotX - ROBOT_START_X) / (ROBOT_GOAL_X - ROBOT_START_X));
      c.fillStyle = withA(theme.scrim, 0.85);
      c.fillRect(60, 360, 200, 18);
      c.strokeStyle = themeColor(theme.accent2, stageColor("rgba(109, 66, 181,0.5)"));
      c.strokeRect(60, 360, 200, 18);
      c.fillStyle = stageColor("#6d42b5");
      c.fillRect(60, 360, 200 * progress, 18);
      // Keep the percentage on a stable surface even before the fill reaches it.
      c.fillStyle = theme.fg;
      c.font = "700 12px ui-monospace, monospace";
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillText(`${Math.floor(progress * 100)}%`, 272, 369);
    }

    // GOAL
    c.fillStyle = stageColor("rgba(8, 119, 100, 0.15)");
    c.beginPath();
    c.arc(ROBOT_GOAL_X, ROBOT_Y, 30, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = COLORS.OK;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(ROBOT_GOAL_X, ROBOT_Y, 30, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = COLORS.OK;
    c.font = "700 13px ui-monospace, monospace";
    c.textAlign = "center";
    c.fillText("GOAL", ROBOT_GOAL_X, ROBOT_Y - 40);

    c.save();
    c.translate(robotX, ROBOT_Y);
    drawRobotBody(c, 0, elapsed);
    drawRobotLabel(c);
    c.restore();

    particles.draw(c);

    c.save();
    const badgeColor = allValid ? COLORS.OK : "#925b00";
    c.fillStyle = withA(theme.scrim, 0.85);
    c.fillRect(W - 240, 296, 200, 32);
    c.strokeStyle = stageColor(badgeColor);
    c.strokeRect(W - 240, 296, 200, 32);
    c.fillStyle = stageColor(badgeColor);
    c.font = "700 13px ui-monospace, monospace";
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText(allValid ? "✓ action connected" : "✗ no action link", W - 228, 312);
    c.restore();

    drawHint(c, t("action_builder.hint"));
  }

  function drawNode(c: CanvasRenderingContext2D, n: NodeCard) {
    c.save();
    c.fillStyle = stageColor("#e8eff7");
    c.strokeStyle = themeColor(theme.accent2, stageColor("rgba(109, 66, 181, 0.4)"));
    c.lineWidth = 1.5;
    c.beginPath();
    c.roundRect(n.x, n.y, n.w, n.h, 8);
    c.fill();
    c.stroke();
    c.fillStyle = themeColor(withA(theme.accent2, 0.06), stageColor("rgba(109, 66, 181, 0.18)"));
    c.fillRect(n.x + 1, n.y + 1, n.w - 2, 31);
    c.fillStyle = stageColor("#6d42b5");
    c.font = "700 16px ui-monospace, monospace";
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText(n.name, n.x + 14, n.y + 16);
    c.fillStyle = stageColor("#425570");
    c.font = "13px ui-monospace, monospace";
    drawWrappedText(c, t(`action_builder.node.${n.id}`), n.x + 14, n.y + 45, n.w - 28, 15);
    c.restore();
  }

  function drawPort(c: CanvasRenderingContext2D, p: Port) {
    const pos = portAbsPos(p);
    const isHover = portAt(mouseX, mouseY) === p;
    const isDrag = dragFrom === p;
    const isFocused = isPadMode() && PORTS[focusedPortIdx]?.id === p.id;
    const typeColor = TYPE_COLORS[p.msgType] || "#586a82";
    c.save();
    const baseRadius = canvasInteractionRadius(g.canvas, 9, 12);
    const r = isHover || isDrag || isFocused ? baseRadius + 3 : baseRadius;
    if (isHover || isDrag) {
      c.fillStyle = stageColor(typeColor + "55");
      c.beginPath();
      c.arc(pos.x, pos.y, r + 4, 0, Math.PI * 2);
      c.fill();
    }
    if (isFocused) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4);
      c.strokeStyle = stageColor("#925b00");
      c.lineWidth = 2.5;
      c.globalAlpha = 0.8 + 0.2 * pulse;
      c.beginPath();
      c.arc(pos.x, pos.y, r + 6, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }
    c.fillStyle = stageColor(typeColor);
    c.beginPath();
    c.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    c.fill();
    if (p.kind === "in") {
      c.fillStyle = stageColor("#e8eff7");
      c.beginPath();
      c.arc(pos.x, pos.y, r - 3, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = p.kind === "in" ? stageColor(typeColor) : theme.onAccent;
    c.font = "700 9px ui-monospace, monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(p.kind === "out" ? "▶" : "◀", pos.x, pos.y);

    c.textBaseline = "middle";
    if (p.kind === "out") {
      c.textAlign = "right";
      c.font = "700 15px ui-monospace, monospace";
      c.fillStyle = stageColor(typeColor);
      c.fillText(p.topic, pos.x - 18, pos.y - 9);
      c.fillStyle = stageColor("#586a82");
      c.font = "11px ui-monospace, monospace";
      c.fillText(p.msgType, pos.x - 18, pos.y + 11);
    } else {
      c.textAlign = "left";
      c.font = "700 15px ui-monospace, monospace";
      c.fillStyle = stageColor(typeColor);
      c.fillText(p.topic, pos.x + 18, pos.y - 9);
      c.fillStyle = stageColor("#586a82");
      c.font = "11px ui-monospace, monospace";
      c.fillText(p.msgType, pos.x + 18, pos.y + 11);
    }
    c.restore();
  }

  function drawWire(
    c: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    w: WireData | null,
  ) {
    const valid = w?.valid ?? true;
    const color = w === null ? "#425570" : valid ? COLORS.OK : COLORS.DANGER;
    c.save();
    c.strokeStyle = stageColor(color);
    c.lineWidth = 2.5;
    c.beginPath();
    const cpx = (x1 + x2) / 2;
    c.moveTo(x1, y1);
    c.bezierCurveTo(cpx, y1, cpx, y2, x2, y2);
    c.stroke();

    // Action: Goal (once) → optional Feedback during execution → Result (last).
    if (w && valid && allValid) {
      // Goal (first frame): when elapsed < 1.0 send a quick A → B pulse.
      if (elapsed < 1.0) {
        const t = Math.min(1, elapsed);
        const xi = bezierAt(x1, cpx, cpx, x2, t);
        const yi = bezierAt(y1, y1, y2, y2, t);
        c.fillStyle = stageColor("#08776466");
        c.beginPath();
        c.arc(xi, yi, 10, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = stageColor("#087764");
        c.beginPath();
        c.arc(xi, yi, 6, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = stageColor("#087764");
        c.font = "700 9px ui-monospace, monospace";
        c.textAlign = "center";
        c.fillText("GOAL", xi, yi - 14);
      } else {
        // Feedback: visualize this simulation's periodic B → A updates.
        for (let k = 0; k < 3; k++) {
          const phase = (elapsed * 0.7 + k * 0.33) % 1;
          const t = 1 - phase;
          const xi = bezierAt(x1, cpx, cpx, x2, t);
          const yi = bezierAt(y1, y1, y2, y2, t);
          c.fillStyle = stageColor("#925b00" + "66");
          c.beginPath();
          c.arc(xi, yi, 8, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = stageColor("#925b00");
          c.beginPath();
          c.arc(xi, yi, 4, 0, Math.PI * 2);
          c.fill();
        }
        // Label.
        c.fillStyle = stageColor("#925b00");
        c.font = "700 9px ui-monospace, monospace";
        c.textAlign = "center";
        c.fillText("FEEDBACK", (x1 + x2) / 2, (y1 + y2) / 2 - 16);
      }
    }
    if (w && !valid) {
      c.fillStyle = COLORS.DANGER;
      c.font = "700 10px ui-monospace, monospace";
      c.textAlign = "center";
      c.fillText(w.errorReason || "MISMATCH", (x1 + x2) / 2, (y1 + y2) / 2 - 6);
    }
    c.restore();
  }

  function bezierAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  }

  return {
    id: "action_builder",
    name: "Action Builder",
    learningHint() {
      if (cleared)
        return {
          ja: "処理が完了し、Result（結果）が返りました。実行中のFeedback（進捗）との違いを確かめましょう。",
          en: "The action finished and returned a Result. Compare this final result with Feedback received during execution.",
        };
      if (allValid)
        return {
          ja: "この教材では接続するとGoal（目標）を送り、実行中にFeedback（進捗）が届きます。Topic Monitorのイベントを観察してください。",
          en: "In this lesson, connecting sends a Goal and Feedback arrives during execution. Watch the events in Topic Monitor.",
        };
      if (dragFrom)
        return {
          ja: "片側の端子を選択しています。もう一方の対応する端子を選んで接続します。",
          en: "One endpoint is selected. Choose the matching endpoint on the other node to connect it.",
        };
      return {
        ja: "まずClientとServerの端子を接続します。この教材では、接続後に目標の送信と移動が始まります。",
        en: "First connect the Client and Server endpoints. In this lesson, connection starts the goal request and motion.",
      };
    },
    lesson: "Action Goal",
    lessonCmd: "ros2 action list",
    ros2: {
      title: tx(
        "Action — 長時間処理・進捗・キャンセル",
        "Action — long-running tasks + progress + cancellation",
      ),
      summary:
        "ROS 2のActionは、ナビゲーション・把持・移動など、完了まで時間のかかる処理に適した仕組みです。" +
        "ClientがGoalを送り、Serverが受け付けた場合に処理を実行します。実行中は必要に応じてFeedbackを返し、終了時にResultを返します。" +
        "Serviceと異なり、途中経過の通知とキャンセル要求を扱えます。" +
        "接続するにはAction名とAction型の両方が一致している必要があります。" +
        "この教材の/action_builder/eventsは進行状況を観察するための要約ログで、ROS 2内部のAction通信そのものではありません。",
      msgTypes: ["nav2_msgs/action/NavigateToPose", "std_msgs/msg/String"],
      cli: [
        "ros2 action list",
        "ros2 action info /navigate_to_pose",
        "ros2 topic echo /action_builder/events",
      ],
      state: {
        nodes: ["/nav_client", "/nav_server"],
        topics: [
          { name: "/action_builder/events", type: "std_msgs/msg/String", pub: ["/nav_server"] },
        ],
        actions: [
          {
            name: "/navigate_to_pose",
            type: "nav2_msgs/action/NavigateToPose",
            clients: ["/nav_client"],
            servers: ["/nav_server"],
          },
        ],
      },
      realWorld: tx(
        "Nav2やMoveIt 2では、完了まで時間のかかる処理にActionが使われます。Goalの受付、途中経過のFeedback、完了時のResult、キャンセル要求を扱える点がServiceとの大きな違いです。",
        "Nav2 and MoveIt 2 use Actions for tasks that take time to finish. Actions separate goal acceptance from the final result and support progress feedback and cancellation requests during execution.",
      ),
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
  order: 3,
  diagram: `
<svg viewBox="0 0 420 120" role="img" aria-label="action goal once, optional feedback during execution, result at the end">
  <defs>
    <marker id="ld-action-arrow-goal" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="light-dark(#087764, #5eead4)"/>
    </marker>
    <marker id="ld-action-arrow-fb" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="light-dark(#925b00, #fbbf24)"/>
    </marker>
    <marker id="ld-action-arrow-res" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="light-dark(#be2949, #fda4af)"/>
    </marker>
  </defs>
  <!-- client -->
  <rect x="8" y="14" width="138" height="92" rx="8" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#075f93, #7dd3fc)" stroke-width="1.5"/>
  <text x="77" y="36" text-anchor="middle" fill="light-dark(#075f93, #7dd3fc)" font-family="ui-monospace, monospace" font-size="12" font-weight="700">client</text>
  <text x="77" y="98" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="9">Action Client</text>
  <!-- server with progress bar working -->
  <rect x="274" y="14" width="138" height="92" rx="8" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#6d42b5, #c4b5fd)" stroke-width="1.5"/>
  <text x="343" y="36" text-anchor="middle" fill="light-dark(#6d42b5, #c4b5fd)" font-family="ui-monospace, monospace" font-size="12" font-weight="700">server</text>
  <rect x="290" y="50" width="106" height="10" rx="2" fill="light-dark(#f1f5fb, #131f35)" stroke="light-dark(#586a82, #627895)" stroke-width="1"/>
  <rect x="291" y="51" width="0" height="8" rx="1" fill="light-dark(#925b00, #fbbf24)">
    <animate attributeName="width" values="0;104;0" keyTimes="0;0.85;1" dur="3s" repeatCount="indefinite"/>
  </rect>
  <text x="343" y="76" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="9">working...</text>
  <text x="343" y="98" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="9">Action Server</text>
  <!-- Goal arrow + 1 dot -->
  <line x1="146" y1="32" x2="272" y2="32" stroke="light-dark(#087764, #5eead4)" stroke-width="2" marker-end="url(#ld-action-arrow-goal)"/>
  <text x="209" y="26" text-anchor="middle" fill="light-dark(#087764, #5eead4)" font-family="ui-monospace, monospace" font-size="11" font-weight="700">Goal (1 回)</text>
  <circle r="3" fill="light-dark(#087764, #5eead4)">
    <animateMotion dur="3s" repeatCount="indefinite" path="M 148 32 L 270 32"/>
  </circle>
  <!-- Feedback arrow + example periodic updates -->
  <line x1="272" y1="64" x2="146" y2="64" stroke="light-dark(#925b00, #fbbf24)" stroke-width="2" marker-end="url(#ld-action-arrow-fb)"/>
  <text x="209" y="58" text-anchor="middle" fill="light-dark(#925b00, #fbbf24)" font-family="ui-monospace, monospace" font-size="11" font-weight="700">Feedback (必要時)</text>
  <circle r="2.5" fill="light-dark(#925b00, #fbbf24)">
    <animateMotion dur="1.4s" repeatCount="indefinite" path="M 270 64 L 148 64"/>
  </circle>
  <circle r="2.5" fill="light-dark(#925b00, #fbbf24)" opacity="0.85">
    <animateMotion dur="1.4s" repeatCount="indefinite" begin="0.45s" path="M 270 64 L 148 64"/>
  </circle>
  <circle r="2.5" fill="light-dark(#925b00, #fbbf24)" opacity="0.7">
    <animateMotion dur="1.4s" repeatCount="indefinite" begin="0.9s" path="M 270 64 L 148 64"/>
  </circle>
  <!-- Result arrow + 1 dot at end -->
  <line x1="272" y1="92" x2="146" y2="92" stroke="light-dark(#be2949, #fda4af)" stroke-width="2" marker-end="url(#ld-action-arrow-res)"/>
  <text x="209" y="106" text-anchor="middle" fill="light-dark(#be2949, #fda4af)" font-family="ui-monospace, monospace" font-size="11" font-weight="700">Result (1 回)</text>
</svg>
`,
  lessonModal: {
    title: {
      ja: "Action — Goal・Feedback・Result",
      en: "Action — Goal / Feedback / Result",
    },
    learn: {
      ja: "目的地までの移動など、完了まで時間がかかる依頼にはActionが使えます。目標（Goal）を送り、必要に応じて実行中の途中経過（Feedback）、終わったときに結果（Result）を受け取ります。途中経過が届いたことと、処理が完了したことを区別して見ましょう。",
      en: "An Action can handle requests that take time, such as travelling to a destination. It sends a Goal, may report progress as Feedback, and returns a Result when finished. Distinguish receiving progress from completing the task.",
    },
    goal: {
      ja: "依頼するClientと、実行するServerを、同じAction名と型でつなぎます。目標を送り、途中経過を受け取り、最後に結果が返る流れを完成させましょう。",
      en: "Connect the requesting Client and executing Server with matching action names and types. Complete the flow from sending a goal through progress updates to receiving the final result.",
    },
    first: {
      ja: "左右のポートを順にタップするか、ポート間をドラッグします。この教材ではAction名と型が一致すると接続し、自動でGoalを送ります。",
      en: "Tap the two ports in turn or drag between them. In this lesson, matching action names and types form a connection and automatically send the goal.",
    },
    details: {
      ja: "実際のActionでは、ServerはGoalを受け付けるか拒否するかを判断します。受け付けた処理では、Feedbackの有無や頻度は実装によって異なります。終了時には結果のデータに加えて、成功・中断・キャンセルなどの状態（Goal Status）を扱います。途中でキャンセルを要求することもできますが、受け付けるかどうかはServerが判断します。",
      en: "In a real Action, the server decides whether to accept or reject a goal. For accepted work, whether and how often Feedback is sent depends on the implementation. Completion includes result data and a Goal Status such as succeeded, aborted or canceled. A client can request cancellation; the server decides whether to accept it.",
    },
  },
  strings: {
    ja: {
      hint: "左右のポートを順不同でタップ / 反対側へ半分ほどドラッグしても自動接続",
      "node.client": "Goal PoseをAction Serverへ送る",
      "node.server": "/navigate_to_poseで目標まで走行し、必要に応じて進捗を報告",
      sim_label: "ROBOT SIMULATION（この例ではAction実行中に定期的にFeedbackを送信）",
      "status.incomplete": "配線が不完全 — Action名と型を一致させてください",
      "status.success": "Action接続成立 — Goalを送信し、この例では定期的にFeedbackを受信",
      "status.select_other": "ポートを選択中 — 反対側のポートをタップ",
      subtitle: "長時間処理と任意の進捗報告。Serviceと異なりキャンセル要求が可能",
      tip_hud: "Action名とAction型が両方一致すると接続できます",
      title: "Action Builder — Goal送信 → Feedback → Result",
    },
    en: {
      hint: "Tap both ports in either order / drag about halfway to auto-connect",
      "node.client": "Sends a Goal pose to the action server",
      "node.server": "Navigates to the goal and may report progress",
      sim_label: "ROBOT SIMULATION  (this example emits periodic feedback)",
      "status.incomplete": "Graph incomplete — match action name and type",
      "status.success": "Action connected — goal sent; this example emits periodic feedback",
      "status.select_other": "Port selected — tap the port on the other side",
      subtitle:
        "Long-running tasks with progress. Cancellable, with intermediate updates (unlike Service)",
      tip_hud: "action name + action type must both match for the link to form",
      title: "Action Builder — Goal → Feedback → Result",
    },
  },
  build: makeAction,
});
