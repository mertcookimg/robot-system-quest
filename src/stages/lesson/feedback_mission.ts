// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { stageColor } from "../../lib/stage_colors";
import { theme, themeColor } from "../../core/theme";

// feedback_mission: Feedback Mission
// Same map as feedforward_mission, but cleared via feedback control.
// Lets the player compare feedforward (cmd_vel + duration) vs feedback
// (odom + distance/angle) on the same problem.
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
  fmtTwist,
  COLORS,
  clearBackground,
} from "../../lib/draw";
import { Trail } from "../../lib/trail";
import { Particles } from "../../lib/particles";
import { setupBlockProgram, type BlockProgramHandle } from "../../lib/block_program";
import { formatPose, formatTwist } from "../../lib/hud";
import { t, tx } from "../../i18n";
import { MotionComparison, feedbackMotionCommand } from "../../lib/motion_comparison";
import {
  canvasAngularFromRos,
  createHeadingTracker,
  rosYawFromCanvas,
} from "../../lib/control_math";

const PX_PER_M = 100;
const ROBOT_R = 14;
const TOPIC_CMD = "/robot/manual_control/cmd_vel";
const TOPIC_ODOM = "/robot/odometry/odometry";

// Same map as feedforward_mission.
const START = { x: 80, y: 80, theta: 0 };
const GOAL = { x: 720, y: 420, r: 32 };
const walls = [
  { x: 230, y: 130, w: 24, h: 280 },
  { x: 420, y: 110, w: 24, h: 280 },
  { x: 600, y: 200, w: 24, h: 250 },
];

type Block =
  | { kind: "go_straight"; distance: number; velocity: number }
  | { kind: "turn_left"; angle: number; yawrate: number }
  | { kind: "turn_right"; angle: number; yawrate: number };

interface BlockRuntime {
  block: Block;
  start: (rx: number, ry: number, ryaw: number) => void;
  step: (rx: number, ry: number, ryaw: number) => { v: number; wRos: number; done: boolean };
}

function makeRuntime(b: Block): BlockRuntime {
  switch (b.kind) {
    case "go_straight": {
      let x0 = 0,
        y0 = 0;
      return {
        block: b,
        start: (rx, ry) => {
          x0 = rx;
          y0 = ry;
        },
        step: (rx, ry) => {
          const dist = Math.hypot(rx - x0, ry - y0) / PX_PER_M;
          if (dist < b.distance) return { v: b.velocity * PX_PER_M, wRos: 0, done: false };
          return { v: 0, wRos: 0, done: true };
        },
      };
    }
    case "turn_left": {
      let turned = createHeadingTracker(0);
      return {
        block: b,
        start: (_rx, _ry, ryaw) => {
          turned = createHeadingTracker(ryaw);
        },
        step: (_rx, _ry, ryaw) => {
          // Unwrapped turn so 180° and larger angles finish. A left turn
          // decreases the canvas heading.
          const d = -turned(ryaw);
          const target = b.angle * (Math.PI / 180);
          if (d < target) return { v: 0, wRos: Math.abs(b.yawrate), done: false };
          return { v: 0, wRos: 0, done: true };
        },
      };
    }
    case "turn_right": {
      let turned = createHeadingTracker(0);
      return {
        block: b,
        start: (_rx, _ry, ryaw) => {
          turned = createHeadingTracker(ryaw);
        },
        step: (_rx, _ry, ryaw) => {
          const d = turned(ryaw);
          const target = b.angle * (Math.PI / 180);
          if (d < target) return { v: 0, wRos: -Math.abs(b.yawrate), done: false };
          return { v: 0, wRos: 0, done: true };
        },
      };
    }
  }
}

