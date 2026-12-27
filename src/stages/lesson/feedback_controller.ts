// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Based on robot_ros2_lecture / robot_feedback_control.py.
// Use odometry for straight-line distance and accumulate yaw changes across turns.
import { type Stage, type GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { lessonFlow } from "../../learning/lesson_flow";
import {
  drawGrid,
  drawRobotBody,
  drawRobotLabel,
  drawTimer,
  drawHint,
  clearBackground,
} from "../../lib/draw";
import { Trail } from "../../lib/trail";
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
import { MotionComparison } from "../../lib/motion_comparison";
import { MotionRun, PX_PER_M, type FeedbackBlock as Block } from "../../lib/motion_run";
import { fixedStep } from "../../lib/fixed_step";

const TOPIC_CMD = "/robot/manual_control/cmd_vel";
const TOPIC_ODOM = "/robot/odometry/odometry";

export function makeFeedbackController(): Stage {
  let g!: GameContext;
  const robot = { ...TRIANGLE_START };
  const trail = new Trail({ max: 350, interval: 0.04 });
  let program: Block[] = [];
  const simulation = fixedStep(update, 100);
  let isRunning = false;
  let elapsed = 0;
  let runCount = 0;
  let cleared = false;
  let practice: ModeToggleHandle | null = null;
  let bp: BlockProgramHandle | null = null;
  const comparison = new MotionComparison(PX_PER_M);
  const triangle = new TriangleTracker();

  let editorEl: HTMLElement | null = null;
  let statusBadgeEl: HTMLElement | null = null;

  const run = new MotionRun({
    robot,
    course: { triangle },
    comparison,
    trail,
    cmdTopic: TOPIC_CMD,
    odomTopic: TOPIC_ODOM,
  });

  function setStatusBadge(text: string, kind: "" | "running" | "success" | "error") {
    if (!statusBadgeEl) return;
    statusBadgeEl.textContent = text;
    statusBadgeEl.classList.remove("running", "success", "error");
    if (kind) statusBadgeEl.classList.add(kind);
  }

  function reset() {
    comparison.cancel();
    Object.assign(robot, TRIANGLE_START);
    trail.reset();
    run.reset();
    isRunning = false;
    elapsed = 0;
    simulation.reset();
    cleared = false;
    triangle.reset(robot.x, robot.y);
    g.ghost.startRecording();
    setStatusBadge("idle", "");
    g.setStatus(
      tx(
        "オドメトリで距離と角度を測り、同じ正三角形を描きましょう",
        "Draw the same triangle by measuring distance and angle with odometry",
      ),
      "",
    );
    bp?.refresh();
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    statusBadgeEl = document.getElementById("be-status");
    if (editorEl) editorEl.style.display = "";

    // Initial sample matches the lecture's main().
    if (program.length === 0 && runCount === 0) {
      program.push(
        { kind: "go_straight", distance: 1.0, velocity: 0.4 },
        { kind: "turn_left", angle: 90, yawrate: 0.7 },
      );
    }

    comparison.mount();
    bp = setupBlockProgram<Block>({
      program,
      operationHint: () => {
        if (isRunning)
          return tx(
            "実行中の数値も変更できます。STOP で停止。",
            "You can edit values during a run. Press STOP to halt.",
          );
        return runCount === 0
          ? tx(
              "RUN で上から順に実行。どこで止まるか見ましょう。",
              "Press RUN to play the blocks in order. Watch where each move ends.",
            )
          : tx(
              "直進は distance、回転は angle を変えて、もう一度 RUN。",
              "Change distance for a straight move or angle for a turn. Press RUN again.",
            );
      },
      paletteHint: tx(
        "閉ループ：Odometryを見て、目標距離・目標角度に達したら止めます",
        "Closed loop: use Odometry to stop at each target distance and angle",
      ),
      blockKinds: [
        {
          kind: "go_straight",
          label: "go_straight",
          args: "distance, velocity",
          defaults: () => ({ kind: "go_straight", distance: 1.0, velocity: 0.3 }),
          params: (b) =>
            b.kind === "go_straight"
              ? [
                  { key: "distance", value: b.distance, min: 0, step: 0.1, unit: "m" },
                  {
                    key: "velocity",
                    value: b.velocity,
                    min: -10,
                    max: 10,
                    step: 0.05,
                    unit: "m/s",
                  },
                ]
              : [],
        },
        {
          kind: "turn_left",
          label: "turn_left",
          args: "angle, yawrate",
          defaults: () => ({ kind: "turn_left", angle: 90, yawrate: 0.5 }),
          params: (b) =>
            b.kind === "turn_left"
              ? [
                  { key: "angle", value: b.angle, min: 0, step: 5, unit: "°" },
                  { key: "yawrate", value: b.yawrate, min: -20, max: 20, step: 0.1, unit: "rad/s" },
                ]
              : [],
        },
        {
          kind: "turn_right",
          label: "turn_right",
          args: "angle, yawrate",
          defaults: () => ({ kind: "turn_right", angle: 90, yawrate: 0.5 }),
          params: (b) =>
            b.kind === "turn_right"
              ? [
                  { key: "angle", value: b.angle, min: 0, step: 5, unit: "°" },
                  { key: "yawrate", value: b.yawrate, min: -20, max: 20, step: 0.1, unit: "rad/s" },
                ]
              : [],
        },
      ],
      isRunning: () => isRunning,
      runIdx: () => run.index,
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
        "軌跡と/robot/odometry/odometryを確認しながら、距離と角度を調整できます",
        "Inspect the path and /robot/odometry/odometry while adjusting distance and angle",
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
                "三角形チャレンジ：Odometryを見て始点へ戻ろう",
                "Triangle challenge: use Odometry and return to start",
              ),
          active ? "var(--accent)" : "var(--ok)",
        );
      },
      click: () => g.sfx.click(),
    });

    reset();
  }

  function dispose() {
    comparison.dispose();
    if (editorEl) editorEl.style.display = "none";
    practice?.dispose();
    practice = null;
    bp?.dispose();
    bp = null;
  }

  function onRun() {
    if (program.length === 0) {
      g.setStatus(t("block.empty"), "var(--warn)");
      return;
    }
    runCount++;
    Object.assign(robot, TRIANGLE_START);
    trail.reset();
    elapsed = 0;
    simulation.reset();
    g.ghost.startRecording();
    cleared = false;
    triangle.reset(robot.x, robot.y);
    run.start(program);
    isRunning = true;
    setStatusBadge("running", "running");
    g.sfx.click();
    g.setStatus(t("block.running_feedback", { n: run.length }), "");
    bp?.refresh();
  }

  function onStop() {
    comparison.cancel();
    if (!isRunning) return;
    isRunning = false;
    setStatusBadge("aborted", "error");
    g.setStatus(t("block.stop_aborted"), "var(--warn)");
    bp?.refresh();
  }

  function programDone() {
    isRunning = false;
    setStatusBadge("done", "success");
    bp?.refresh();

    // Practice mode: update state only, without showing the clear screen.
    if (practice?.isActive()) {
      g.setStatus(
        tx(
          "実行完了。軌跡とOdometryを見て距離・角度を調整しましょう",
          "Run complete. Inspect the path and Odometry, then adjust distance and angle",
        ),
        "var(--ok)",
      );
      return;
    }

    const result = triangle.result(robot.x, robot.y);
    cleared = finishTriangleLesson(g, result, elapsed, run.length);
    setStatusBadge(
      cleared ? "triangle complete" : "adjust and retry",
      cleared ? "success" : "error",
    );
  }

  function update(dt: number) {
    if (cleared) return;

    if (!isRunning) {
      elapsed += dt;
      g.setHud([
        "mode:    feedback editor",
        `pose:    ${formatPose({ ...robot, theta: -robot.theta }, { pxPerM: PX_PER_M })}`,
        `blocks:  ${program.length}`,
        practice?.isActive()
          ? "task:    free odometry practice"
          : `target:  ${TRIANGLE_SIDE_M.toFixed(1)} m × 3 / turn 120°`,
      ]);
      g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);
      return;
    }

    const previous = run.index;
    const status = run.advance(g, dt);
    elapsed = run.elapsed;
    if (status === "done") {
      programDone();
      return;
    }
    if (previous !== run.index) bp?.refresh();
    const cmd = run.command;

    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    // Values used for the progress readout.
    const inProgress = describeProgress(program[run.index]);
    g.setHud([
      `mode:     feedback running`,
      `block:    [${run.index + 1}/${run.length}] ${program[run.index].kind}`,
      `progress: ${inProgress}`,
      `odom:     ${formatPose({ ...robot, theta: -robot.theta }, { pxPerM: PX_PER_M })}`,
      `cmd_vel:  ${formatTwist({ v: cmd.linear * PX_PER_M, w: cmd.angular }, { pxPerM: PX_PER_M })}`,
      `triangle: ${triangle.progress()}`,
    ]);
  }

  // One-liner progress per block.
  function describeProgress(b: Block): string {
    switch (b.kind) {
      case "go_straight":
        return `target ${b.distance.toFixed(2)} m  @  ${b.velocity.toFixed(2)} m/s`;
      case "turn_left":
        return `target ${b.angle}° (left)  @  ${b.yawrate.toFixed(2)} rad/s`;
      case "turn_right":
        return `target ${b.angle}° (right)  @  ${b.yawrate.toFixed(2)} rad/s`;
    }
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);
    if (!practice?.isActive()) drawTriangleCourse(c);

    trail.draw(c, 0.65);

    g.ghost.draw(c, elapsed, elapsed);

    c.save();
    c.translate(robot.x, robot.y);
    c.rotate(robot.theta);
    drawRobotBody(c, 0, elapsed);
    drawRobotLabel(c);
    c.restore();

    drawTimer(c, run.elapsed, g.getBestTime());
    drawHint(
      c,
      practice?.isActive()
        ? tx(
            "自由練習｜distance・angle・velocityを変えてOdometryを観察",
            "Free practice — change distance, angle, and velocity while observing Odometry",
          )
        : tx(
            "1辺 1.4 m・左に120° × 3｜時間ではなく測定値で止める",
            "1.4 m × 3 sides / turn left 120° — stop from measurement, not time",
          ),
    );
  }

  return {
    id: "feedback_controller",
    name: "Feedback Controller",
    learningHint: () =>
      program.length === 0
        ? {
            ja: "プログラムが空です。BLOCKSから1つ追加し、値を決めてRUNを押してください。",
            en: "The program is empty. Add a block from BLOCKS, set its values, then press RUN.",
          }
        : comparison.hint(),
    lesson: "Feedback (odom)",
    lessonCmd: `ros2 topic echo ${TOPIC_ODOM}`,
    ros2: {
      title: tx(
        "Feedback — Odometryを使って正三角形を描く",
        "Feedback — draw an equilateral triangle with Odometry",
      ),
      summary:
        "Feedforward Controllerと同じ1辺1.4mの正三角形を描きます。" +
        "/robot/odometry/odometryをsubscribeし、推定移動距離が1.4m、推定回転角が120°に達するまで/robot/manual_control/cmd_velを送り、" +
        "時間ではなくOdometryの推定結果を使って各辺と回転を終えます。",
      msgTypes: ["geometry_msgs/msg/Twist", "nav_msgs/msg/Odometry"],
      cli: [
        `ros2 topic echo ${TOPIC_ODOM}`,
        `ros2 topic echo ${TOPIC_CMD}`,
        `ros2 topic info ${TOPIC_ODOM}`,
      ],
      python: `import math, numpy as np, rclpy
from rclpy.node import Node
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from tf_transformations import euler_from_quaternion

class RobotFeedbackControl(Node):
    def __init__(self):
        super().__init__('robot_feedback_control')
        self.cmd_vel_pub = self.create_publisher(
            Twist, '${TOPIC_CMD}', 10)
        self.create_subscription(
            Odometry, '${TOPIC_ODOM}',
            self.callback_odom, 10)
        self.x = self.y = self.yaw = None
        while self.x is None:
            rclpy.spin_once(self, timeout_sec=0.1)

    def callback_odom(self, msg):
        self.x = msg.pose.pose.position.x
        self.y = msg.pose.pose.position.y
        q = msg.pose.pose.orientation
        self.yaw = euler_from_quaternion(
            (q.x, q.y, q.z, q.w))[2]

    def go_straight(self, distance, velocity=0.3):
        vel = Twist(); x0, y0 = self.x, self.y
        while np.sqrt((self.x-x0)**2 + (self.y-y0)**2) < distance:
            vel.linear.x = velocity
            self.cmd_vel_pub.publish(vel)
            rclpy.spin_once(self, timeout_sec=0.1)
        self.stop()

    def turn_left(self, angle_degree, yawrate=0.5):
        vel = Twist(); yaw0 = self.yaw
        target = math.radians(angle_degree)
        while abs(math.atan2(math.sin(self.yaw-yaw0),
                              math.cos(self.yaw-yaw0))) < target:
            vel.angular.z = yawrate
            self.cmd_vel_pub.publish(vel)
            rclpy.spin_once(self, timeout_sec=0.1)
        self.stop()

    def turn_right(self, angle_degree, yawrate=-0.5):
        # yawrate を負にするだけで右旋回
        ...

    def stop(self):
        self.cmd_vel_pub.publish(Twist())

# 1辺1.4m・外角120°の正三角形
# for _ in range(3):
#     n.go_straight(1.4)
#     n.turn_left(120)`,
      realWorld: tx(
        "実機でもOdometryを読み、目標の移動距離や回転角に達したかを判定して停止できます。ただし、Odometryの誤差、速度制限、停止距離を考慮し、安全な低速から調整する必要があります。",
        "A physical robot can also use odometry to decide when it has reached a target distance or rotation. Odometry error, velocity limits, and stopping distance must still be considered, beginning with safe low-speed tests.",
      ),
      state: {
        nodes: ["/robot_feedback_control", "/robot_node"],
        topics: [
          {
            name: TOPIC_CMD,
            type: "geometry_msgs/msg/Twist",
            pub: ["/robot_feedback_control"],
            sub: ["/robot_node"],
          },
          {
            name: TOPIC_ODOM,
            type: "nav_msgs/msg/Odometry",
            pub: ["/robot_node"],
            sub: ["/robot_feedback_control"],
          },
        ],
      },
    },
    init,
    update: simulation.update,
    draw,
    reset,
    dispose,
  };
}

