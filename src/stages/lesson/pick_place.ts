// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { isCanvasTouch } from "../../lib/canvas_touch";
import { sortingStars } from "../../lib/lesson_stars";
import { lessonFlow } from "../../learning/lesson_flow";
import { stageColor } from "../../lib/stage_colors";

// pick_place — a timed conveyor sorting game that turns the arm lessons into
// a complete manipulation task: approach, grasp, lift, transport and release.
import { W, H, type GameContext, type Stage } from "../../types";
import { defineStage } from "../../core/stage_def";
import { clearBackground, drawGrid, drawHint, drawTimer } from "../../lib/draw";
import { Particles } from "../../lib/particles";
import { ARM, drawArm, drawWorkspace, fk, ik, slew, PX_PER_M } from "../../lib/arm";
import * as armpad from "../../lib/armpad";
import { formatSeconds } from "../../lib/hud";
import { drawTipCursor, drawTipPrompt } from "../../lib/arm_guidance";
import { getTheme, withA, theme } from "../../core/theme";
import { t, tx } from "../../i18n";

type ParcelKind = "cyan" | "amber" | "rose";

interface Parcel {
  kind: ParcelKind;
  x: number;
  y: number;
  angle: number;
}

const COLORS: Record<ParcelKind, string> = {
  cyan: "#087764",
  amber: "#925b00",
  rose: "#be2949",
};

const LABELS: Record<ParcelKind, string> = { cyan: "A", amber: "B", rose: "C" };
const DOCKS: Record<ParcelKind, { x: number; y: number }> = {
  cyan: { x: 245, y: 235 },
  amber: { x: 400, y: 190 },
  rose: { x: 555, y: 235 },
};
const COURSE: ParcelKind[] = ["cyan", "rose", "amber", "cyan", "amber", "rose"];
const BELT = { x: 175, y: 326, w: 450, h: 54 };
const HOME = { x: 400, y: 260 };
const CURSOR_SPEED = 285;
const GRAB_R = 27;
const DROP_R = 42;

