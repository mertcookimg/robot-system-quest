// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// L1–L3 share a six-metre course and the same wiring gesture. In L2 only
// the new service needs connecting. The velocity topic stays in place.
import type { GameContext } from "../types";
import { theme, withA } from "../core/theme";
import { tx } from "../i18n";
import { commandProgress, packetOpacity } from "../learning/velocity_stream";
import { revealCanvasControls } from "./canvas_readout";
import { canvasInteractionRadius } from "./canvas_touch";
import { clearBackground, drawRobotBody } from "./draw";
import { readStageGamepads } from "./stage_gamepads";

export const START_X = 100;
export const GOAL_X = 700;
export const TRACK_Y = 410;
export const PX_PER_M = 100;
const PORT_X = [330, 470];
const PORT_Y = 170;
const TOPIC_Y = 85;

type Endpoint = { node: string; channel: string; type: string };
export const VELOCITY_PORTS: [Endpoint, Endpoint] = [
  { node: "command_node", channel: "/cmd_vel", type: "geometry_msgs/msg/Twist" },
  { node: "robot_node", channel: "/cmd_vel", type: "geometry_msgs/msg/Twist" },
];
type Flow = {
  label?: string;
  reverse?: boolean;
  progress: number;
};
type Display = {
  commandAge?: number;
  driving?: boolean;
  roles: [string, string];
  step?: string;
  activeNode?: 0 | 1;
  flow?: Flow;
  progress?: number;
  robotX: number;
  elapsed: number;
};
type ChoicePrompt = {
  options: readonly string[];
  incorrect?: number;
  select: (index: number) => void;
};

export class CommunicationBuilder {
  private g!: GameContext;
  private reducedMotion?: MediaQueryList;
  private selected: number | null = null;
  private dragging = false;
  private pressedX = 0;
  private readout!: HTMLElement;
  private headline!: HTMLElement;
  private detail!: HTMLElement;
  private controls!: HTMLElement;
  private prompt!: HTMLElement;
  private button!: HTMLButtonElement;
  private choices?: HTMLDivElement;
  private choiceIndex = 0;
  private cursor = { x: 0, y: 0 };
  private focus = 0;
  private keysActive = false;
  private confirmHeld = false;
  private cancelHeld = false;
  private directionHeld = 0;
  private change!: () => void;
  private confirm?: () => void;
  connected = false;
  locked = false;

  constructor(
    private readonly kind: "Topic" | "Service" | "Action",
    private readonly ports: [Endpoint, Endpoint],
  ) {}

  get selecting() {
    return this.selected !== null;
  }

  get animatePackets() {
    return !this.reducedMotion?.matches;
  }

