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
  diagram: `
<svg viewBox="0 0 420 120" role="img" aria-label="feedback closed loop on a wall map">
  <defs>
    <marker id="ld-feedback_mission-arrow-cmd" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="light-dark(#087764, #5eead4)"/>
    </marker>
    <marker id="ld-feedback_mission-arrow-odom" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="light-dark(#925b00, #fbbf24)"/>
    </marker>
  </defs>
  <rect x="8" y="14" width="148" height="92" rx="8" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#075f93, #7dd3fc)" stroke-width="1.5"/>
  <text x="82" y="32" text-anchor="middle" fill="light-dark(#075f93, #7dd3fc)" font-family="ui-monospace, monospace" font-size="12" font-weight="700">controller</text>
  <text x="82" y="50" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="10">closed loop</text>
  <line x1="22" y1="76" x2="142" y2="76" stroke="light-dark(#586a82, #a4b5cd)" stroke-width="1" stroke-dasharray="3 2"/>
  <circle cx="22" cy="76" r="2.5" fill="light-dark(#586a82, #a4b5cd)"/>
  <circle cx="142" cy="76" r="3" fill="light-dark(#087764, #5eead4)"/>
  <circle r="3.5" fill="light-dark(#925b00, #fbbf24)">
    <animateMotion dur="2.4s" repeatCount="indefinite" path="M 22 76 L 142 76"/>
  </circle>
  <text x="82" y="98" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="9">go_straight / turn</text>
  <!-- mini map -->
  <rect x="184" y="14" width="228" height="92" rx="8" fill="light-dark(#f1f5fb, #131f35)" stroke="light-dark(#b8c8dc, #627895)"/>
  <rect x="240" y="28" width="14" height="64" fill="light-dark(#8298b4, #4a6080)" stroke="light-dark(#586a82, #a4b5cd)" stroke-width="0.5"/>
  <rect x="328" y="28" width="14" height="64" fill="light-dark(#8298b4, #4a6080)" stroke="light-dark(#586a82, #a4b5cd)" stroke-width="0.5"/>
  <rect x="196" y="78" width="20" height="16" rx="2" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#075f93, #7dd3fc)" stroke-width="1.5"/>
  <circle cx="201" cy="84" r="1.5" fill="light-dark(#075f93, #7dd3fc)"/>
  <circle cx="211" cy="84" r="1.5" fill="light-dark(#075f93, #7dd3fc)"/>
  <path d="M 206 80 Q 230 30 248 30 L 320 30 Q 342 30 342 60 Q 342 86 396 86" fill="none" stroke="light-dark(#087764, #5eead4)" stroke-width="1.5" stroke-dasharray="3 2"/>
  <line x1="396" y1="88" x2="396" y2="60" stroke="light-dark(#925b00, #fbbf24)" stroke-width="1.5"/>
  <polygon points="396,60 410,66 396,72" fill="light-dark(#be2949, #fda4af)"/>
</svg>
`,
  lessonModal: {
    title: {
      ja: "Feedbackミッション — 閉ループ制御で同じマップに挑戦",
      en: "Feedback mission — same map, closed loop",
    },
    learn: {
      ja: "進む距離と曲がる角度を指定して、壁のあるコースを走ります。移動量の推定（Odometry）を読み、指定した量に達すると次の動作へ進みます。時間で動かすLessonと、動作を終えるために使う情報を比べましょう。",
      en: "Specify distances and turning angles to navigate a course with walls. Each block reads estimated movement (odometry) and advances to the next block once its target is reached. Compare this stopping information with the lesson that uses elapsed time.",
    },
    goal: {
      ja: "go_straight / turn_left / turn_rightだけを使って壁を避け、GOALに到達しましょう。",
      en: "Use only go_straight / turn_left / turn_right to dodge the walls and reach GOAL.",
    },
    first: {
      ja: "go_straightでdistance（進む距離）、turn_leftまたはturn_rightでangle（曲がる角度）を指定します。ブロックを並べて▶ RUNを押し、まず最初の直進の距離だけを調整しましょう。",
      en: "Set distance in go_straight and angle in turn_left or turn_right. Arrange the blocks, press ▶ RUN, and first adjust only the initial straight-move distance.",
    },
    details: {
      ja: "フィードバックに使うのは、各動作を終えるための距離・角度です。壁の位置を検出したり、経路からのずれを連続修正したりする制御は含みません。この教材は外からの影響を加えず、正確な位置・向きをOdometryとして使います。実機では移動量の推定誤差や停止までの移動も考える必要があります。",
      en: "Feedback here supplies the distance and angle for deciding when each move ends. It does not detect walls or continuously correct route deviations. This simulation has no added disturbances and supplies exact pose as odometry. Real robots also need to account for estimation error and motion before coming to a stop.",
    },
  },
  build: makeFeedbackMission,
});
