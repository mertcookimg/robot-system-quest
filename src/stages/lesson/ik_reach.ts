// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { timedLessonStars } from "../../lib/lesson_stars";
import { lessonFlow } from "../../learning/lesson_flow";
import { stageColor } from "../../lib/stage_colors";

// ik_reach — "IK Reach". The second robot-ARM lesson and the pay-off to
// joint_teleop. Now you command the TIP directly (a cursor) and the arm
// solves inverse kinematics to follow it. The shared course lets players
// compare joint-space and Cartesian control; when a Joint Teleop record
// exists, the clear screen shows it next to this attempt's time.
//
// It also surfaces the three things that make IK more than "just point there":
//   • two solutions   — elbow-up / elbow-down (E or pad RB flips)
//   • workspace       — the annulus you can actually reach; outside it the
//                        boundary flashes red and the tip clamps
//   • singularity     — near full extension, small tip moves need big joint
//                        moves; the manipulability indicator approaches zero
import { W, H, type Stage, type GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { clearBackground, drawGrid, drawTimer, drawHint } from "../../lib/draw";
import { Particles } from "../../lib/particles";
import { formatSeconds } from "../../lib/hud";
import {
  ARM,
  fk,
  ik,
  slew,
  drawArm,
  drawWorkspace,
  COURSE_TARGETS,
  REACH_RADIUS,
  REACH_DWELL,
  PX_PER_M,
} from "../../lib/arm";
import * as armpad from "../../lib/armpad";
import { drawTipCursor, drawTipPrompt } from "../../lib/arm_guidance";
import { withA, theme, themeColor } from "../../core/theme";
import { t, tx } from "../../i18n";

const ORB_R = 16;
const CURSOR_SPEED = 280; // px/s for keyboard / stick cursor motion

// Neutral rest pose for the cursor: above the base, clear of every target so
// the arm doesn't auto-collect target ① the instant the stage loads.
const HOME = { x: 400, y: 260 };

export function makeIkReach(): Stage {
  let g!: GameContext;
  const particles = new Particles();

  let q1 = 0,
    q2 = 0;
  let cursor = { x: 0, y: 0 };
  let positiveBend = false;
  let activeIdx = 0;
  let dwell = 0;
  let elapsed = 0;
  let pubAcc = 0;
  let cleared = false;
  let edgeFlash = 0;
  let manip = 1; // |sin(q2)| — manipulability; →0 at a singularity
  let prevE = false;
  let limited = false;
  let outside = false;

  function canvasCoords(e: MouseEvent) {
    const rect = g.canvas.getBoundingClientRect();
    const sx = g.canvas.width / rect.width;
    const sy = g.canvas.height / rect.height;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }
  function onMouseMove(e: MouseEvent) {
    const p = canvasCoords(e);
    cursor.x = Math.max(0, Math.min(W, p.x));
    cursor.y = Math.max(0, Math.min(H, p.y));
  }

  function reset() {
    // Start at rest on the negative bend without collecting the first target.
    cursor = { x: HOME.x, y: HOME.y };
    positiveBend = false;
    const seed = ik(cursor.x, cursor.y, positiveBend);
    q1 = seed.q1;
    q2 = seed.q2;
    activeIdx = 0;
    dwell = 0;
    elapsed = 0;
    pubAcc = 0;
    cleared = false;
    edgeFlash = 0;
    manip = 1;
    prevE = false;
    limited = outside = false;
    particles.reset();
    armpad.reset();
    g.setStatus(t("ik_reach.status.start"), "");
  }

  function init(ctx: GameContext) {
    g = ctx;
    g.canvas.addEventListener("mousemove", onMouseMove);
    g.canvas.style.cursor = "none";
    reset();
  }

  function dispose() {
    g.canvas.removeEventListener("mousemove", onMouseMove);
    g.canvas.style.cursor = "";
    armpad.reset();
  }

  function update(dt: number) {
    particles.update(dt);
    if (edgeFlash > 0) edgeFlash = Math.max(0, edgeFlash - dt * 2);
    if (cleared) return;

    armpad.poll();
    const k = g.keys;

    // ── Cursor motion: keyboard arrows / left stick (mouse handled by listener) ──
    let cx = 0,
      cy = 0;
    if (k.has("arrowleft") || k.has("a")) cx -= 1;
    if (k.has("arrowright") || k.has("d")) cx += 1;
    if (k.has("arrowup") || k.has("w")) cy -= 1;
    if (k.has("arrowdown") || k.has("s")) cy += 1;
    if (cx || cy) {
      cursor.x = Math.max(0, Math.min(W, cursor.x + cx * CURSOR_SPEED * dt));
      cursor.y = Math.max(0, Math.min(H, cursor.y + cy * CURSOR_SPEED * dt));
    }

    // ── Elbow flip: E (keyboard edge) or pad RB ──
    const eNow = k.has("e");
    if ((eNow && !prevE) || armpad.buttonEdge(5)) {
      positiveBend = !positiveBend;
      g.sfx.click();
    }
    prevE = eNow;
    if (elapsed > 0 || positiveBend || cursor.x !== HOME.x || cursor.y !== HOME.y) elapsed += dt;

    // ── Solve IK for the cursor, slew the arm toward it ──
    const sol = ik(cursor.x, cursor.y, positiveBend);
    limited = sol.limited;
    outside = !sol.reachable || (sol.limited && ik(cursor.x, cursor.y, !positiveBend).limited);
    if (!sol.reachable || sol.limited) edgeFlash = 1;
    const step = ARM.maxJointSpeed * dt;
    q1 = slew(q1, sol.q1, step);
    q2 = slew(q2, sol.q2, step);
    // Manipulability of a 2-link arm ∝ |sin(q2)|: it vanishes when the arm is
    // straight (q2→0) or fully folded (q2→±π) — the singularities where the
    // tip loses a degree of freedom and the joints get twitchy.
    const target = Math.abs(Math.sin(q2));
    manip += (target - manip) * Math.min(1, dt * 8);

    pubAcc += dt;
    if (pubAcc >= 0.2) {
      pubAcc = 0;
      g.publish(
        "/tip_target",
        `geometry_msgs/msg/PoseStamped frame_id:world x:${(cursor.x / PX_PER_M).toFixed(3)} y:${((H - cursor.y) / PX_PER_M).toFixed(3)} z:0.000`,
      );
      g.publish(
        "/joint_states",
        `sensor_msgs/msg/JointState name:[shoulder,elbow] position:[${q1.toFixed(3)},${q2.toFixed(3)}]`,
      );
    }

    // ── Target dwell / collect (only when the tip actually reaches it) ──
    const { ee } = fk(q1, q2);
    const tgt = COURSE_TARGETS[activeIdx];
    if (tgt && sol.reachable && Math.hypot(ee.x - tgt.x, ee.y - tgt.y) <= REACH_RADIUS) {
      dwell += dt;
      if (dwell >= REACH_DWELL) {
        particles.burst(tgt.x, tgt.y, "#087764", 26, 200);
        g.sfx.pickup();
        activeIdx++;
        dwell = 0;
        if (activeIdx >= COURSE_TARGETS.length) return finish();
        g.setStatus(
          t("ik_reach.status.next", { n: activeIdx + 1, total: COURSE_TARGETS.length }),
          "var(--accent)",
        );
      }
    } else if (dwell > 0) {
      dwell = 0;
    }

    g.setHud([
      `tip target: x=${(cursor.x / PX_PER_M).toFixed(2)} y=${((H - cursor.y) / PX_PER_M).toFixed(2)} m`,
      `IK sol:     q=[${q1.toFixed(2)}, ${q2.toFixed(2)}]  bend ${positiveBend ? "+" : "−"}`,
      `reach:      ${sol.reachable ? "in workspace" : "OUT OF REACH"}`,
      `manip:      ${manip.toFixed(2)}${manip < 0.15 ? "  ⚠ singular" : ""}`,
      `target:     ${Math.min(activeIdx + 1, COURSE_TARGETS.length)} / ${COURSE_TARGETS.length}`,
      `elapsed:    ${formatSeconds(elapsed)}`,
    ]);
  }

  function finish() {
    cleared = true;
    const stars = timedLessonStars("ik_reach", elapsed);
    g.setStatus(t("ik_reach.status.clear"), "var(--ok)");
    const jt = g.getBestTime("joint_teleop");
    const compare =
      jt != null
        ? `<br>Joint Teleop <b>${jt.toFixed(2)} s</b> → IK Reach <b>${elapsed.toFixed(2)} s</b>`
        : "";
    g.awardStars(
      stars,
      `Time      <b>${elapsed.toFixed(2)} s</b><br>` +
        `Targets   <b>${COURSE_TARGETS.length} / ${COURSE_TARGETS.length}</b><br>` +
        `Control   <b>Cartesian (IK)</b>${compare}`,
      undefined,
      { timeSeconds: elapsed },
    );
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);
    drawWorkspace(c, edgeFlash);

    // Targets.
    for (let i = 0; i < COURSE_TARGETS.length; i++) {
      const p = COURSE_TARGETS[i];
      if (i < activeIdx) {
        c.strokeStyle = themeColor(theme.ok, stageColor(withA("#087764", 0.5)));
        c.lineWidth = 2;
        c.beginPath();
        c.arc(p.x, p.y, ORB_R, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = stageColor("#087764");
        c.font = "700 19px ui-monospace, monospace";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText("✓", p.x, p.y);
      } else if (i === activeIdx) {
        const pulse = 0.6 + 0.4 * Math.sin(elapsed * 5);
        c.fillStyle = stageColor(withA("#925b00", 0.18 * pulse));
        c.beginPath();
        c.arc(p.x, p.y, ORB_R + 8 * pulse, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = stageColor("#925b00");
        c.beginPath();
        c.arc(p.x, p.y, ORB_R, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = theme.panel;
        c.font = "700 19px ui-monospace, monospace";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(String(i + 1), p.x, p.y);
        if (dwell > 0) {
          c.strokeStyle = stageColor("#087764");
          c.lineWidth = 3;
          c.beginPath();
          c.arc(
            p.x,
            p.y,
            ORB_R + 5,
            -Math.PI / 2,
            -Math.PI / 2 + (dwell / REACH_DWELL) * Math.PI * 2,
          );
          c.stroke();
        }
      } else {
        c.strokeStyle = themeColor(theme.fgDim, stageColor(withA("#586a82", 0.4)));
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(p.x, p.y, ORB_R, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = stageColor("#586a82");
        c.font = "600 16px ui-monospace, monospace";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(String(i + 1), p.x, p.y);
      }
    }

    particles.draw(c);

    // Draw only the active IK solution. E switches the physical arm between
    // elbow configurations; showing both at once makes the controllable arm
    // ambiguous.
    drawArm(c, q1, q2);

    // Cursor crosshair (the commanded tip position).
    drawTipCursor(c, cursor, edgeFlash > 0);

    const target = COURSE_TARGETS[activeIdx];
    if (target) {
      const aimed = Math.hypot(target.x - cursor.x, target.y - cursor.y) <= REACH_RADIUS;
      const n = activeIdx + 1;
      if (outside)
        drawTipPrompt(
          c,
          tx("届く範囲に十字を戻そう", "Move the crosshair back within reach"),
          theme.danger,
        );
      else if (limited)
        drawTipPrompt(
          c,
          tx("関節の限界です。E で肘を反転", "Joint limit. Try E to flip the elbow"),
          theme.warn,
        );
      else if (aimed || dwell > 0)
        drawTipPrompt(
          c,
          tx("そのまま！手先が止まるまで待とう", "Hold still while the tip catches up"),
          theme.ok,
        );
      else
        drawTipPrompt(
          c,
          tx(`十字を目標 ${n} に合わせよう`, `Aim the crosshair at target ${n}`),
          theme.accent,
        );
    }
    drawTimer(c, elapsed, g.getBestTime());
    drawHint(c, t("ik_reach.hint"));
  }

  return {
    id: "ik_reach",
    name: "IK Reach",
    lesson: "Inverse Kinematics",
    lessonCmd: "ros2 topic echo /joint_states",
    ros2: {
      title: tx(
        "Inverse Kinematics — 手先の目標位置から関節角を逆算する",
        "Inverse Kinematics — command the tip position, solve back for joint angles",
      ),
      summary:
        "手先（tip）の目標位置を動かすと、アームが逆運動学（IK）で関節角を逆算して追従します。" +
        "この平面2関節アームでは通常、肘を曲げる向きが異なる2つの位置解があり、関節制限によって選べない解もあります。手先の向きは独立には指定しません。" +
        "腕が伸び切る特異点付近では、動かす方向によっては、わずかな手先の移動に大きな関節角の変化が必要になります。HUDのmanipは|sin(q2)|を滑らかに表示する簡易指標で、伸び切る姿勢に近づくと0へ近づきます。",
      msgTypes: ["geometry_msgs/msg/PoseStamped", "sensor_msgs/msg/JointState"],
      cli: [
        "ros2 topic echo /tip_target",
        "ros2 topic echo /joint_states",
        "ros2 node info /ik_reach",
      ],
      python: `import math

# Analytic 2-link IK (law of cosines). elbow_up picks one of the two
# mirror solutions; returns None when the target is outside the annulus
# |L1-L2| <= r <= L1+L2.
def ik(x, y, L1, L2, elbow_up=True):
    d = math.hypot(x, y)
    if d > L1 + L2 or d < abs(L1 - L2):
        return None  # unreachable
    c = (d*d - L1*L1 - L2*L2) / (2*L1*L2)
    q2 = math.acos(max(-1.0, min(1.0, c)))
    if not elbow_up:
        q2 = -q2
    q1 = math.atan2(y, x) - math.atan2(L2*math.sin(q2), L1 + L2*math.cos(q2))
    return q1, q2`,
      realWorld: tx(
        "実機のMoveIt Servoでは、手先の速度や位置・向きの指令から、ヤコビ行列やIKソルバーを使って関節指令を求めます。出力先と形式は使用するコントローラーに合わせて設定します。この教材はPoseStampedの位置だけを2次元の目標として扱い、手先の向きは独立には指定しません。",
        "MoveIt Servo computes joint commands from end-effector velocity or pose commands using Jacobian calculations or an IK solver. The output format and destination are configured for the chosen controller. This lesson uses only the position in PoseStamped as a 2D target; end-effector orientation is not independently commanded.",
      ),
      state: {
        nodes: ["/target_input", "/ik_reach", "/robot_state_publisher"],
        topics: [
          {
            name: "/tip_target",
            type: "geometry_msgs/msg/PoseStamped",
            pub: ["/target_input"],
            sub: ["/ik_reach"],
          },
          {
            name: "/joint_states",
            type: "sensor_msgs/msg/JointState",
            pub: ["/ik_reach"],
            sub: ["/robot_state_publisher"],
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
  order: 18,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "目標位置から関節角を求め、手先を近づけます。",
        en: "A target position becomes joint angles that guide the tip.",
      },
      steps: [
        {
          icon: "goal",
          title: {
            ja: "目標位置を決める",
            en: "Set a target",
          },
          text: {
            ja: "カーソルで手先を置きたい場所を指定します。",
            en: "Use the cursor to choose where the tip should go.",
          },
        },
        {
          icon: "arm",
          title: {
            ja: "関節角を計算する",
            en: "Solve joint angles",
          },
          text: {
            ja: "IKが肩と肘の角度を求め、腕が追従します。",
            en: "IK finds shoulder and elbow angles, and the arm follows.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "手先の到達を見る",
            en: "Check the tip",
          },
          text: {
            ja: "手先が目標に着くまで待ちます。",
            en: "Wait for the tip to reach the target.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "目標を動かし、アームに追いかけさせる",
      en: "Move a target, let the arm follow",
    },
    learn: {
      ja: "手先を置きたい位置を決めると、アームが肩と肘の角度を計算します。これが逆運動学（IK）です。目標の位置と、実際の手先の動きを見比べましょう。",
      en: "Choose a desired tip position and the arm computes shoulder and elbow angles. This is inverse kinematics (IK). Compare the target with the moving tip.",
    },
    goal: {
      ja: "手先を①〜⑥へ順番に到達させ、それぞれ0.3秒間保つとクリアです。カーソルだけでなく、手先が着くまで待ちましょう。",
      en: "Reach targets ①–⑥ in order and hold the tip there for 0.3 seconds each. Wait for the arm tip, not just the cursor, to arrive.",
    },
    first: {
      ja: "画面をドラッグ、マウスを移動、または画面の矢印でカーソルを①へ。手先が追いつくまで待ちます。「肘反転」やEで肘の曲がる向きを変えられます。",
      en: "Drag on the canvas, move the mouse, or use the on-screen arrows to place the cursor on ①. Hold it there until the tip catches up.",
    },
    details: {
      ja: "逆運動学（IK：Inverse Kinematics）では、同じ手先位置に複数の関節角の組が対応することがあります。この平面2関節アームでは、通常、肘を曲げる向きの違う2つの解があります。リンク長や関節制限によって解がない目標もあります。腕が伸び切る特異点付近では、小さな手先移動に大きな関節角の変化が必要になることがあります。",
      en: "Inverse Kinematics (IK) can have several sets of joint angles for one tip position. This planar two-joint arm normally has two elbow configurations; link lengths and joint limits also make some targets unreachable. Near a fully extended configuration, a singularity, a small tip movement can require a large change in joint angles.",
    },
  },
  strings: {
    ja: {
      "status.start": "カーソルで手先目標を動かす。IK が関節角を解いて追従 (E で肘反転)",
      "status.next": "取得! 次はターゲット {n}/{total}",
      "status.clear": "IKで全ターゲット達成! Joint Teleopの記録があれば結果で比較できます",
      hint: "矢印・マウス・タップで十字を移動。E / RB で肘を反転。R でリセット。",
    },
    en: {
      "status.start": "Move the tip target; IK solves the joints to follow (E flips elbow)",
      "status.next": "Got it! Next: target {n}/{total}",
      "status.clear":
        "All targets reached via IK! Compare with Joint Teleop in the results if you have a record",
      hint: "Move the crosshair with arrows, mouse or touch. E / RB flips the elbow. R resets.",
    },
  },
  build: makeIkReach,
});