  init(g: GameContext, change: () => void, confirm?: () => void) {
    this.g = g;
    this.reducedMotion = g.canvas.ownerDocument?.defaultView?.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    );
    this.change = change;
    this.confirm = confirm;
    // Keep the exchange and the next step readable even when the canvas scales down.
    this.readout = document.createElement("div");
    this.readout.className = "builder-readout";
    this.headline = document.createElement("strong");
    this.detail = document.createElement("span");
    this.readout.append(this.headline, this.detail);
    this.controls = document.createElement("div");
    this.controls.className = "builder-controls";
    this.prompt = document.createElement("p");
    this.prompt.setAttribute("role", "status");
    this.controls.append(this.prompt);
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "builder-action";
    this.button.onclick = () => this.confirm?.();
    this.button.onkeydown = (event) => {
      if (event.repeat && event.key === "Enter") event.preventDefault();
    };
    g.overlay.replaceChildren(this.readout, this.controls);
    g.canvas.addEventListener("mousedown", this.down);
    g.canvas.addEventListener("mousemove", this.move);
    g.canvas.addEventListener("mouseup", this.up);
    g.canvas.addEventListener("mouseleave", this.leave);
  }
  dispose() {
    if (!this.g) return;
    this.confirm = undefined;
    this.clearChoices();
    this.button.onclick = null;
    this.readout.remove();
    this.controls.remove();
    const { canvas } = this.g;
    canvas.removeEventListener("mousedown", this.down);
    canvas.removeEventListener("mousemove", this.move);
    canvas.removeEventListener("mouseup", this.up);
    canvas.removeEventListener("mouseleave", this.leave);
  }
  reset() {
    this.selected = null;
    this.dragging = false;
    this.connected = this.locked = this.keysActive = this.confirmHeld = this.cancelHeld = false;
    this.focus = this.directionHeld = 0;
    this.cursor = { x: 0, y: 0 };
  }

  show(headline: string, detail: string, prompt: string, action?: string | ChoicePrompt) {
    if (this.headline.textContent !== headline) this.headline.textContent = headline;
    if (this.detail.textContent !== detail) this.detail.textContent = detail;
    if (this.prompt.textContent !== prompt) {
      this.prompt.textContent = prompt;
      this.g.setStatus(prompt);
    }
    if (typeof action === "object") {
      this.button.remove();
      this.showChoices(action, prompt);
      return;
    }
    this.clearChoices();
    if (action) {
      this.button.textContent = action;
      if (!this.button.parentNode) {
        this.controls.append(this.button);
        this.revealControls();
      }
    } else this.button.remove();
  }

  private clearChoices() {
    if (!this.choices) return;
    this.choices.remove();
    this.choices = undefined;
    this.choiceIndex = 0;
  }

  private showChoices(question: ChoicePrompt, prompt: string) {
    // Update labels in place on language changes so keyboard focus stays put.
    if (this.choices && this.choices.childElementCount !== question.options.length)
      this.clearChoices();
    if (!this.choices) {
      this.choices = document.createElement("div");
      this.choices.className = "builder-choices";
      this.choices.setAttribute("role", "group");
      for (const index of question.options.keys()) {
        const button = document.createElement("button");
        button.className = "builder-choice";
        button.type = "button";
        button.onfocus = () => {
          this.choiceIndex = index;
        };
        this.choices.append(button);
      }
      this.controls.append(this.choices);
    }
    this.choices.setAttribute("aria-label", prompt);
    this.choices.querySelectorAll("button").forEach((choice, index) => {
      choice.textContent = question.options[index];
      choice.onclick = () => {
        if (choice.parentNode !== this.choices) return;
        this.choiceIndex = index;
        question.select(index);
      };
      choice.classList.toggle("is-incorrect", index === question.incorrect);
    });
    this.revealControls();
  }

  private currentChoice() {
    return this.choices?.children[this.choiceIndex] as HTMLButtonElement | undefined;
  }

  private revealControls() {
    const wrap = this.g.canvas.closest<HTMLElement>(".canvas-wrap");
    if (wrap) revealCanvasControls(wrap);
  }

  showPorts(task: string) {
    const service = this.kind === "Service";
    // Either endpoint can be picked first. Keep both lines short enough to fit
    // between the nodes and the track when the canvas shrinks on a phone.
    const target =
      this.selected === 0
        ? tx("右の丸で接続 →", "Connect to the right circle →")
        : tx("← 左の丸で接続", "← Connect to the left circle");
    this.show(
      this.selecting
        ? target
        : service
          ? tx("下の丸を順に押すかドラッグ", "Tap the lower circles or drag")
          : tx("左右の丸を順に押すかドラッグ", "Tap both circles or drag"),
      tx("← → で選択、Enter で決定", "← → to move · Enter to select"),
      this.selecting
        ? service
          ? tx(
              "上の青い線はL1のTopicです。下の線で距離を聞きます。",
              "The blue line is the topic from L1. Use the lower link to ask for distance.",
            )
          : tx("左右の四角が2つのNodeです。", "Each box represents one node.")
        : task,
    );
  }

  private hit() {
    const { x, y } = this.cursor;
    // An enlarged touch target must not cross into the existing topic.
    if (this.kind === "Service" && y < (PORT_Y + TOPIC_Y) / 2) return -1;
    // On narrow touch screens the two enlarged hit areas can overlap.
    const nearest = x < 400 ? 0 : 1;
    const r = canvasInteractionRadius(this.g.canvas, 28, 28);
    return Math.hypot(PORT_X[nearest] - x, PORT_Y - y) <= r ? nearest : -1;
  }

  private move = (event: MouseEvent) => {
    const canvas = this.g.canvas;
    const rect = canvas.getBoundingClientRect();
    this.keysActive = false;
    this.cursor = {
      x: ((event.clientX - rect.left) * canvas.width) / rect.width,
      y: ((event.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  private down = (event: MouseEvent) => {
    if (this.locked) return;
    this.move(event);
    this.pressedX = this.cursor.x;
    if (this.connected) {
      if (
        this.cursor.x > PORT_X[0] &&
        this.cursor.x < PORT_X[1] &&
        Math.abs(this.cursor.y - PORT_Y) < canvasInteractionRadius(this.g.canvas, 16, 24)
      )
        this.disconnect();
      return;
    }
    this.dragging = true;
    const hit = this.hit();
    if (hit >= 0) this.pick(hit);
    else if (this.selecting) this.cancel();
  };

  private up = (event: MouseEvent) => {
    this.dragging = false;
    if (this.locked || this.selected === null) return;
    this.move(event);
    const start = PORT_X[this.selected];
    const other = 1 - this.selected;
    const progress = (this.cursor.x - this.pressedX) / (PORT_X[other] - start);
    if (
      this.hit() === other ||
      (progress >= 0.42 &&
        (this.kind !== "Service" || this.cursor.y >= (PORT_Y + TOPIC_Y) / 2) &&
        Math.abs(this.cursor.y - PORT_Y) <= canvasInteractionRadius(this.g.canvas, 48, 32))
    )
      this.pick(other);
  };

  private leave = () => {
    // Touch browsers may send mouseleave after a completed tap. Keep that
    // selection for the opposite port, but cancel a drag interrupted mid-gesture.
    if (this.dragging) this.cancel();
    this.dragging = false;
    if (this.selected !== null) this.cursor = { x: PORT_X[this.selected], y: PORT_Y };
  };

  private pick(index: number) {
    if (this.connected || index === this.selected) return;
    this.focus = index;
    if (this.selected === null) {
      this.selected = index;
    } else {
      const [from, to] = this.ports;
      this.selected = null;
      if (from.channel !== to.channel || from.type !== to.type) {
        this.g.sfx.bump();
        this.g.setStatus(tx("名前と型を確認しよう。", "Check the name and type."), "var(--warn)");
        return;
      }
      this.connected = true;
    }
    this.g.sfx.click();
    this.change();
    if (this.connected && !this.button.parentNode) this.revealControls();
  }

  private cancel = () => {
    if (!this.selecting) return;
    this.selected = null;
    this.change();
  };
  private disconnect() {
    if (!this.connected || this.locked) return;
    this.connected = false;
    this.g.sfx.click();
    this.change();
  }

  poll() {
    const pad = readStageGamepads().find((p) => p?.connected);
    const { keys } = this.g;
    const confirm = keys.has("enter") || !!pad?.buttons[0]?.pressed;
    const cancel = keys.has("backspace") || !!pad?.buttons[1]?.pressed;
    const axisX = pad?.axes[0] ?? 0,
      axisY = pad?.axes[1] ?? 0;
    const prev =
      keys.has("arrowleft") ||
      keys.has("arrowup") ||
      pad?.buttons[14]?.pressed ||
      pad?.buttons[12]?.pressed ||
      axisX < -0.4 ||
      axisY < -0.4;
    const next =
      keys.has("arrowright") ||
      keys.has("arrowdown") ||
      pad?.buttons[15]?.pressed ||
      pad?.buttons[13]?.pressed ||
      axisX > 0.4 ||
      axisY > 0.4;
    const direction = prev ? -1 : next ? 1 : 0;
    if (this.choices && direction && direction !== this.directionHeld) {
      const count = this.choices.childElementCount;
      this.choiceIndex = (this.choiceIndex + direction + count) % count;
      this.currentChoice()?.focus({ preventScroll: true });
      this.g.sfx.click();
    } else if (!this.locked && direction && direction !== this.directionHeld) {
      this.keysActive = true;
      this.focus = 1 - this.focus;
      this.g.sfx.click();
    }
    if (confirm && !this.confirmHeld) {
      this.keysActive = true;
      if (this.choices) this.currentChoice()?.click();
      else if (this.connected) this.confirm?.();
      else if (!this.locked) this.pick(this.focus);
    }
    if (cancel && !this.cancelHeld && !this.locked) {
      if (this.selecting) this.cancel();
      else this.disconnect();
    }
    this.directionHeld = direction;
    this.confirmHeld = confirm;
    this.cancelHeld = cancel;
  }

  draw(display: Display) {
    const c = this.g.ctx;
    const { robotX, elapsed, flow } = display;
    const service = this.kind === "Service";
    const color = service ? theme.warn : this.kind === "Action" ? theme.accent2 : theme.accent;
    const velocity = commandProgress(display.commandAge ?? Infinity);
    clearBackground(c);
    c.save();
    c.lineJoin = c.lineCap = "round";
    c.textBaseline = "middle";
    c.textAlign = "center";
    const text = (
      s: string,
      x: number,
      y: number,
      px: number,
      ink: string,
      max: number,
      mono = false,
    ) => {
      c.font = `bold ${px}px ${mono ? "ui-monospace, monospace" : "system-ui, sans-serif"}`;
      c.fillStyle = ink;
      c.fillText(s, x, y, max);
    };
    const box = (x: number, y: number, w: number, h: number, bg: string, border: string) => {
      c.beginPath();
      c.roundRect(x, y, w, h, 12);
      c.fillStyle = bg;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = border;
      c.stroke();
    };
    const line = (x: number, y: number, x2: number, y2: number, ink: string, width: number) => {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x2, y2);
      c.strokeStyle = ink;
      c.lineWidth = width;
      c.stroke();
    };
    const dot = (x: number, y: number, r: number, ink: string) => {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = ink;
      c.fill();
    };

    const compact = (this.g.canvas.clientWidth || 800) < 530;
    const packet = (progress: number, y: number, ink: string, reverse = false) => {
      const x = 400 + (reverse ? -1 : 1) * (Math.min(1, progress) - 0.5) * 104;
      if (this.kind === "Action") {
        dot(x, y, 11, theme.canvasBg);
        dot(x, y, 8, ink);
      } else if (this.animatePackets) {
        // Leave the wire and its arrow intact as the message passes.
        dot(x, y, 8, withA(ink, packetOpacity(progress)));
      }
    };
    const arrow = (x: number, y: number, ink: string, reverse = false) => {
      const tail = x + (reverse ? 10 : -10);
      line(tail, y - 8, x, y, ink, 4);
      line(tail, y + 8, x, y, ink, 4);
    };

    if (service) {
      // The same two nodes own both pairs of endpoints. The upper line is
      // present even when idle. Only the lower row has interactive ports.
      const topicInk = theme.accent;
      line(292, TOPIC_Y, 508, TOPIC_Y, topicInk, 3);
      arrow(493, TOPIC_Y, topicInk);
      text("Topic", 400, 57, compact ? 27 : 23, topicInk, 192);
      text(VELOCITY_PORTS[0].channel, 400, 110, compact ? 26 : 22, topicInk, 196, true);
      if (velocity !== undefined) packet(velocity, TOPIC_Y, theme.accent);
      text("Service", 400, 141, compact ? 27 : 23, color, 196);
      text(this.ports[0].channel, 400, 199, compact ? 25 : 21, color, 198, true);
      line(292, PORT_Y, PORT_X[0], PORT_Y, color, 3);
      line(PORT_X[1], PORT_Y, 508, PORT_Y, color, 3);
      if (this.connected) {
        for (let x = 340; x < 460; x += 18) line(x, PORT_Y, x + 9, PORT_Y, color, 3);
      }
    } else {
      c.textAlign = "left";
      text(this.kind, 40, 37, 29, color, 116);
      text(this.ports[0].channel, 179, 37, 29, theme.fg, 342, true);
      c.textAlign = "center";
      const badge = this.connected ? tx("接続済み", "Connected") : tx("未接続", "Not linked");
      const ink = this.connected ? theme.ok : theme.fgMid;
      box(545, 14, 215, 46, withA(ink, 0.07), withA(ink, 0.55));
      text(badge, 652, 37, compact ? 26 : 22, ink, 196);
      if (this.connected)
        line(330, PORT_Y, 470, PORT_Y, this.kind === "Topic" ? color : theme.line, 4);
    }

    if (this.connected && this.kind === "Topic") {
      arrow(445, PORT_Y, color);
      text(tx("速度", "Velocity"), 400, 130, 21, color, 123);
      if (velocity !== undefined) packet(velocity, PORT_Y, color);
    } else if (this.connected && flow) {
      const ink = flow.reverse && !service ? theme.accent : color;
      arrow(flow.reverse ? 355 : 445, PORT_Y, ink, flow.reverse);
      packet(flow.progress, PORT_Y, ink, flow.reverse);
      if (flow.label) text(flow.label, 400, 130, 21, ink, 123);
    } else if (this.selected !== null) {
      const x = this.keysActive ? PORT_X[this.focus] : this.cursor.x;
      const y = this.keysActive ? PORT_Y : this.cursor.y;
      line(PORT_X[this.selected], PORT_Y, x, y, color, 3);
    }

    this.ports.forEach((p, i) => {
      if (service) {
        const x = i === 0 ? 24 : 508;
        const cx = x + 134;
        const active = display.activeNode === i;
        box(x, 10, 268, 207, theme.canvasPanel, theme.line);
        c.textAlign = "left";
        text("Node", x + 10, 32, 19, theme.fgMid, 49);
        text("/" + p.node, x + 69, 32, 23, theme.fg, 190, true);
        c.textAlign = "center";
        box(
          x + 5,
          53,
          258,
          68,
          withA(theme.accent, 0.055),
          withA(theme.accent, display.driving ? 0.85 : 0.4),
        );
        text(i === 0 ? "Publisher" : "Subscriber", cx, 74, compact ? 26 : 22, theme.accent, 241);
        text(
          i === 0 ? tx("速度を送る", "Send speed") : tx("速度を受け取る", "Receive speed"),
          cx,
          101,
          compact ? 23 : 19,
          theme.fg,
          242,
        );
        box(x + 5, 129, 258, 82, withA(color, 0.055), withA(color, active ? 0.85 : 0.4));
        text(i === 0 ? "Client" : "Server", cx, 153, compact ? 27 : 23, color, 232);
        text(display.roles[i], cx, 186, compact ? 25 : 20, theme.fg, 232);
      } else {
        const x = i === 0 ? 50 : 470;
        const cx = x + 140;
        box(x, 74, 280, 136, withA(color, 0.045), withA(color, 0.48));
        text("Node", cx, 97, compact ? 26 : 20, theme.fgMid, 240);
        text("/" + p.node, cx, 132, compact ? 29 : 26, theme.fg, 254, true);
        text(display.roles[i], cx, 177, compact ? 25 : 20, color, 231);
      }
      const portX = PORT_X[i];
      const focused = !this.connected && (this.keysActive ? i === this.focus : i === this.hit());
      const r = focused || compact ? 16 : 13;
      if (!this.connected && (this.selected === i || focused))
        dot(portX, PORT_Y, r + 7, withA(color, 0.35));
      if (!this.connected && this.keysActive && focused) {
        dot(portX, PORT_Y, r + 5, theme.fg);
        dot(portX, PORT_Y, r + 3, theme.canvasBg);
      }
      dot(portX, PORT_Y, r, color);
      if (i === 1) dot(portX, PORT_Y, r - 4, theme.canvasBg);
    });
    box(40, 345, 720, 130, theme.canvasPanel, theme.lineSoft);
    if (display.step) {
      box(58, 351, 215, 30, withA(color, 0.08), withA(color, 0.4));
      text(display.step, 166, 366, compact ? 24 : 20, color, 197);
    }
    if (display.progress !== undefined) {
      const pct = Math.floor(display.progress * 100);
      line(64, 370, 230, 370, theme.lineSoft, 10);
      line(64, 370, 64 + 166 * display.progress, 370, color, 10);
      text(pct + "%", 275, 370, 19, theme.fg, 70);
    }
    line(START_X, TRACK_Y, GOAL_X, TRACK_Y, theme.lineSoft, 4);
    for (let x = START_X; x < GOAL_X; x += PX_PER_M)
      line(x, TRACK_Y - 5, x, TRACK_Y + 5, theme.line, 2);
    if (robotX > START_X)
      line(START_X, TRACK_Y, robotX, TRACK_Y, service ? theme.accent : color, 4);
    dot(GOAL_X, TRACK_Y, 29, theme.ok);
    dot(GOAL_X, TRACK_Y, 26, theme.canvasPanel);
    text("GOAL", GOAL_X, 366, 21, theme.ok, 100, true);
    if (this.kind === "Action") {
      c.translate(robotX, TRACK_Y);
      c.scale(1.8, 1.8);
      drawRobotBody(c, 0, elapsed);
    } else {
      // Align the pixel art to whole pixels and keep it still between commands.
      c.translate(Math.round(robotX), TRACK_Y);
      c.scale(2, 2);
      drawRobotBody(c);
    }
    c.restore();
  }
}