export function makeFeedbackMission(): Stage {
  let g!: GameContext;
  const robot = { x: START.x, y: START.y, theta: START.theta };
  const particles = new Particles();
  const trail = new Trail({ max: 350, interval: 0.04 });
  let program: Block[] = [];
  let runtime: BlockRuntime[] = [];
  let runIdx = -1;
  let blockT = 0;
  let isRunning = false;
  let elapsed = 0;
  let pubAcc = 0;
  let bumpFlash = 0;
  let runCount = 0;
  let cleared = false;
  let lastV = 0;
  let lastW = 0;

  let editorEl: HTMLElement | null = null;
  let statusBadgeEl: HTMLElement | null = null;
  let bp: BlockProgramHandle | null = null;
  const comparison = new MotionComparison(PX_PER_M);

  function setStatusBadge(text: string, kind: "" | "running" | "success" | "error") {
    if (!statusBadgeEl) return;
    statusBadgeEl.textContent = text;
    statusBadgeEl.classList.remove("running", "success", "error");
    if (kind) statusBadgeEl.classList.add(kind);
  }

  function reset() {
    comparison.cancel();
    robot.x = START.x;
    robot.y = START.y;
    robot.theta = START.theta;
    particles.reset();
    trail.reset();
    runIdx = -1;
    blockT = 0;
    isRunning = false;
    elapsed = 0;
    pubAcc = 0;
    bumpFlash = 0;
    cleared = false;
    lastV = 0;
    lastW = 0;
    g.ghost.startRecording();
    setStatusBadge("idle", "");
    g.setStatus(t("fb_mission.tip"), "");
    refreshProgramUI();
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    statusBadgeEl = document.getElementById("be-status");
    if (editorEl) editorEl.style.display = "";

    if (program.length === 0 && runCount === 0) {
      // Default sample: gets partway, dodging walls but not reaching the GOAL.
      program.push(
        { kind: "go_straight", distance: 1.5, velocity: 0.5 },
        { kind: "turn_right", angle: 90, yawrate: 0.6 },
        { kind: "go_straight", distance: 3.0, velocity: 0.5 },
      );
    }

    comparison.mount();
    bp = setupBlockProgram<Block>({
      program,
      paletteHint: t("fb_mission.palette_hint"),
      blockKinds: [
        {
          kind: "go_straight",
          label: "go_straight",
          args: "distance, velocity",
          defaults: () => ({ kind: "go_straight", distance: 1.0, velocity: 0.5 }),
          params: (b) =>
            b.kind === "go_straight"
              ? [
                  { key: "distance", value: b.distance, step: 0.1, unit: "m" },
                  { key: "velocity", value: b.velocity, step: 0.05, unit: "m/s" },
                ]
              : [],
        },
        {
          kind: "turn_left",
          label: "turn_left",
          args: "angle, yawrate",
          defaults: () => ({ kind: "turn_left", angle: 90, yawrate: 0.6 }),
          params: (b) =>
            b.kind === "turn_left"
              ? [
                  { key: "angle", value: b.angle, step: 5, unit: "°" },
                  { key: "yawrate", value: b.yawrate, step: 0.1, unit: "rad/s" },
                ]
              : [],
        },
        {
          kind: "turn_right",
          label: "turn_right",
          args: "angle, yawrate",
          defaults: () => ({ kind: "turn_right", angle: 90, yawrate: 0.6 }),
          params: (b) =>
            b.kind === "turn_right"
              ? [
                  { key: "angle", value: b.angle, step: 5, unit: "°" },
                  { key: "yawrate", value: b.yawrate, step: 0.1, unit: "rad/s" },
                ]
              : [],
        },
      ],
      isRunning: () => isRunning,
      runIdx: () => runIdx,
      onRun: () => onRun(),
      onStop: () => onStop(),
      onClear: () => {
        onStop();
        comparison.clear();
        program.length = 0;
      },
      onChange: () => {
        if (isRunning) comparison.cancel("edited");
      },
    });

    reset();
  }

  function dispose() {
    comparison.dispose();
    if (editorEl) editorEl.style.display = "none";
    bp?.dispose();
    bp = null;
  }

  function refreshProgramUI() {
    bp?.refresh();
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

  function onRun() {
    if (program.length === 0) {
      g.setStatus(t("block.empty"), "var(--warn)");
      return;
    }
    runCount++;
    robot.x = START.x;
    robot.y = START.y;
    robot.theta = START.theta;
    particles.reset();
    trail.reset();
    elapsed = 0;
    g.ghost.startRecording();
    bumpFlash = 0;
    cleared = false;
    runtime = program.map(makeRuntime);
    runIdx = 0;
    const first = program[0];
    // The mission takes the yaw-rate magnitude and derives its sign from
    // the turn block; record the command actually sent by this controller.
    comparison.begin(
      feedbackMotionCommand(
        first.kind === "go_straight" ? first : { ...first, yawrate: Math.abs(first.yawrate) },
      ),
      robot,
    );
    blockT = 0;
    isRunning = true;
    runtime[0].start(robot.x, robot.y, robot.theta);
    setStatusBadge("running", "running");
    g.sfx.click();
    g.setStatus(t("block.running_feedback", { n: runtime.length }), "");
    refreshProgramUI();
  }

  function onStop() {
    comparison.cancel();
    if (!isRunning) return;
    isRunning = false;
    lastV = 0;
    lastW = 0;
    setStatusBadge("aborted", "error");
    g.setStatus(t("block.stop_aborted"), "var(--warn)");
    refreshProgramUI();
  }

  function programFinished(success: boolean, err?: string) {
    comparison.cancel();
    isRunning = false;
    lastV = 0;
    lastW = 0;
    if (success) {
      cleared = true;
      setStatusBadge("success", "success");
      g.shake(0.5);
      particles.burst(robot.x, robot.y, COLORS.OK, 36);
      const blockCount = runtime.length;
      const stars = blockCount <= 4 ? 3 : blockCount <= 6 ? 2 : 1;
      const stats = `Blocks <b>${blockCount}</b><br>` + `Time   <b>${elapsed.toFixed(2)} s</b>`;
      const timeSeconds = elapsed;
      g.setTimeout(() => {
        g.sfx.clear();
        g.showClear(stars, stats, { timeSeconds });
      }, 500);
    } else {
      setStatusBadge(err ?? "error", "error");
      g.sfx.bump();
      g.setStatus(err ?? t("block.error"), "var(--danger)");
    }
    refreshProgramUI();
  }

  function update(dt: number) {
    particles.update(dt);
    if (cleared) return;
    elapsed += dt;
    if (bumpFlash > 0) bumpFlash = Math.max(0, bumpFlash - dt);

    if (!isRunning) {
      g.setHud([
        `mode:    feedback editor`,
        `pose:    ${formatPose({ ...robot, theta: rosYawFromCanvas(robot.theta) }, { pxPerM: PX_PER_M })}`,
        `blocks:  ${program.length}`,
      ]);
      g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);
      return;
    }

    const cur = runtime[runIdx];
    if (!cur) {
      programFinished(false, "no current block");
      return;
    }

    blockT += dt;
    const r = cur.step(robot.x, robot.y, robot.theta);
    lastV = r.v;
    lastW = r.wRos;

    if (r.done) {
      if (runIdx === 0) comparison.finish();
      g.publish(TOPIC_CMD, fmtTwist(0, 0));
      runIdx++;
      if (runIdx >= runtime.length) {
        // Goal check.
        const dx = robot.x - GOAL.x;
        const dy = robot.y - GOAL.y;
        if (Math.hypot(dx, dy) <= GOAL.r) programFinished(true);
        else programFinished(false, "did not reach goal — extend program");
        return;
      }
      blockT = 0;
      runtime[runIdx].start(robot.x, robot.y, robot.theta);
      refreshProgramUI();
    } else {
      // Physics step.
      robot.theta += canvasAngularFromRos(r.wRos) * dt;
      const nx = robot.x + r.v * Math.cos(robot.theta) * dt;
      const ny = robot.y + r.v * Math.sin(robot.theta) * dt;

      // Collision → reset.
      if (!canMoveTo(nx, ny)) {
        bumpFlash = 1;
        const blockNum = runIdx + 1;
        g.shake(0.4);
        particles.burst(robot.x, robot.y, "#be2949", 22, 220);
        programFinished(false, `collision at block ${blockNum} — reset`);
        robot.x = START.x;
        robot.y = START.y;
        robot.theta = START.theta;
        trail.reset();
        return;
      }

      robot.x = nx;
      robot.y = ny;

      if (runIdx === 0) comparison.observe(robot, dt);
      trail.update(dt, robot.x, robot.y);
      pubAcc += dt;
      if (pubAcc > 1 / 10) {
        pubAcc = 0;
        g.publish(TOPIC_CMD, fmtTwist(r.v / PX_PER_M, r.wRos));
        g.publish(
          TOPIC_ODOM,
          `nav_msgs/msg/Odometry pose:(x=${(robot.x / PX_PER_M).toFixed(2)} y=${((H - robot.y) / PX_PER_M).toFixed(2)} yaw=${rosYawFromCanvas(robot.theta).toFixed(2)})`,
        );
      }

      // Goal (any contact during execution counts).
      const gdx = robot.x - GOAL.x;
      const gdy = robot.y - GOAL.y;
      if (Math.hypot(gdx, gdy) <= GOAL.r) {
        programFinished(true);
        return;
      }
    }

    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    g.setHud([
      `mode:     feedback running`,
      `block:    [${runIdx + 1}/${runtime.length}] ${cur.block.kind}`,
      `odom:     ${formatPose({ ...robot, theta: rosYawFromCanvas(robot.theta) }, { pxPerM: PX_PER_M })}`,
      `cmd_vel:  ${formatTwist({ v: lastV, w: lastW }, { pxPerM: PX_PER_M })}`,
    ]);
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);

    // Walls.
    for (const wall of walls) {
      c.fillStyle = themeColor("#aabcd4", stageColor("rgba(170, 188, 212, 0.75)"));
      c.strokeStyle = themeColor(theme.fgDim, stageColor("rgba(88, 106, 130, 0.5)"));
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(wall.x, wall.y, wall.w, wall.h, 4);
      c.fill();
      c.stroke();
    }

    drawZone(c, GOAL, "#087764", "GOAL", elapsed);

    // Start marker.
    c.save();
    c.strokeStyle = themeColor(theme.accent, stageColor("rgba(7, 95, 147, 0.45)"));
    c.lineWidth = 1.5;
    c.setLineDash([4, 4]);
    c.beginPath();
    c.arc(START.x, START.y, 18, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = theme.accent;
    c.font = "700 12px ui-monospace, monospace";
    c.textAlign = "center";
    c.fillText("START", START.x, START.y - 24);
    c.restore();

    // Trail.
    trail.draw(c, 0.65);
    particles.draw(c);

    g.ghost.draw(c, elapsed, elapsed);

    c.save();
    c.translate(robot.x, robot.y);
    c.rotate(robot.theta);
    drawRobotBody(c, bumpFlash, elapsed);
    drawRobotLabel(c);
    c.restore();

    drawTimer(c, elapsed, g.getBestTime());
    drawHint(c, t("fb_mission.hint"));
  }

  return {
    id: "feedback_mission",
    name: "Feedback Mission",
    learningHint: () =>
      program.length === 0
        ? {
            ja: "プログラムが空です。BLOCKSから1つ追加し、値を決めてRUNを押してください。",
            en: "The program is empty. Add a block from BLOCKS, set its values, then press RUN.",
          }
        : comparison.hint(),
    lesson: "Feedback Mission",
    lessonCmd: "ros2 topic echo /robot/odometry/odometry",
    ros2: {
      title: tx(
        "Feedback Mission — Odometryのフィードバックで壁を避けてGOALへ",
        "Feedback Mission — dodge walls and reach GOAL via odom feedback",
      ),
      summary:
        "feedforward_mission（Feedforward Mission）と同じマップ・障害物・GOALを、" +
        "今度はFeedforward（cmd_vel + duration）ではなくFeedback（go_straight + odom）で攻略します。" +
        "このレッスンでは外乱を加えず、時間ではなくOdometryで移動距離と旋回角度を測り、" +
        "それぞれの目標値へ到達した時点で指令を止めます。",
      msgTypes: ["geometry_msgs/msg/Twist", "nav_msgs/msg/Odometry"],
      cli: [
        "ros2 topic echo /robot/odometry/odometry",
        "ros2 topic echo /robot/manual_control/cmd_vel",
        "ros2 topic info /robot/odometry/odometry",
      ],
      python: `# feedback_controller と同じ robot_feedback_control.py を使う
# 例：壁を避ける経路
n = RobotFeedbackControl()
n.go_straight(2.0, velocity=0.5)
n.turn_right(90)
n.go_straight(3.0, velocity=0.5)
n.turn_left(90)
n.go_straight(4.5, velocity=0.5)
# ...壁の配置に合わせて続ける`,
      realWorld: tx(
        "このレッスンには外乱がないため、Feedforward Missionと結果が似る場合があります。Odometryによる停止判定では、時間だけで止める方法と異なり移動量の推定値を利用します。ただし、車輪エンコーダー由来のOdometryだけではスリップを補正できません。実機では必要に応じてIMUやLiDARなどの情報を融合します。",
        "This lesson adds no disturbance, so its result may resemble Feedforward Mission. Odometry-based stopping uses an estimate of motion rather than time alone, but wheel-encoder odometry cannot correct wheel slip by itself. Physical robots may fuse IMU, LiDAR, or other sensors when needed.",
      ),
      state: {
        nodes: ["/robot_feedback_control", "/robot_node"],
        topics: [
          {
            name: "/robot/manual_control/cmd_vel",
            type: "geometry_msgs/msg/Twist",
            pub: ["/robot_feedback_control"],
            sub: ["/robot_node"],
          },
          {
            name: "/robot/odometry/odometry",
            type: "nav_msgs/msg/Odometry",
            pub: ["/robot_node"],
            sub: ["/robot_feedback_control"],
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
  order: 8,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "各動作の移動量を確かめながら、自分で決めた経路を進みます。",
        en: "Follow your planned route, checking displacement at each move.",
      },
      steps: [
        {
          icon: "settings",
          title: {
            ja: "距離と角度を決める",
            en: "Plan each move",
          },
          text: {
            ja: "直進と左右の旋回を順に並べる。",
            en: "Arrange straight moves, left turns, and right turns.",
          },
        },
        {
          icon: "sense",
          title: {
            ja: "移動量を確かめる",
            en: "Check displacement",
          },
          text: {
            ja: "目標に達したら次のブロックへ進む。",
            en: "Advance when the distance or angle reaches its target.",
          },
        },
        {
          icon: "goal",
          title: {
            ja: "壁を回ってGOALへ",
            en: "Navigate around walls",
          },
          text: {
            ja: "軌跡を見て、距離・角度・順番を見直す。",
            en: "Inspect the trail and revise distances, angles, or order.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "フィードバック実践 — 距離と角度で壁を避ける",
      en: "Feedback mission — navigate by displacement",
    },
    learn: {
      ja: "進む距離と曲がる角度を指定し、Odometryで移動量を確かめて次の動作へ進みます。壁を避ける順序は自分で組み立てます。時間で動かす方法と比べてみましょう。",
      en: "Specify distances and turning angles. Odometry determines when each target is reached and the next move starts. Plan the wall-avoidance sequence yourself and compare it with timed motion.",
    },
    goal: {
      ja: "直進と左右の旋回ブロックを組み合わせ、壁に当たらずGOALに入るとクリアです。",
      en: "Combine straight moves with left and right turns to enter GOAL without hitting a wall.",
    },
    first: {
      ja: "初期プログラムで▶ RUN。先頭のgo_straightのdistance（距離）だけを変え、再びRUNして曲がり始める場所を比べましょう。",
      en: "Press ▶ RUN with the initial program. Change only distance in the first go_straight, run again, and compare where the first turn begins.",
    },
    details: {
      ja: "フィードバックに使うのは、各動作を終えるための距離・角度です。壁の位置を検出したり、経路からのずれを連続修正したりする制御は含みません。この教材は外からの影響を加えず、正確な位置・向きをOdometryとして使います。実機では移動量の推定誤差や停止までの移動も考える必要があります。",
      en: "Feedback here supplies the distance and angle for deciding when each move ends. It does not detect walls or continuously correct route deviations. This simulation has no added disturbances and supplies exact pose as odometry. Real robots also need to account for estimation error and motion before coming to a stop.",
    },
  },
  build: makeFeedbackMission,
});