export function makePickPlace(): Stage {
  let g!: GameContext;
  const particles = new Particles();
  let q1 = 0;
  let q2 = 0;
  let cursor = { ...HOME };
  let positiveBend = false;
  let parcel: Parcel | null = null;
  let held = false;
  let gripClosed = false;
  let delivered = 0;
  let combo = 0;
  let bestCombo = 0;
  let mistakes = 0;
  let elapsed = 0;
  let pubAcc = 0;
  let penalty = 0;
  let spawnDelay = 0;
  let beltPhase = 0;
  let edgeFlash = 0;
  let actionFlash = 0;
  let cleared = false;
  let prevAction = false;
  let prevE = false;

  function canvasCoords(e: MouseEvent) {
    const rect = g.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * g.canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * g.canvas.height) / rect.height,
    };
  }

  function onMouseMove(e: MouseEvent) {
    const p = canvasCoords(e);
    cursor.x = Math.max(0, Math.min(W, p.x));
    cursor.y = Math.max(0, Math.min(H, p.y));
  }

  function onMouseDown(e: MouseEvent) {
    if (e.button === 0 && !isCanvasTouch(e) && !cleared) useGripper();
  }

  function spawnParcel() {
    if (delivered >= COURSE.length) return;
    parcel = { kind: COURSE[delivered], x: BELT.x + 18, y: BELT.y + 20, angle: 0 };
    held = false;
    gripClosed = false;
    g.setStatus(
      t("pick_place.status.incoming", { label: LABELS[parcel.kind] }),
      COLORS[parcel.kind],
    );
  }

  function resetParcel(messageKey: string) {
    mistakes++;
    combo = 0;
    penalty += 2;
    held = false;
    gripClosed = false;
    parcel = null;
    spawnDelay = 0.8;
    actionFlash = 1;
    g.sfx.bump();
    g.shake();
    g.setStatus(t(messageKey), "var(--danger)");
  }

  // The action and the on-screen cue must use the same physical tolerance.
  function inRange(item: Parcel): boolean {
    const tip = fk(q1, q2).ee;
    const target = held ? DOCKS[item.kind] : item;
    return Math.hypot(tip.x - target.x, tip.y - target.y) <= (held ? DROP_R : GRAB_R);
  }

  function useGripper() {
    if (!parcel || spawnDelay > 0) return;
    if (held) {
      const dock = DOCKS[parcel.kind];
      if (inRange(parcel)) {
        const color = COLORS[parcel.kind];
        particles.burst(dock.x, dock.y, color, 34, 230);
        delivered++;
        combo++;
        bestCombo = Math.max(bestCombo, combo);
        held = false;
        gripClosed = false;
        parcel = null;
        g.sfx.deliver();
        if (delivered >= COURSE.length) finish();
        else {
          spawnDelay = 0.7;
          g.setStatus(
            t("pick_place.status.sorted", { n: delivered, total: COURSE.length, combo }),
            "var(--ok)",
          );
        }
      } else {
        resetParcel("pick_place.status.wrong");
      }
      publishGripper();
      return;
    }

    if (inRange(parcel)) {
      held = true;
      gripClosed = true;
      combo = Math.max(0, combo);
      g.sfx.pickup();
      g.setStatus(t("pick_place.status.held", { label: LABELS[parcel.kind] }), COLORS[parcel.kind]);
    } else {
      actionFlash = 1;
      g.sfx.click();
      g.setStatus(t("pick_place.status.miss_grab"), "var(--warn)");
    }
    publishGripper();
  }

  function publishGripper() {
    g.publish(
      "/gripper/events",
      `std_msgs/msg/String data: ${JSON.stringify(JSON.stringify({ closed: gripClosed, holding: held, delivered, mistakes }))}`,
    );
  }

  function reset() {
    cursor = { ...HOME };
    positiveBend = false;
    const seed = ik(cursor.x, cursor.y, positiveBend);
    q1 = seed.q1;
    q2 = seed.q2;
    parcel = null;
    held = false;
    gripClosed = false;
    delivered = 0;
    combo = 0;
    bestCombo = 0;
    mistakes = 0;
    elapsed = 0;
    pubAcc = 0;
    penalty = 0;
    spawnDelay = 0.5;
    beltPhase = 0;
    edgeFlash = 0;
    actionFlash = 0;
    cleared = false;
    prevAction = false;
    prevE = false;
    armpad.reset();
    particles.reset();
    g.setStatus(t("pick_place.status.start"), "");
  }

  function init(ctx: GameContext) {
    g = ctx;
    g.canvas.addEventListener("mousemove", onMouseMove);
    g.canvas.addEventListener("mousedown", onMouseDown);
    g.canvas.style.cursor = "none";
    reset();
  }

  function dispose() {
    g.canvas.removeEventListener("mousemove", onMouseMove);
    g.canvas.removeEventListener("mousedown", onMouseDown);
    g.canvas.style.cursor = "";
    armpad.reset();
  }

  function update(dt: number) {
    armpad.poll();
    particles.update(dt);
    beltPhase = (beltPhase + dt * 80) % 36;
    edgeFlash = Math.max(0, edgeFlash - dt * 2);
    actionFlash = Math.max(0, actionFlash - dt * 3);
    if (cleared) return;

    elapsed += dt;
    const k = g.keys;
    let dx = 0;
    let dy = 0;
    if (k.has("arrowleft") || k.has("a")) dx--;
    if (k.has("arrowright") || k.has("d")) dx++;
    if (k.has("arrowup") || k.has("w")) dy--;
    if (k.has("arrowdown") || k.has("s")) dy++;
    if (dx || dy) {
      const n = Math.hypot(dx, dy);
      cursor.x = Math.max(0, Math.min(W, cursor.x + (dx / n) * CURSOR_SPEED * dt));
      cursor.y = Math.max(0, Math.min(H, cursor.y + (dy / n) * CURSOR_SPEED * dt));
    }

    const eNow = k.has("e");
    if ((eNow && !prevE) || armpad.buttonEdge(5)) {
      positiveBend = !positiveBend;
      g.sfx.click();
    }
    prevE = eNow;

    const actionNow = k.has("enter");
    if ((actionNow && !prevAction) || armpad.buttonEdge(0)) useGripper();
    prevAction = actionNow;

    const sol = ik(cursor.x, cursor.y, positiveBend);
    if (!sol.reachable) edgeFlash = 1;
    const step = ARM.maxJointSpeed * dt;
    q1 = slew(q1, sol.q1, step);
    q2 = slew(q2, sol.q2, step);
    const tip = fk(q1, q2).ee;

    pubAcc += dt;
    if (pubAcc >= 0.2) {
      pubAcc = 0;
      g.publish(
        "/target_pose",
        `geometry_msgs/msg/PoseStamped frame_id:world x:${(cursor.x / PX_PER_M).toFixed(3)} y:${((H - cursor.y) / PX_PER_M).toFixed(3)} z:0.000`,
      );
      g.publish(
        "/joint_states",
        `sensor_msgs/msg/JointState name:[shoulder,elbow] position:[${q1.toFixed(3)},${q2.toFixed(3)}]`,
      );
    }

    if (spawnDelay > 0) {
      spawnDelay -= dt;
      if (spawnDelay <= 0) spawnParcel();
    } else if (parcel) {
      if (held) {
        parcel.x = tip.x;
        parcel.y = tip.y + 15;
        parcel.angle += dt * 0.7;
      } else {
        parcel.x += (72 + delivered * 7) * dt;
        parcel.angle = Math.sin(elapsed * 4) * 0.05;
        if (parcel.x > BELT.x + BELT.w - 10) resetParcel("pick_place.status.escaped");
      }
    }

    g.setHud([
      `sorted:    ${delivered} / ${COURSE.length}`,
      `cargo:     ${parcel ? `${LABELS[parcel.kind]} / ${parcel.kind}` : "incoming..."}`,
      `gripper:   ${held ? "HOLDING" : "open"}`,
      `combo:     x${combo}   mistakes: ${mistakes}`,
      `time:      ${formatSeconds(elapsed)} + ${penalty.toFixed(0)}s penalty`,
    ]);
  }

  function finish() {
    cleared = true;
    const scoreTime = elapsed + penalty;
    const stars = sortingStars(mistakes, elapsed);
    g.setStatus(t("pick_place.status.clear"), "var(--ok)");
    g.awardStars(
      stars,
      `Sort time <b>${elapsed.toFixed(2)} s</b><br>` +
        `Penalty <b>+${penalty.toFixed(0)} s</b><br>` +
        `Mistakes <b>${mistakes}</b><br>` +
        `Best combo <b>x${bestCombo}</b>`,
      undefined,
      { timeSeconds: scoreTime },
    );
  }

  function drawBelt(c: CanvasRenderingContext2D) {
    c.fillStyle = stageColor("#edf3fb");
    c.strokeStyle = stageColor("#586a82");
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(BELT.x, BELT.y, BELT.w, BELT.h, 8);
    c.fill();
    c.stroke();
    c.save();
    c.beginPath();
    c.rect(BELT.x + 5, BELT.y + 5, BELT.w - 10, BELT.h - 10);
    c.clip();
    c.strokeStyle = withA(theme.accent, getTheme() === "light" ? 0.65 : 0.28);
    c.lineWidth = 3;
    for (let x = BELT.x - 40 + beltPhase; x < BELT.x + BELT.w + 40; x += 36) {
      c.beginPath();
      c.moveTo(x, BELT.y + 7);
      c.lineTo(x + 23, BELT.y + BELT.h - 7);
      c.stroke();
    }
    c.restore();
    c.fillStyle = stageColor("#586a82");
    c.font = "700 9px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText("CONVEYOR  →", BELT.x + 10, BELT.y + BELT.h + 15);
  }

  function drawDock(c: CanvasRenderingContext2D, kind: ParcelKind) {
    const p = DOCKS[kind];
    const color = COLORS[kind];
    const pulse = 0.72 + 0.28 * Math.sin(elapsed * 4 + p.x);
    c.fillStyle = stageColor(withA(color, 0.08 + pulse * 0.05));
    c.strokeStyle = stageColor(withA(color, getTheme() === "light" ? 1 : 0.75));
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(p.x - 38, p.y - 27, 76, 54, 9);
    c.fill();
    c.stroke();
    c.fillStyle = stageColor(color);
    c.font = "800 18px ui-monospace, monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(LABELS[kind], p.x, p.y);
    c.font = "700 9px ui-monospace, monospace";
    c.fillText("DROP ZONE", p.x, p.y - 37);
  }

  function drawParcel(c: CanvasRenderingContext2D, p: Parcel) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.angle);
    const color = COLORS[p.kind];
    c.shadowColor = stageColor(color);
    c.shadowBlur = held ? 12 : 5;
    c.fillStyle = stageColor(color);
    c.strokeStyle = stageColor("#0a0f1f");
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(-14, -13, 28, 26, 4);
    c.fill();
    c.stroke();
    c.shadowBlur = 0;
    c.fillStyle = theme.onAccent;
    c.font = "900 13px ui-monospace, monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(LABELS[p.kind], 0, 1);
    c.restore();
  }

  function drawGripper(c: CanvasRenderingContext2D) {
    const tip = fk(q1, q2).ee;
    const hot = actionFlash > 0;
    c.save();
    c.translate(tip.x, tip.y);
    c.strokeStyle = stageColor(hot ? "#be2949" : "#172b4d");
    c.lineWidth = 3;
    const gap = gripClosed ? 5 : 11;
    c.beginPath();
    c.moveTo(-gap, 3);
    c.lineTo(-gap, 15);
    c.lineTo(-gap + 5, 18);
    c.moveTo(gap, 3);
    c.lineTo(gap, 15);
    c.lineTo(gap - 5, 18);
    c.stroke();
    c.restore();
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);
    drawWorkspace(c, edgeFlash);
    drawDock(c, "cyan");
    drawDock(c, "amber");
    drawDock(c, "rose");
    drawBelt(c);
    if (parcel) drawParcel(c, parcel);
    particles.draw(c);
    drawArm(c, q1, q2);
    drawGripper(c);
    drawTipCursor(c, cursor, edgeFlash > 0);
    if (parcel) {
      const label = LABELS[parcel.kind];
      const ready = inRange(parcel);
      const target = held ? DOCKS[parcel.kind] : parcel;
      const cue = held
        ? ready
          ? tx(`今、${label} で放そう`, `Release at ${label} now`)
          : tx(`ドック ${label} へ運ぼう`, `Carry it to dock ${label}`)
        : ready
          ? tx(`今、${label} をつかもう`, `Grab ${label} now`)
          : tx(`荷物 ${label} に手先を合わせよう`, `Move the tip to parcel ${label}`);
      const color = ready ? theme.ok : theme.accent;
      drawTipPrompt(c, cue, color);
      c.save();
      c.lineWidth = ready ? 5 : 3;
      c.strokeStyle = color;
      if (!ready) c.setLineDash([9, 6]);
      c.beginPath();
      c.arc(target.x, target.y, held ? DROP_R : GRAB_R, 0, 2 * Math.PI);
      c.stroke();
      c.restore();
    }
    drawTimer(c, elapsed + penalty, g.getBestTime());
    drawHint(c, t("pick_place.hint"));
  }

  return {
    id: "pick_place",
    name: "Pick & Place",
    lesson: "Grasping & Manipulation",
    lessonCmd: "ros2 topic echo /joint_states",
    ros2: {
      title: tx("Pick & Place — 把持と搬送の一連の動作", "Pick & Place — grasp and transport"),
      summary: tx(
        "この2D課題では、コンベア上の荷物に手先を合わせて把持し、同じ文字と色のドックで解放します。6個の仕分けでクリアです。取り逃しや誤った場所での解放には2秒のペナルティーが付きます。実機では、この流れに持ち上げや衝突を避ける経路計画も必要です。",
        "In this 2D task, align the tip with a conveyor parcel, grasp it and release it at the dock with the same letter and colour. Sort six parcels to clear. Escaped parcels and wrong drops add two seconds. Real hardware also needs lifting and collision-aware motion planning.",
      ),
      msgTypes: [
        "geometry_msgs/msg/PoseStamped",
        "sensor_msgs/msg/JointState",
        "std_msgs/msg/String",
      ],
      cli: [
        "ros2 topic echo /joint_states",
        "ros2 topic echo /target_pose",
        "ros2 topic echo /gripper/events",
      ],
      python: `# Conceptual real-robot sequence, not an executable control in this lesson.
# Each move and gripper operation must succeed before continuing.
gripper.open()
for pose in [approach_pose, grasp_pose]:
    move_group.set_pose_target(pose)
    move_group.go(wait=True)
gripper.close()
for pose in [lift_pose, place_pose]:
    move_group.set_pose_target(pose)
    move_group.go(wait=True)
gripper.open()
move_group.set_pose_target(retreat_pose)
move_group.go(wait=True)`,
      realWorld: tx(
        "実機ではMoveIt 2の経路計画とGripperCommand Actionを組み合わせ、衝突を避けながら同じシーケンスを実行します。",
        "A real robot combines MoveIt 2 planning with the GripperCommand action to execute the same sequence collision-free.",
      ),
      state: {
        nodes: ["/pick_place", "/arm_controller", "/gripper_controller"],
        topics: [
          {
            name: "/joint_states",
            type: "sensor_msgs/msg/JointState",
            pub: ["/arm_controller"],
            sub: ["/pick_place"],
          },
          {
            name: "/target_pose",
            type: "geometry_msgs/msg/PoseStamped",
            pub: ["/pick_place"],
            sub: ["/arm_controller"],
          },
          { name: "/gripper/events", type: "std_msgs/msg/String", pub: ["/gripper_controller"] },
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
  order: 19,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "手先を合わせ、つかむ・運ぶ・放すをつなげます。",
        en: "Position the tip, then grasp, carry, and release.",
      },
      steps: [
        {
          icon: "arm",
          title: {
            ja: "荷物をつかむ",
            en: "Grasp a parcel",
          },
          text: {
            ja: "荷物の輪に手先が入ったら、Enterか「つかむ／放す」でつかみます。",
            en: "When the tip is inside the parcel ring, press Enter or Grab / drop.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "ドックへ運ぶ",
            en: "Carry to a dock",
          },
          text: {
            ja: "荷物と同じ文字・色のドックへ手先を動かします。",
            en: "Move the tip to the dock with the matching letter and color.",
          },
        },
        {
          icon: "goal",
          title: {
            ja: "荷物を放す",
            en: "Release the parcel",
          },
          text: {
            ja: "同じ文字のドックで、もう一度押して放します。",
            en: "Press again at the matching dock to release the parcel.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "つかむ・運ぶ・放すで荷物を仕分ける",
      en: "Grasp, carry, and sort parcels",
    },
    learn: {
      ja: "荷物を運ぶには、手先の位置と、つかむ・放すタイミングを合わせます。流れる荷物をつかみ、文字と色を手掛かりに行き先を選びましょう。",
      en: "Moving a parcel takes both tip positioning and well-timed grasping and release. Catch moving parcels and match their letters and colors to the docks.",
    },
    goal: {
      ja: "6個の荷物を、それぞれ同じ文字・色のドックへ運ぶとクリアです。ベルトの端まで取り逃すか、ドックを外して放すとミス1回（＋2秒）。空振りは数えません。",
      en: "Deliver all 6 parcels to the docks with matching letters and colors. Letting a parcel leave the belt or releasing outside its dock costs one mistake (+2 s). An empty grab is free.",
    },
    first: {
      ja: "矢印・マウス・タップで手先を動かします。荷物の輪が実線になったら、Enter・クリック・「つかむ／放す」のいずれかでつかみ、同じ文字のドックでもう一度押して放します。",
      en: "Aim with arrows, mouse or touch. When the ring turns solid, press Enter, click or use Grab / drop. Press again at the matching dock.",
    },
    details: {
      ja: "ロボットによる物の操作をマニピュレーションと呼びます。実機では、手先が届くことに加え、安定してつかめる姿勢、持ち上げる高さ、周囲と衝突しない経路なども必要です。この2Dモデルは把持を簡略化し、高さ方向の持ち上げや衝突回避の経路計画は扱いません。",
      en: "Robot manipulation means handling objects. On a physical robot, reaching alone is not enough: a stable grasp, lifting height and collision-free paths also matter. This 2D model simplifies grasping and does not include lifting in height or collision-aware path planning.",
    },
  },
  strings: {
    ja: {
      "status.start": "仕分けライン起動 — 最初の荷物を待機中",
      "status.incoming": "荷物 {label} が流れてきた。つかめ!",
      "status.held": "荷物 {label} を把持。対応ドックへ搬送!",
      "status.sorted": "仕分け成功 {n}/{total} ・ COMBO x{combo}",
      "status.wrong": "そこは違うドック! +2秒",
      "status.escaped": "荷物を取り逃した! +2秒",
      "status.miss_grab": "手先を荷物へもっと近づけよう",
      "status.clear": "全荷物の仕分け完了!",
      hint: "矢印・マウス・タップで移動。Enter / クリック / パッドA でつかむ・放す。E で肘反転。",
    },
    en: {
      "status.start": "Sorting line online — waiting for first parcel",
      "status.incoming": "Parcel {label} incoming — grab it!",
      "status.held": "Parcel {label} secured — carry it to the matching dock!",
      "status.sorted": "Sorted {n}/{total} · COMBO x{combo}",
      "status.wrong": "Wrong dock! +2 seconds",
      "status.escaped": "Parcel escaped! +2 seconds",
      "status.miss_grab": "Move the tip closer to the parcel",
      "status.clear": "All parcels sorted!",
      hint: "Arrows, mouse or touch to aim. Enter, click or pad A to grab or drop. E flips the elbow.",
    },
  },
  build: makePickPlace,
});
