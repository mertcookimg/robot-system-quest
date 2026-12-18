// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// feedforward_controller: Feedforward
// Free-play learning stage with no obstacles or goal. Drive the robot
// using forward / rotate / wait blocks.
import { W, H, type Stage, type GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { lessonFlow } from "../../learning/lesson_flow";
import {
  drawGrid,
  drawRobotBody,
  drawRobotLabel,
  drawTimer,
  drawHint,
  fmtTwist,
  clearBackground,
} from "../../lib/draw";
import { Trail } from "../../lib/trail";
import { Particles } from "../../lib/particles";
import { setupStartDrag, type StartDragHandle } from "../../lib/start_drag";
import { setupModeToggle, type ModeToggleHandle } from "../../lib/mode_toggle";
import { setupBlockProgram, type BlockProgramHandle } from "../../lib/block_program";
import { formatPose, formatTwist } from "../../lib/hud";
import {
  TRIANGLE_SIDE_M,
  TRIANGLE_START,
  TriangleTracker,
  drawTriangleCourse,
  finishTriangleLesson,
} from "../../lib/triangle_course";
import { t, tx } from "../../i18n";
import { MotionComparison, timedMotionCommand } from "../../lib/motion_comparison";

const PX_PER_M = 100;
const ROBOT_R = 14;
const TOPIC_CMD = "/cmd_vel";
const TOPIC_ODOM = "/robot/odom";

// The initial position can be dragged.
const START = { ...TRIANGLE_START };

type Block = { kind: "cmd_vel"; linear: number; angular: number; duration: number };

interface Compiled {
  block: Block;
  duration: number;
  linearV: number; // px/s
  angularV: number; // rad/s
}

function compile(b: Block): Compiled {
  return {
    block: b,
    duration: Math.max(0, b.duration),
    linearV: b.linear * PX_PER_M,
    angularV: b.angular,
  };
}

export function makeFeedforwardController(): Stage {
  let g!: GameContext;
  const robot = { x: START.x, y: START.y, theta: START.theta };
  const particles = new Particles();
  const trail = new Trail({ max: 250 });
  let program: Block[] = [];
  let runtime: Compiled[] = [];
  let runIdx = -1;
  let blockT = 0;
  let isRunning = false;
  let elapsed = 0;
  let pubAcc = 0;
  let bumpFlash = 0;
  let runCount = 0;
  let cleared = false;
  let practice: ModeToggleHandle | null = null;
  let startDrag: StartDragHandle | null = null;
  let bp: BlockProgramHandle | null = null;
  const comparison = new MotionComparison(PX_PER_M);
  const triangle = new TriangleTracker();

  let editorEl: HTMLElement | null = null;
  let statusBadgeEl: HTMLElement | null = null;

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
    triangle.reset(robot.x, robot.y);
    g.ghost.startRecording();
    setStatusBadge("idle", "");
    g.setStatus(
      tx(
        "速度と時間だけで、ガイドと同じ正三角形を描きましょう",
        "Draw the triangle using only velocity and duration",
      ),
      "",
    );
    refreshProgramUI();
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    statusBadgeEl = document.getElementById("be-status");
    if (editorEl) editorEl.style.display = "";

    // Default sample (cmd_vel only: forward → right → forward).
    if (program.length === 0 && runCount === 0) {
      program.push(
        { kind: "cmd_vel", linear: 0.5, angular: 0.0, duration: 1.0 },
        { kind: "cmd_vel", linear: 0.0, angular: 1.0, duration: 1.0 },
      );
    }

    comparison.mount();
    bp = setupBlockProgram<Block>({
      program,
      paletteHint: tx(
        "開ループ：現在位置を見ずに linear・angular・duration を決めます",
        "Open loop: set linear, angular, and duration without reading pose",
      ),
      blockKinds: [
        {
          kind: "cmd_vel",
          label: "cmd_vel",
          args: "linear, angular, dur",
          defaults: () => ({ kind: "cmd_vel", linear: 0.5, angular: 0.0, duration: 1.0 }),
          params: (b) => [
            { key: "linear", value: b.linear, step: 0.1, unit: "m/s" },
            { key: "angular", value: b.angular, step: 0.1, unit: "rad/s" },
            { key: "duration", value: b.duration, step: 0.1, unit: "s" },
          ],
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

    practice = setupModeToggle("be-practice", {
      onLabel: tx("🔄 練習モード (RT)", "🔄 Practice (RT)"),
      offLabel: tx("△ 三角形チャレンジ (RT)", "△ Triangle challenge (RT)"),
      onTitle: tx(
        "軌跡を確認しながら、速度と時間を何度でも調整できます",
        "Inspect the path and adjust velocity and duration as often as you like",
      ),
      offTitle: tx(
        "1辺1.4mの正三角形を描き、始点へ戻るとクリアです",
        "Draw an equilateral triangle with 1.4 m sides and return to start to clear",
      ),
      onChange: (active) => {
        g.setStatus(
          active
            ? tx(
                "練習モード：クリア判定なしで試せます",
                "Practice mode: experiment without clear scoring",
              )
            : tx(
                "三角形チャレンジ：ガイドに沿って始点へ戻ろう",
                "Triangle challenge: follow the guide and return to start",
              ),
          active ? "var(--accent)" : "var(--ok)",
        );
      },
      click: () => g.sfx.click(),
    });
    startDrag = setupStartDrag(g, START, {
      robotR: ROBOT_R,
      isRunning: () => isRunning,
      onChange: () => {
        // While dragging or using MOVE-START, snap the robot to START and reset its heading.
        if (isRunning) return;
        robot.x = START.x;
        robot.y = START.y;
        robot.theta = START.theta;
        trail.reset();
      },
      statusOn: t("ff_controller.move_start_on"),
      statusOff: t("ff_controller.move_start_off"),
    });
    // The triangle comparison uses one shared, fixed start pose.
    startDrag.dispose();
    startDrag = null;

    refreshProgramUI();
    reset();
  }

  function dispose() {
    comparison.dispose();
    if (editorEl) editorEl.style.display = "none";
    practice?.dispose();
    practice = null;
    startDrag?.dispose();
    startDrag = null;
    bp?.dispose();
    bp = null;
  }

  // refreshProgramUI and paramsOf now live in lib/block_program; bp.refresh() replaces them.
  function refreshProgramUI() {
    bp?.refresh();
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
    triangle.reset(robot.x, robot.y);

    runtime = program.map(compile);
    runIdx = 0;
    comparison.begin(
      timedMotionCommand(program[0].linear, program[0].angular, program[0].duration),
      robot,
    );
    blockT = 0;
    isRunning = true;
    setStatusBadge("running", "running");
    g.sfx.click();
    g.setStatus(t("block.running", { n: runtime.length }), "");
    refreshProgramUI();
  }

  function onStop() {
    comparison.cancel();
    if (!isRunning) return;
    isRunning = false;
    setStatusBadge("aborted", "error");
    g.setStatus(t("block.stop_aborted"), "var(--warn)");
    refreshProgramUI();
  }

  function programDone() {
    isRunning = false;
    setStatusBadge("done", "success");
    refreshProgramUI();

    // Practice mode: update state only.
    if (practice?.isActive()) {
      g.setStatus(
        tx(
          "実行完了。軌跡を見て速度と時間を調整しましょう",
          "Run complete. Inspect the path, then adjust velocity and duration",
        ),
        "var(--ok)",
      );
      return;
    }

    // Challenge mode: check the triangle's corners, path and return to start.
    const result = triangle.result(robot.x, robot.y);
    cleared = finishTriangleLesson(g, result, elapsed, program.length);
    setStatusBadge(
      cleared ? "triangle complete" : "adjust and retry",
      cleared ? "success" : "error",
    );
  }

  function update(dt: number) {
    particles.update(dt);
    elapsed += dt;
    if (bumpFlash > 0) bumpFlash = Math.max(0, bumpFlash - dt);

    if (cleared) return;

    // START movement mode: move START with the gamepad, WASD, or arrow keys.
    startDrag?.tick(dt, W, H);

    if (!isRunning) {
      const mode = startDrag?.isMoveMode()
        ? "moving START (WASD / arrows / pad)"
        : practice?.isActive()
          ? "practice (free play)"
          : tx("三角形チャレンジ", "triangle challenge");
      g.setHud([
        `mode:    ${mode}`,
        `pose:    ${formatPose({ ...robot, theta: -robot.theta })}`,
        `blocks:  ${program.length}`,
        practice?.isActive()
          ? "task:    free trajectory practice"
          : `target:  ${TRIANGLE_SIDE_M.toFixed(1)} m × 3 / turn 120°`,
      ]);
      g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);
      return;
    }

    const cur = runtime[runIdx];
    if (!cur) {
      programDone();
      return;
    }

    blockT += dt;
    const lv = cur.linearV;
    const av = cur.angularV;
    // ROS yaw is counter-clockwise positive; Canvas y points downward.
    robot.theta -= av * dt;

    let nx = robot.x + lv * Math.cos(robot.theta) * dt;
    let ny = robot.y + lv * Math.sin(robot.theta) * dt;
    // Soft-clamp at the canvas edges (don't crash).
    nx = Math.max(ROBOT_R, Math.min(W - ROBOT_R, nx));
    ny = Math.max(ROBOT_R, Math.min(H - ROBOT_R, ny));
    robot.x = nx;
    robot.y = ny;
    triangle.observe(robot.x, robot.y);
    if (runIdx === 0) comparison.observe(robot, dt);

    trail.update(dt, robot.x, robot.y);
    pubAcc += dt;
    if (pubAcc > 1 / 10) {
      pubAcc = 0;
      g.publish(TOPIC_CMD, fmtTwist(lv / PX_PER_M, av));
      g.publish(
        TOPIC_ODOM,
        `nav_msgs/msg/Odometry x:${(robot.x / PX_PER_M).toFixed(3)} y:${((H - robot.y) / PX_PER_M).toFixed(3)} yaw:${(-robot.theta).toFixed(3)}`,
      );
    }

    if (blockT >= cur.duration) {
      if (runIdx === 0) comparison.finish();
      blockT = 0;
      runIdx++;
      if (runIdx >= runtime.length) {
        programDone();
        return;
      }
      refreshProgramUI();
    }

    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    g.setHud([
      `mode:     running`,
      `block:    [${runIdx + 1}/${runtime.length}] ${cur.block.kind}`,
      `t:        ${blockT.toFixed(2)} / ${cur.duration.toFixed(2)} s`,
      `pose:     ${formatPose({ ...robot, theta: -robot.theta })}`,
      `cmd_vel:  ${formatTwist({ v: lv, w: av }, { pxPerM: PX_PER_M })}`,
      `triangle: ${triangle.progress()}`,
    ]);
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);
    if (!practice?.isActive()) drawTriangleCourse(c);

    // Centered start marker; lib/start_drag handles dragging, MOVE-START, and arrow rendering.
    startDrag?.draw(c);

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
    drawHint(
      c,
      practice?.isActive()
        ? tx(
            "自由練習｜linear・angular・durationを変えて軌跡を観察",
            "Free practice — change linear, angular, and duration to observe the path",
          )
        : tx(
            "1辺 1.4 m・左に120° × 3｜距離 = 速度 × 時間",
            "1.4 m × 3 sides / turn left 120° — distance = velocity × time",
          ),
    );
  }

  return {
    id: "feedforward_controller",
    name: "Feedforward Controller",
    learningHint: () =>
      program.length === 0
        ? {
            ja: "プログラムが空です。BLOCKSから1つ追加し、値を決めてRUNを押してください。",
            en: "The program is empty. Add a block from BLOCKS, set its values, then press RUN.",
          }
        : comparison.hint(),
    lesson: "Feedforward",
    lessonCmd: `ros2 topic echo ${TOPIC_CMD}`,
    ros2: {
      title: tx(
        "Feedforward — 時間を基準に正三角形を描く",
        "Feedforward — draw an equilateral triangle by time",
      ),
      summary:
        "1辺1.4mの正三角形を、現在位置を測らずに描きます。" +
        "直進距離はlinear×duration、回転角はangular×durationから計算し、" +
        "あらかじめ組み立てたgeometry_msgs/msg/Twistを順番に/cmd_velへpublishします。",
      msgTypes: ["geometry_msgs/msg/Twist", "nav_msgs/msg/Odometry"],
      cli: [
        `ros2 topic echo ${TOPIC_CMD}`,
        `ros2 topic echo ${TOPIC_ODOM}`,
        `ros2 topic hz ${TOPIC_CMD}`,
      ],
      python: `import math, rclpy, time
from rclpy.node import Node
from geometry_msgs.msg import Twist

class Feedforward(Node):
    def __init__(self):
        super().__init__('feedforward_controller')
        self.pub = self.create_publisher(Twist, '${TOPIC_CMD}', 10)

    def cmd_vel(self, linear, angular, duration):
        """linear[m/s], angular[rad/s] を duration 秒間 publish"""
        msg = Twist()
        msg.linear.x = linear
        msg.angular.z = angular
        end = time.time() + duration
        while time.time() < end:
            self.pub.publish(msg)
            time.sleep(0.1)
        self.pub.publish(Twist())  # stop

# 例（REP-103: angular.z 正 = 反時計回り = 左旋回）:
# n = Feedforward()
# 1辺1.4m・外角120°の正三角形
# for _ in range(3):
#     n.cmd_vel(0.5, 0.0, 2.8)
#     n.cmd_vel(0.0, 1.0, math.radians(120))`,
      realWorld: tx(
        "実機ではタイヤ径や床の摩擦によって、同じ速度と時間でも三角形が閉じないことがあります。測定せずに動かす方法のシンプルさと限界を確認できます。",
        "On a real robot, wheel size and floor friction can keep the triangle from closing even with the same speed and time. This exposes both the simplicity and limits of motion without measurement.",
      ),
      state: {
        nodes: ["/feedforward_controller", "/robot_node"],
        topics: [
          {
            name: TOPIC_CMD,
            type: "geometry_msgs/msg/Twist",
            pub: ["/feedforward_controller"],
            sub: ["/robot_node"],
          },
          { name: TOPIC_ODOM, type: "nav_msgs/msg/Odometry", pub: ["/robot_node"], sub: [] },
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
  order: 5,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "速度と時間から動きを予想し、三角形の軌跡で確かめます。",
        en: "Predict motion from speed and time, then check the triangle trail.",
      },
      steps: [
        {
          icon: "settings",
          title: {
            ja: "速度と時間を決める",
            en: "Set speed and time",
          },
          text: {
            ja: "linear×durationで進む距離を予想。",
            en: "Predict distance with linear × duration.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "時間で切り替える",
            en: "Switch by time",
          },
          text: {
            ja: "現在位置を使わず、時間で次の動作へ。",
            en: "Each set duration ends the move, without checking position.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "三角形と見比べる",
            en: "Compare the triangle",
          },
          text: {
            ja: "1.4mの3辺をたどり、STARTへ戻る。",
            en: "Follow three 1.4 m sides and return to START.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "フィードフォワード — 時間で三角形を描く",
      en: "Feedforward — draw a triangle by time",
    },
    learn: {
      ja: "動く速さと時間を先に決める開ループ制御です。直進距離はlinear×duration、回転角はangular×durationで決まります。予定と軌跡を比べ、三角形を作りましょう。",
      en: "Plan motion using speed and time, without feeding position back into control. Distance is linear × duration; turn angle is angular × duration. Compare the plan with the trail.",
    },
    goal: {
      ja: "三角形チャレンジで1辺1.4mのガイドを3辺たどり、STARTへ戻って停止するとクリアです。直進と左へ120°の旋回を組み合わせます。",
      en: "In Triangle challenge, follow all three 1.4 m sides and stop back at START. Combine straight moves with 120° left turns.",
    },
    first: {
      ja: "初期ブロックのまま▶ RUN。次は先頭のcmd_velのlinear（直進速度）だけを0.5から1.0に変え、同じ時間で進む距離を比べましょう。",
      en: "Press ▶ RUN with the initial blocks. Then change only linear in the first cmd_vel from 0.5 to 1.0 and compare distance over the same duration.",
    },
    details: {
      ja: "rad（ラジアン）も角度の単位で、一周360°が2π radです。この教材のangularは1秒に回る角度（rad/s）なので、回転時間は「回転角[rad]÷angular」で求めます。速度と時間から必要な指令を決める考え方を使っていますが、実機では滑りや加減速によって計算どおりに進むとは限りません。",
      en: "A radian (rad) is an angle unit: a full turn, 360°, equals 2π rad. angular measures radians per second, so turn duration = angle in radians ÷ angular. This lesson calculates commands from a motion model; slip and acceleration on a real robot can make the outcome differ from that calculation.",
    },
  },
  build: makeFeedforwardController,
});
