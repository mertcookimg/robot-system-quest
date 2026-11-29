// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getLang, onLangChange } from "../i18n";

interface Pose {
  x: number;
  y: number;
  theta: number;
}
export interface MotionCommand {
  kind: "straight" | "turn" | "curve" | "wait";
  linear: number;
  angular: number;
  target: "duration" | "distance" | "angle";
  value: number;
}
interface Result {
  command: MotionCommand;
  start: Pose;
  distance: number;
  angle: number;
  seconds: number;
}
interface Recording extends Result {
  last: Pose;
}

/** Records only the first completed block of a run. Pose is Canvas coordinates;
 * output is metres and ROS-positive (counter-clockwise) accumulated degrees.
 * This is a simulated observation, never a score or an estimate of mastery. */
export class MotionComparison {
  private active: Recording | null = null;
  private current: Result | null = null;
  private previous: Result | null = null;
  private note: "different" | "interrupted" | "edited" | null = null;
  private root: HTMLElement | null = null;
  private summary: HTMLElement | null = null;
  private button: HTMLButtonElement | null = null;
  private detail: HTMLElement | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly pxPerM: number) {}

  mount(): void {
    this.dispose();
    const parent =
      document.querySelector(".be-program-wrap") ??
      document.getElementById("be-program")?.parentElement;
    if (!parent) return;
    this.root = document.createElement("section");
    this.root.id = "motion-comparison";
    this.summary = document.createElement("p");
    this.summary.className = "motion-comparison-summary";
    this.summary.setAttribute("role", "status");
    this.button = document.createElement("button");
    this.button.id = "be-compare";
    this.button.type = "button";
    this.button.setAttribute("aria-expanded", "false");
    this.button.setAttribute("aria-controls", "motion-comparison-detail");
    this.detail = document.createElement("div");
    this.detail.id = "motion-comparison-detail";
    this.detail.hidden = true;
    this.button.addEventListener("click", () => {
      if (!this.detail || !this.button) return;
      this.detail.hidden = !this.detail.hidden;
      this.button.setAttribute("aria-expanded", String(!this.detail.hidden));
    });
    this.root.append(this.summary, this.button, this.detail);
    parent.append(this.root);
    this.unsubscribe = onLangChange(() => this.render());
    this.render();
  }

  begin(command: MotionCommand, pose: Pose): void {
    this.active = {
      command: { ...command },
      start: { ...pose },
      last: { ...pose },
      distance: 0,
      angle: 0,
      seconds: 0,
    };
    this.note = null;
    this.render();
  }

  observe(pose: Pose, dt: number): void {
    const sample = this.active;
    if (!sample || dt < 0 || !Number.isFinite(dt)) return;
    sample.distance += Math.hypot(pose.x - sample.last.x, pose.y - sample.last.y) / this.pxPerM;
    // Stage rotations are unwrapped, so multiple full turns remain observable.
    sample.angle -= ((pose.theta - sample.last.theta) * 180) / Math.PI;
    sample.seconds += dt;
    sample.last = { ...pose };
  }

  finish(): void {
    if (!this.active) return;
    const { last: _last, ...result } = this.active;
    this.active = null;
    const compatible =
      this.current &&
      this.current.command.kind === result.command.kind &&
      this.current.command.target === result.command.target &&
      Math.hypot(this.current.start.x - result.start.x, this.current.start.y - result.start.y) <
        1e-6 &&
      Math.abs(this.current.start.theta - result.start.theta) < 1e-6;
    this.previous = compatible ? this.current : null;
    this.note = this.current && !compatible ? "different" : null;
    this.current = result;
    this.render();
  }

  cancel(reason: "interrupted" | "edited" = "interrupted"): void {
    if (!this.active) return;
    this.active = null;
    this.note = reason;
    this.render();
  }

  clear(): void {
    this.active = this.current = this.previous = null;
    this.note = null;
    if (this.detail) this.detail.hidden = true;
    this.button?.setAttribute("aria-expanded", "false");
    this.render();
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.root?.remove();
    this.root = this.summary = this.detail = null;
    this.button = null;
    this.active = this.current = this.previous = null;
    this.note = null;
  }

  hint(): { ja: string; en: string } {
    if (this.active)
      return {
        ja: "先頭ブロックを実行中です。終わると、移動距離・旋回角・動作時間をプログラム欄の下で確認できます。",
        en: "The first block is running. When it finishes, its distance, turn and motion time appear below the program.",
      };
    if (this.note === "interrupted" || this.note === "edited")
      return {
        ja: "先頭ブロックが途中で止まったか、実行中に値が変わったため、その区間は記録していません。値を決めてからRUNで試し直せます。",
        en: "The first block was interrupted or edited while running, so that sample was not recorded. Set the values, then try RUN again.",
      };
    if (this.previous)
      return {
        ja: "「前回と比べる」で、変えた指令値と結果を並べて見られます。同じ開始姿勢で、値を1つずつ変えると違いを確かめやすくなります。",
        en: "Compare with previous shows the commands and results side by side. Keep the start pose the same and change one value at a time.",
      };
    if (this.current)
      return {
        ja: "先頭ブロックの結果を記録しました。同じ動作の値を1つ変えてRUNすると、前回の結果と比べられます。",
        en: "The first block's result is recorded. Change one value for the same motion and press RUN to compare the results.",
      };
    return {
      ja: "まず先頭ブロックの値を確認してRUN。どこまで進むか、どれだけ回るかを予想し、軌跡と結果を見比べてみましょう。",
      en: "Check the first block and press RUN. Predict how far it will move or turn, then compare your prediction with the path and result.",
    };
  }

  private render(): void {
    if (!this.root || !this.summary || !this.button || !this.detail) return;
    const ja = getLang() === "ja";
    const text = (jp: string, en: string) => (ja ? jp : en);
    this.root.setAttribute(
      "aria-label",
      text("先頭ブロックの実験結果", "First-block experiment results"),
    );
    const motion = this.current?.command.kind;
    const name =
      motion === "straight"
        ? text("直進", "straight move")
        : motion === "turn"
          ? text("旋回", "turn")
          : motion === "curve"
            ? text("曲線走行", "curved move")
            : text("待機", "wait");
    this.summary.textContent = this.current
      ? text(`先頭の${name}: `, `First ${name}: `) +
        `${this.current.distance.toFixed(2)} m / ${this.current.angle.toFixed(1)}° / ${this.current.seconds.toFixed(2)} s`
      : text(
          "先頭ブロックを実行すると、移動量と時間をここに記録します。",
          "Run the first block to record its motion and time here.",
        );
    this.button.textContent = text("前回と比べる", "Compare with previous");
    this.button.hidden = !this.previous;
    if (!this.previous) {
      this.detail.hidden = true;
      this.button.setAttribute("aria-expanded", "false");
    }
    this.detail.replaceChildren();
    if (this.current && this.previous) {
      const c = this.current;
      const p = this.previous;
      const target = c.command.target;
      const targetLabel =
        target === "duration"
          ? text("指令時間", "Command duration")
          : target === "distance"
            ? text("目標距離", "Target distance")
            : text("目標角度（大きさ）", "Target turn magnitude");
      const targetUnit = target === "duration" ? "s" : target === "distance" ? "m" : "°";
      const rows: Array<[string, number, number, string]> = [
        [
          text("並進速度（指令）", "Linear velocity command"),
          p.command.linear,
          c.command.linear,
          "m/s",
        ],
        [
          text("角速度（指令）", "Angular velocity command"),
          p.command.angular,
          c.command.angular,
          "rad/s",
        ],
        [targetLabel, p.command.value, c.command.value, targetUnit],
        [text("走行距離（結果）", "Travelled distance"), p.distance, c.distance, "m"],
        [text("旋回角（結果）", "Accumulated turn"), p.angle, c.angle, "°"],
        [text("動作時間（結果）", "Motion time"), p.seconds, c.seconds, "s"],
      ];
      const table = document.createElement("table");
      const caption = document.createElement("caption");
      caption.textContent = text(
        "同じ開始姿勢での先頭ブロック",
        "First block from the same start pose",
      );
      table.append(caption);
      table.insertAdjacentHTML(
        "beforeend",
        `<thead><tr><th scope="col">${text("項目", "Measure")}</th><th scope="col">${text("前回", "Previous")}</th><th scope="col">${text("今回", "Current")}</th></tr></thead>`,
      );
      const body = document.createElement("tbody");
      for (const [label, before, after, unit] of rows) {
        const row = document.createElement("tr");
        const heading = document.createElement("th");
        heading.scope = "row";
        heading.textContent = label;
        row.append(heading);
        for (const [value, changed] of [
          [before, false],
          [after, Math.abs(after - before) > 1e-6],
        ] as const) {
          const cell = document.createElement("td");
          cell.textContent = `${value.toFixed(2)} ${unit}`;
          if (changed) cell.className = "motion-comparison-changed";
          row.append(cell);
        }
        body.append(row);
      }
      table.append(body);
      const explanation = document.createElement("p");
      explanation.textContent = text(
        "結果はシミュレーションの姿勢から計算。距離は軌跡の長さ、角度は左旋回が正です。値を1つずつ変えると違いを確かめやすくなります。",
        "Results use simulated pose: distance is path length and left turns are positive. Change one value at a time to make differences easier to interpret.",
      );
      if (target === "angle") {
        explanation.textContent += text(
          " 目標角度は大きさを表し、結果の角度は左旋回が正・右旋回が負です。",
          " The target angle is a magnitude; the result is positive for left turns and negative for right turns.",
        );
      }
      this.detail.append(table, explanation);
    }
    let note = this.root.querySelector<HTMLElement>(".motion-comparison-note");
    if (!note) {
      note = document.createElement("p");
      note.className = "motion-comparison-note";
      this.root.append(note);
    }
    note.hidden = !this.note;
    note.textContent =
      this.note === "different"
        ? text(
            "開始姿勢または動作の種類が変わったため、今回を次の比較の基準にしました。",
            "The start pose or motion type changed. This result is the baseline for the next comparison.",
          )
        : this.note === "edited"
          ? text(
              "実行中に値を変えたため、未完了の区間は記録しません。",
              "The program was edited while running; the incomplete sample was not recorded.",
            )
          : text(
              "途中で終了した区間は記録しません。完了済みの結果は残っています。",
              "An interrupted sample is not recorded. Completed results are retained.",
            );
  }
}

export function timedMotionCommand(
  linear: number,
  angular: number,
  duration: number,
): MotionCommand {
  return {
    kind: linear === 0 ? (angular === 0 ? "wait" : "turn") : angular === 0 ? "straight" : "curve",
    linear,
    angular,
    target: "duration",
    value: Math.max(0, duration),
  };
}

export function feedbackMotionCommand(block: {
  kind: string;
  distance?: number;
  velocity?: number;
  angle?: number;
  yawrate?: number;
}): MotionCommand {
  return block.kind === "go_straight"
    ? {
        kind: "straight",
        linear: block.velocity ?? 0,
        angular: 0,
        target: "distance",
        value: block.distance ?? 0,
      }
    : {
        kind: "turn",
        linear: 0,
        angular: (block.yawrate ?? 0) * (block.kind === "turn_right" ? -1 : 1),
        target: "angle",
        value: block.angle ?? 0,
      };
}