export default defineStage({
  mode: "lesson",
  order: 7,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "経過時間ではなく、推定した移動量を使って動作を終えます。",
        en: "End each move using estimated displacement rather than elapsed time.",
      },
      steps: [
        {
          icon: "settings",
          title: {
            ja: "距離と角度を決める",
            en: "Set distance and angle",
          },
          text: {
            ja: "distanceとangleが各動作の目標。",
            en: "distance and angle specify each motion target.",
          },
        },
        {
          icon: "sense",
          title: {
            ja: "移動量を確かめる",
            en: "Read displacement",
          },
          text: {
            ja: "Odometryの位置・向きから進み具合を判定。",
            en: "Estimate progress from the odometry position and heading.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "目標に達したら止める",
            en: "Stop at the target",
          },
          text: {
            ja: "速度を変え、同じ距離で所要時間を比べる。",
            en: "Vary speed and compare time over the same distance.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "フィードバック — 移動量で止める",
      en: "Feedback — stop by distance and angle",
    },
    learn: {
      ja: "Odometry（オドメトリ）の位置・向きから、どれだけ進み、回ったかを確かめて止めます。同じ距離でも速さを変えると、止まる位置と所要時間はどうなるでしょうか。",
      en: "Use odometry to estimate how far the robot has moved or turned, then stop at the target. Keep distance fixed and compare the stopping position and time at different speeds.",
    },
    goal: {
      ja: "三角形チャレンジで、go_straightと旋回ブロックを使って1辺1.4mのガイドを一周します。各辺の中点から20cm以内を通り、STARTへ戻って止まりましょう。",
      en: "In Triangle challenge, use go_straight and turn blocks to trace all three 1.4 m sides. Pass within 20 cm of each midpoint and stop back at START.",
    },
    first: {
      ja: "初期ブロックで▶ RUN。次は先頭のgo_straightのdistance=1.0を保ち、velocity（速度）だけを0.4から0.8に変え、距離と時間を比べましょう。",
      en: "Run the initial blocks with ▶ RUN. Keep the first go_straight distance at 1.0, change only velocity from 0.4 to 0.8, and compare distance and time.",
    },
    details: {
      ja: "結果を制御へ戻す考え方をフィードバックと呼びます。この教材では、目標の移動量に達したかを判定して止めます。ずれに応じて速度を連続的に調整する処理はありません。また、シミュレーション内の正確な位置・向きをOdometryとして使いますが、実機のOdometryには車輪の滑りなどによる誤差がたまります。",
      en: "Feedback uses an observed or estimated result in control. Here it stops a move when estimated displacement reaches the target; it does not continuously adjust speed from the remaining error. The simulator supplies exact pose as odometry, whereas real odometry accumulates errors from effects such as wheel slip.",
    },
  },
  build: makeFeedbackController,
});
