// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { timedLessonStars } from "../../lib/lesson_stars";
import { lessonFlow } from "../../learning/lesson_flow";
import { stageColor } from "../../lib/stage_colors";
import { type Stage, type GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { clearBackground, drawGrid, drawTimer, drawHint } from "../../lib/draw";
import { Particles } from "../../lib/particles";
import { formatSeconds } from "../../lib/hud";
import {
  ARM,
  fk,
  drawArm,
  drawWorkspace,
  clampAngle,
  atLimit,
  COURSE_TARGETS,
  REACH_RADIUS,
  REACH_DWELL,
} from "../../lib/arm";
import * as armpad from "../../lib/armpad";
import { drawJointGuide } from "../../lib/arm_guidance";
import { JOINT_KEYS, jointDirection } from "../../lib/joint_keys";
import { showJointInput } from "../../lib/touchpad";
import { withA, theme, themeColor } from "../../core/theme";
import { t, tx } from "../../i18n";

const DEG = Math.PI / 180;
const ORB_R = 16;

export function makeJointTeleop(): Stage {
  let g!: GameContext;
  const particles = new Particles();

  let q1 = 0,
    q2 = 0; // joint angles (rad)
  let v1 = 0,
    v2 = 0; // last applied joint velocities (rad/s) — for HUD
  let dq1 = 0,
    dq2 = 0;
  let precise = false;
  let activeIdx = 0;
  let dwell = 0;
  let elapsed = 0;
  let cleared = false;
  let pubAcc = 0;
  let flash1 = 0,
    flash2 = 0; // limit-flash timers per joint
  let wasLim1 = false,
    wasLim2 = false;

  function reset() {
    q1 = 100 * DEG;
    q2 = -90 * DEG;
    v1 = 0;
    v2 = 0;
    dq1 = dq2 = 0;
    precise = false;
    showJointInput(0, 0, false);
    activeIdx = 0;
    dwell = 0;
    elapsed = 0;
    cleared = false;
    pubAcc = 0;
    flash1 = flash2 = 0;
    wasLim1 = wasLim2 = false;
    particles.reset();
    armpad.reset();
    g.setStatus(t("joint_teleop.status.start"), "");
  }

  function init(ctx: GameContext) {
    g = ctx;
    reset();
  }

  function dispose() {
    g.canvas.style.cursor = "";
    armpad.reset();
  }

  function update(dt: number) {
    particles.update(dt);
    if (flash1 > 0) flash1 = Math.max(0, flash1 - dt);
    if (flash2 > 0) flash2 = Math.max(0, flash2 - dt);
    if (cleared) return;

    armpad.poll();

    const k = g.keys;
    dq1 = jointDirection(k, JOINT_KEYS[0]);
    dq2 = jointDirection(k, JOINT_KEYS[1]) - armpad.rightStickY();
    dq2 = Math.max(-1, Math.min(1, dq2));

    if (elapsed > 0 || dq1 || dq2) elapsed += dt;
    precise = k.has("shift") || k.has("x");
    showJointInput(dq1, dq2, precise);
    const speed = ARM.maxJointSpeed * (precise ? 0.35 : 1);

    const q1raw = q1 + dq1 * speed * dt;
    const q2raw = q2 + dq2 * speed * dt;
    const nq1 = clampAngle(q1raw, ARM.q1Min, ARM.q1Max);
    const nq2 = clampAngle(q2raw, ARM.q2Min, ARM.q2Max);
    v1 = (nq1 - q1) / dt;
    v2 = (nq2 - q2) / dt;
    q1 = nq1;
    q2 = nq2;

    // ── Limit feedback: bump + flash only on the frame we hit a wall ──
    const lim1 = atLimit(q1, ARM.q1Min, ARM.q1Max) && Math.abs(dq1) > 0;
    const lim2 = atLimit(q2, ARM.q2Min, ARM.q2Max) && Math.abs(dq2) > 0;
    if (lim1 && !wasLim1) {
      flash1 = 0.35;
      g.sfx.bump();
      g.shake();
    }
    if (lim2 && !wasLim2) {
      flash2 = 0.35;
      g.sfx.bump();
      g.shake();
    }
    wasLim1 = lim1;
    wasLim2 = lim2;

    // ── Target dwell / collect ──
    const { ee } = fk(q1, q2);
    const tgt = COURSE_TARGETS[activeIdx];
    if (tgt && Math.hypot(ee.x - tgt.x, ee.y - tgt.y) <= REACH_RADIUS) {
      dwell += dt;
      if (dwell >= REACH_DWELL) {
        particles.burst(tgt.x, tgt.y, "#087764", 26, 200);
        g.sfx.pickup();
        activeIdx++;
        dwell = 0;
        if (activeIdx >= COURSE_TARGETS.length) return finish();
        g.setStatus(
          t("joint_teleop.status.next", { n: activeIdx + 1, total: COURSE_TARGETS.length }),
          "var(--accent)",
        );
      }
    } else if (dwell > 0) {
      dwell = 0;
    }

    // ── Publish /joint_states at 10 Hz ──
    pubAcc += dt;
    if (pubAcc > 0.1) {
      pubAcc = 0;
      g.publish(
        "/joint_states",
        `sensor_msgs/msg/JointState name:[shoulder,elbow] position:[${q1.toFixed(2)}, ${q2.toFixed(2)}] velocity:[${v1.toFixed(2)}, ${v2.toFixed(2)}]`,
      );
    }

    g.setHud([
      `name:     [shoulder, elbow]`,
      `position: [${q1.toFixed(2)}, ${q2.toFixed(2)}] rad`,
      `velocity: [${v1.toFixed(2)}, ${v2.toFixed(2)}] rad/s`,
      `target:   ${Math.min(activeIdx + 1, COURSE_TARGETS.length)} / ${COURSE_TARGETS.length}`,
      `elapsed:  ${formatSeconds(elapsed)}`,
    ]);
  }

  function finish() {
    cleared = true;
    dq1 = dq2 = 0;
    showJointInput(0, 0, false);
    const stars = timedLessonStars("joint_teleop", elapsed);
    g.setStatus(t("joint_teleop.status.clear"), "var(--ok)");
    g.awardStars(
      stars,
      `Time      <b>${elapsed.toFixed(2)} s</b><br>` +
        `Targets   <b>${COURSE_TARGETS.length} / ${COURSE_TARGETS.length}</b><br>` +
        `Control   <b>joint space</b>`,
      undefined,
      { timeSeconds: elapsed },
    );
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);
    drawWorkspace(c);

    // Targets: collected checkmarks, active filled orb, upcoming outlined orbs.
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
        // dwell ring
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
    drawArm(c, q1, q2, {
      showGauges: true,
      limitHot: { q1: flash1 > 0, q2: flash2 > 0 },
    });

    drawJointGuide(c, q1, q2, dq1, dq2);
    drawTimer(c, elapsed, g.getBestTime());
    drawHint(
      c,
      dwell > 0
        ? tx("そのまま止めて、輪が一周するまで待とう。", "Stay still until the ring fills.")
        : wasLim1 || wasLim2
          ? tx(
              "関節の限界です。逆向きのキーで戻しましょう。",
              "Joint limit. Use the opposite key to turn back.",
            )
          : precise
            ? tx(
                "ゆっくり動きます。キーを離すと止まります。",
                "Slow mode. Release the movement keys to stop.",
              )
            : t("joint_teleop.hint"),
    );
  }

  return {
    id: "joint_teleop",
    name: "Joint Teleop",
    lesson: "JointState (FK)",
    lessonCmd: "ros2 topic echo /joint_states",
    ros2: {
      title: tx(
        "JointState — 各関節を直接動かして手先を運ぶ（順運動学）",
        "JointState — jog each joint directly and watch the tip (forward kinematics)",
      ),
      summary:
        "肩（q1）と肘（q2）の2関節を直接操作し、手先（End Effector）でターゲットに触れます。" +
        "関節角から手先位置は順運動学（FK）で決まり、根元側の関節を動かすと、その先のリンクも一緒に動きます。" +
        "各関節には可動範囲があり、上限または下限に達すると停止します。手先を狙った場所へ動かす難しさを体験し、次の逆運動学（ik_reach）につなげます。",
      msgTypes: ["sensor_msgs/msg/JointState"],
      cli: [
        "ros2 topic echo /joint_states",
        "ros2 topic hz /joint_states",
        "ros2 topic info /joint_states",
      ],
      python: `import rclpy
from rclpy.node import Node
from sensor_msgs.msg import JointState

class JointTeleop(Node):
    def __init__(self):
        super().__init__('joint_teleop')
        self.pub = self.create_publisher(JointState, '/joint_states', 10)
        self.q = [1.75, -1.57]  # [shoulder, elbow] rad
        self.create_timer(0.1, self.tick)

    def tick(self):
        msg = JointState()
        msg.name = ['shoulder', 'elbow']
        msg.position = self.q
        self.pub.publish(msg)

    # gamepad / keyboard callbacks integrate joint velocity into self.q,
    # clamped to each joint's limit — exactly like this stage.`,
      realWorld: tx(
        "実機では、ドライバーやjoint_state_broadcasterがエンコーダーなどから得た関節状態を/joint_statesへ配信します。robot_state_publisherは、その状態とURDF（Unified Robot Description Format）の機構モデルからリンク間のTFを計算し、RVizが表示に使います。JointStateは状態の報告であり、実機のモーターを動かす指令ではありません。",
        "On real hardware, a driver or joint_state_broadcaster publishes joint states obtained from encoders and other sources on /joint_states. robot_state_publisher combines them with the URDF (Unified Robot Description Format) kinematic model to compute link transforms for RViz. JointState reports state; it is not a motor command.",
      ),
      state: {
        nodes: ["/joint_teleop", "/robot_state_publisher"],
        topics: [
          {
            name: "/joint_states",
            type: "sensor_msgs/msg/JointState",
            pub: ["/joint_teleop"],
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
  order: 17,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "関節を動かした結果を、手先の位置で確かめます。",
        en: "Change joint angles and watch where the tip goes.",
      },
      steps: [
        {
          icon: "settings",
          title: {
            ja: "関節角を変える",
            en: "Change joint angles",
          },
          text: {
            ja: "肩と肘を別々に動かし、動き方を比べます。",
            en: "Move the shoulder and elbow separately to compare their effects.",
          },
        },
        {
          icon: "arm",
          title: {
            ja: "腕が動く",
            en: "Watch the arm",
          },
          text: {
            ja: "根元の関節を動かすと、その先も一緒に動きます。",
            en: "Moving a joint also moves the links beyond it.",
          },
        },
        {
          icon: "goal",
          title: {
            ja: "手先を目標へ",
            en: "Reach each target",
          },
          text: {
            ja: "手先を目標に重ね、0.3秒間保ちます。",
            en: "Keep the tip on the target for 0.3 seconds.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "肩と肘を動かして、手先を運ぶ",
      en: "Move the joints, guide the tip",
    },
    learn: {
      ja: "肩を動かすと腕全体が、肘を動かすとその先が動きます。関節角を変えたときの手先の動きを観察し、順運動学の考え方をつかみましょう。",
      en: "Moving the shoulder moves the whole arm; moving the elbow moves the forearm. Watch how joint angles set the tip position: this is forward kinematics.",
    },
    goal: {
      ja: "手先を①〜⑥の目標へ順番に重ね、それぞれ0.3秒間保つとクリアです。",
      en: "Hold the tip on each target, ①–⑥ in order, for 0.3 seconds to clear.",
    },
    first: {
      ja: "← → で肩、↑ ↓ で肘を回します。まず ← で肩を少し回し、↑ で肘を伸ばして①へ。画面の矢印でも操作できます。",
      en: "Use ← → for the shoulder and ↑ ↓ for the elbow. Tap ←, then hold ↑ to extend the arm toward ①. You can also use the on-screen arrows.",
    },
    details: {
      ja: "腕の棒状の部分をリンクと呼びます。この2関節アームでは、リンクの長さと肩・肘の角度から手先の位置が決まります。根元側の関節を動かすと、その先のリンクも動きます。各関節には動かせる範囲の制限があります。ROS 2のJointStateは、関節の位置・速度などの状態を表すメッセージです。",
      en: "The rigid arm sections are called links. In this two-joint arm, link lengths and shoulder/elbow angles determine tip position. Moving a joint near the base also moves downstream links. Each joint has a movement limit. The ROS 2 JointState message describes joint states such as position and velocity.",
    },
  },
  strings: {
    ja: {
      "status.start": "肩は ← →、肘は ↑ ↓。手先を①に合わせて止めよう。",
      "status.next": "取得! 次はターゲット {n}/{total}",
      "status.clear": "全ターゲット制覇! 関節空間で手先を運びきった",
      hint: "← → で肩、↑ ↓ で肘。離すと停止。Shift でゆっくり。",
    },
    en: {
      "status.start": "Shoulder ← →, elbow ↑ ↓. Hold the tip on target ①.",
      "status.next": "Got it! Next: target {n}/{total}",
      "status.clear": "All targets cleared — you carried the tip through joint space!",
      hint: "← → shoulder · ↑ ↓ elbow. Release to stop. Hold Shift to slow down.",
    },
  },
  build: makeJointTeleop,
});
