// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { fixedStep } from "../../lib/fixed_step";
import { canTravel } from "../../lib/walls";
import { timedLessonStars } from "../../lib/lesson_stars";
import { stageColor } from "../../lib/stage_colors";

// lidar_avoidance: LiDAR Avoidance
// Faithful re-implementation of robot_ros2_lecture / robot_lidar_control.py.
// Subscribe to /robot/lidar/scan, compute min distance in front/right/left sectors,
// and reactively switch between forward / turn-left / turn-right / stop
// based on a distance threshold.
import { W, H, type Stage, type GameContext } from "../../types";
import { theme, themeColor, withA } from "../../core/theme";

import { defineStage } from "../../core/stage_def";
import { lessonFlow } from "../../learning/lesson_flow";
import {
  drawGrid,
  drawZone,
  drawRobotBody,
  drawRobotLabel,
  drawTimer,
  drawHint,
  fmtCanvasTwist,
  COLORS,
  clearBackground,
} from "../../lib/draw";
import { rosAngularFromCanvas } from "../../lib/control_math";
import { Trail } from "../../lib/trail";
import { Particles } from "../../lib/particles";
import { setupBlockProgram, type BlockProgramHandle } from "../../lib/block_program";
import { formatPose, formatTwist } from "../../lib/hud";
import { t, tx } from "../../i18n";

const PX_PER_M = 100;
const MOTION_HZ = 100;
const ROBOT_R = 14;
const TOPIC_CMD = "/robot/manual_control/cmd_vel";
const TOPIC_SCAN = "/robot/lidar/scan";

const FRONT_HALF = (15 * Math.PI) / 180; // ±15°
const N_RAYS = 90;
const MAX_RANGE_M = 4.0; // LaserScan range_max [m]
const SCAN_HZ = 10; // matches the lecture (timer = 0.1)

const START = { x: 80, y: 250, theta: 0 };
const GOAL = { x: 720, y: 250, r: 30 };

const walls = [
  // Outer perimeter.
  { x: 0, y: 0, w: W, h: 6 },
  { x: 0, y: H - 6, w: W, h: 6 },
  { x: 0, y: 0, w: 6, h: H },
  { x: W - 6, y: 0, w: 6, h: H },
  // Inner obstacles in a staggered pattern.
  { x: 220, y: 120, w: 22, h: 220 },
  { x: 380, y: 180, w: 22, h: 240 },
  { x: 540, y: 60, w: 22, h: 260 },
];

type Block = {
  kind: "lidar_avoid";
  threshold: number; // m
  fwd_speed: number; // m/s
  turn_speed: number; // rad/s
};

interface SectorMin {
  front: number;
  right: number;
  left: number;
}

export function makeLidarAvoidance(): Stage {
  let g!: GameContext;
  const simulation = fixedStep(update, MOTION_HZ);
  const robot = { x: START.x, y: START.y, theta: START.theta };
  const particles = new Particles();
  const trail = new Trail({ max: 400 });
  let program: Block[] = [];
  let isRunning = false;
  let elapsed = 0;
  let scanTick = 0;
  let bumpFlash = 0;
  let runCount = 0;
  let cleared = false;

  // Most recent scan sample (for rendering).
  let scanHits: { angle: number; dist: number; sector: "front" | "right" | "left" }[] = [];
  let lastSector: SectorMin = { front: MAX_RANGE_M, right: MAX_RANGE_M, left: MAX_RANGE_M };
  let lastV = 0;
  let lastW = 0;

  let bp: BlockProgramHandle | null = null;
  let editorEl: HTMLElement | null = null;
  let statusBadgeEl: HTMLElement | null = null;

  function setStatusBadge(text: string, kind: "" | "running" | "success" | "error") {
    if (!statusBadgeEl) return;
    statusBadgeEl.textContent = text;
    statusBadgeEl.classList.remove("running", "success", "error");
    if (kind) statusBadgeEl.classList.add(kind);
  }

  function reset() {
    robot.x = START.x;
    robot.y = START.y;
    robot.theta = START.theta;
    particles.reset();
    trail.reset();
    elapsed = 0;
    simulation.reset();
    scanTick = 0;
    bumpFlash = 0;
    isRunning = false;
    cleared = false;
    scanHits = [];
    lastSector = { front: MAX_RANGE_M, right: MAX_RANGE_M, left: MAX_RANGE_M };
    lastV = 0;
    lastW = 0;
    g.ghost.startRecording();
    setStatusBadge("idle", "");
    g.setStatus(t("lidar_avoidance.tip"), "");
    refreshProgramUI();
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    statusBadgeEl = document.getElementById("be-status");
    if (editorEl) editorEl.style.display = "";

    if (program.length === 0 && runCount === 0) {
      program.push({ kind: "lidar_avoid", threshold: 1.0, fwd_speed: 0.2, turn_speed: 0.5 });
    }

    bp = setupBlockProgram<Block>({
      program,
      operationHint: () => {
        if (isRunning)
          return tx(
            "前方の距離が threshold 以下なら前進をやめます。STOP で停止。",
            "At or below threshold, the robot stops moving forward. Press STOP to halt.",
          );
        return runCount === 0
          ? tx(
              "まず RUN で走らせ、障害物を避け始める位置を見ましょう。",
              "Press RUN and watch where the robot begins to avoid obstacles.",
            )
          : tx(
              "回避を始める距離 threshold を変えて、もう一度 RUN。",
              "Change threshold to adjust when the robot turns. Press RUN again.",
            );
      },
      paletteHint: t("lidar_avoidance.palette_hint"),
      blockKinds: [
        {
          kind: "lidar_avoid",
          label: "lidar_avoid",
          args: "threshold, fwd_speed, turn_speed",
          defaults: () => ({
            kind: "lidar_avoid",
            threshold: 1.0,
            fwd_speed: 0.2,
            turn_speed: 0.5,
          }),
          params: (b) => [
            {
              key: "threshold",
              value: b.threshold,
              min: 0,
              max: MAX_RANGE_M,
              step: 0.1,
              unit: "m",
            },
            { key: "fwd_speed", value: b.fwd_speed, min: 0, max: 10, step: 0.05, unit: "m/s" },
            { key: "turn_speed", value: b.turn_speed, min: 0, max: 20, step: 0.1, unit: "rad/s" },
          ],
        },
      ],
      isRunning: () => isRunning,
      onRun: () => onRun(),
      onStop: () => onStop(),
      onClear: () => {
        onStop();
        program.length = 0;
      },
      maxBlocks: 1,
      onLimit: () => g.setStatus(t("lidar_avoidance.single_block"), "var(--warn)"),
    });

    reset();
  }

  function dispose() {
    if (editorEl) editorEl.style.display = "none";
    bp?.dispose();
    bp = null;
  }

  function refreshProgramUI() {
    bp?.refresh();
  }

  function onRun() {
    if (program.length === 0) {
      g.setStatus(t("block.empty"), "var(--warn)");
      return;
    }
    runCount++;
    g.ghost.startRecording();
    robot.x = START.x;
    robot.y = START.y;
    robot.theta = START.theta;
    particles.reset();
    trail.reset();
    elapsed = 0;
    simulation.reset();
    scanTick = lastV = lastW = 0;
    bumpFlash = 0;
    cleared = false;
    isRunning = true;
    setStatusBadge("running", "running");
    g.sfx.click();
    g.setStatus(t("lidar_avoidance.running"), "");
    refreshProgramUI();
  }

  function onStop() {
    if (!isRunning) return;
    isRunning = false;
    lastV = 0;
    lastW = 0;
    setStatusBadge("stopped", "");
    g.setStatus(t("lidar_avoidance.stop"), "var(--warn)");
    refreshProgramUI();
  }

  function reachGoal() {
    isRunning = false;
    cleared = true;
    setStatusBadge("success", "success");
    g.shake(0.5);
    particles.burst(robot.x, robot.y, COLORS.OK, 36);
    const stats =
      `Time   <b>${elapsed.toFixed(2)} s</b><br>` +
      `threshold <b>${program[0].threshold.toFixed(2)} m</b>`;
    const timeSeconds = elapsed;
    g.setTimeout(() => {
      g.sfx.clear();
      g.showClear(timedLessonStars("lidar_avoidance", timeSeconds), stats, { timeSeconds });
    }, 500);
    refreshProgramUI();
  }

  // -- Raycast (distance in pixels to the nearest wall along a heading).
  function raycast(ox: number, oy: number, dir: number): number {
    const dx = Math.cos(dir);
    const dy = Math.sin(dir);
    const step = 3;
    const maxPx = MAX_RANGE_M * PX_PER_M;
    for (let d = 0; d < maxPx; d += step) {
      const x = ox + dx * d;
      const y = oy + dy * d;
      // Canvas edge.
      if (x < 0 || x > W || y < 0 || y > H) return d;
      // Wall.
      for (const wall of walls) {
        if (x >= wall.x && x <= wall.x + wall.w && y >= wall.y && y <= wall.y + wall.h) {
          return d;
        }
      }
    }
    return maxPx;
  }

  // -- Same logic as robot_lidar_control's callback_scan + process().
  function processLidar(b: Block): { v: number; w: number; sec: SectorMin } {
    let front_min = MAX_RANGE_M;
    let right_min = MAX_RANGE_M;
    let left_min = MAX_RANGE_M;
    scanHits = [];

    for (let i = 0; i < N_RAYS; i++) {
      // Robot-relative angle α (canvas convention).
      const alpha = (i / N_RAYS) * Math.PI * 2 - Math.PI; // -π..+π
      const distPx = raycast(robot.x, robot.y, robot.theta + alpha);
      const distM = distPx / PX_PER_M;

      let sector: "front" | "right" | "left";
      if (Math.abs(alpha) <= FRONT_HALF) {
        if (distM < front_min) front_min = distM;
        sector = "front";
      } else if (alpha > FRONT_HALF) {
        // In canvas coords α>0 corresponds to visually-right.
        if (distM < right_min) right_min = distM;
        sector = "right";
      } else {
        if (distM < left_min) left_min = distM;
        sector = "left";
      }
      scanHits.push({ angle: alpha, dist: distPx, sector });
    }

    // === Control law from the lecture ===
    let v = 0,
      w = 0;
    if (front_min > b.threshold) {
      v = b.fwd_speed * PX_PER_M;
      w = 0;
    } else if (right_min < b.threshold) {
      // Obstacle on the right → turn left visually (w<0 in canvas).
      v = 0;
      w = -b.turn_speed;
    } else if (left_min < b.threshold) {
      // Obstacle on the left → turn right visually (w>0 in canvas).
      v = 0;
      w = b.turn_speed;
    } else {
      v = 0;
      w = 0;
    }

    return { v, w, sec: { front: front_min, right: right_min, left: left_min } };
  }

  function update(dt: number) {
    particles.update(dt);
    if (cleared) return;
    elapsed += dt;
    if (bumpFlash > 0) bumpFlash = Math.max(0, bumpFlash - dt);

    if (!isRunning) {
      g.setHud([
        `mode:    lidar editor`,
        `pose:    ${formatPose(robot, { pxPerM: PX_PER_M })}`,
        `blocks:  ${program.length}`,
      ]);
      g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);
      return;
    }

    const b = program[0];

    if (!b) {
      onStop();
      return;
    }

    // Sample and publish the same scan at exactly 10 Hz.
    const scanDue = ++scanTick === MOTION_HZ / SCAN_HZ;
    if (scanDue) {
      scanTick = 0;
      const r = processLidar(b);
      lastV = r.v;
      lastW = r.w;
      lastSector = r.sec;
    }
    const sec = lastSector;

    // Physics step using lastV/lastW — outside scan periods we keep
    // publishing the previous command.
    robot.theta += lastW * dt;
    const nx = robot.x + lastV * Math.cos(robot.theta) * dt;
    const ny = robot.y + lastV * Math.sin(robot.theta) * dt;
    if (canTravel(walls, robot, nx, ny, ROBOT_R)) {
      robot.x = nx;
      robot.y = ny;
    } else {
      // Collision → reset (threshold too small or fwd_speed too high).
      bumpFlash = 1;
      g.shake(0.4);
      particles.burst(robot.x, robot.y, "#be2949", 22, 220);
      isRunning = false;
      lastV = 0;
      lastW = 0;
      setStatusBadge("collision — reset", "error");
      g.sfx.bump();
      g.setStatus(t("lidar_avoidance.collision"), "var(--danger)");
      // Send back to START (program is preserved).
      robot.x = START.x;
      robot.y = START.y;
      robot.theta = START.theta;
      trail.reset();
      refreshProgramUI();
      return;
    }

    // Trail.
    trail.update(dt, robot.x, robot.y);
    // Publish LaserScan and Twist on the configured robot topics.
    if (scanDue) {
      g.publish(TOPIC_CMD, fmtCanvasTwist(lastV / PX_PER_M, lastW));
      g.publish(
        TOPIC_SCAN,
        `sensor_msgs/msg/LaserScan front:${sec.front.toFixed(2)}m right:${sec.right.toFixed(2)}m left:${sec.left.toFixed(2)}m`,
      );
    }

    // Goal check.
    const gdx = robot.x - GOAL.x;
    const gdy = robot.y - GOAL.y;
    if (Math.hypot(gdx, gdy) <= GOAL.r) {
      reachGoal();
      return;
    }

    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    g.setHud([
      `mode:        lidar avoidance`,
      `front_min:   ${sec.front.toFixed(2)} m  ${sec.front > b.threshold ? "✓ clear" : "× blocked"}`,
      `right_min:   ${sec.right.toFixed(2)} m  ${sec.right < b.threshold ? "× obstacle" : "—"}`,
      `left_min:    ${sec.left.toFixed(2)} m  ${sec.left < b.threshold ? "× obstacle" : "—"}`,
      `cmd_vel:     ${formatTwist({ v: lastV, w: rosAngularFromCanvas(lastW) }, { pxPerM: PX_PER_M })}`,
      `pose:        ${formatPose(robot, { pxPerM: PX_PER_M })}`,
    ]);
  }

  function draw() {
    const c = g.ctx;
    clearBackground(c);
    drawGrid(c);

    // Walls.
    for (const wall of walls) {
      c.fillStyle = stageColor("rgba(170, 188, 212, 0.75)");
      c.strokeStyle = themeColor("#586a82", "rgba(164, 181, 205, 0.5)");
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(wall.x, wall.y, wall.w, wall.h, 4);
      c.fill();
      c.stroke();
    }

    drawZone(c, GOAL, "#087764", "GOAL", elapsed);

    // Start marker.
    c.save();
    c.strokeStyle = themeColor("#075f93", "rgba(125, 211, 252, 0.45)");
    c.lineWidth = 1.5;
    c.setLineDash([4, 4]);
    c.beginPath();
    c.arc(START.x, START.y, 18, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = theme.accent;
    c.font = "700 11px ui-monospace, monospace";
    c.textAlign = "center";
    c.fillText("START", START.x, START.y - 24);
    c.restore();

    // Draw LiDAR beams (only while running).
    if (isRunning && scanHits.length) {
      const b = program[0];
      const sectorColor = (s: "front" | "right" | "left", blocked: boolean) => {
        if (s === "front")
          return themeColor(
            blocked ? "rgba(190, 41, 73, 0.9)" : "rgba(8, 119, 100, 0.75)",
            blocked ? "rgba(253, 164, 175, 0.55)" : "rgba(94, 234, 212, 0.35)",
          );
        if (s === "right")
          return themeColor(
            blocked ? "rgba(146, 91, 0, 0.9)" : "rgba(7, 95, 147, 0.65)",
            blocked ? "rgba(251, 191, 36, 0.55)" : "rgba(125, 211, 252, 0.18)",
          );
        return themeColor(
          blocked ? "rgba(109, 66, 181, 0.9)" : "rgba(7, 95, 147, 0.65)",
          blocked ? "rgba(196, 181, 253, 0.55)" : "rgba(125, 211, 252, 0.18)",
        );
      };
      const blockedFront = lastSector.front <= b.threshold;
      const blockedRight = lastSector.right < b.threshold;
      const blockedLeft = lastSector.left < b.threshold;
      c.lineWidth = 1;
      for (const h of scanHits) {
        const blocked =
          h.sector === "front" ? blockedFront : h.sector === "right" ? blockedRight : blockedLeft;
        c.strokeStyle = stageColor(sectorColor(h.sector, blocked));
        const dir = robot.theta + h.angle;
        c.beginPath();
        c.moveTo(robot.x, robot.y);
        c.lineTo(robot.x + Math.cos(dir) * h.dist, robot.y + Math.sin(dir) * h.dist);
        c.stroke();
      }
    }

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

    // Legend.
    drawLegend(c);

    drawTimer(c, isRunning || cleared ? elapsed : 0, g.getBestTime());
    drawHint(c, t("lidar_avoidance.hint"));
  }

  function drawLegend(c: CanvasRenderingContext2D) {
    c.save();
    const x = W - 130,
      y = H - 56;
    c.fillStyle = withA(theme.scrim, 0.78);
    c.strokeStyle = stageColor("rgba(7, 95, 147, 0.25)");
    c.lineWidth = 1;
    c.beginPath();
    c.roundRect(x, y, 118, 44, 6);
    c.fill();
    c.stroke();
    c.font = "9px ui-monospace, monospace";
    c.textAlign = "left";
    const item = (yy: number, color: string, label: string) => {
      c.fillStyle = stageColor(color);
      c.fillRect(x + 8, yy - 4, 10, 4);
      c.fillStyle = COLORS.FG_DIM;
      c.fillText(label, x + 22, yy);
    };
    item(y + 12, "#be2949", "front (blocked)");
    item(y + 24, "#925b00", "right (blocked)");
    item(y + 36, "#6d42b5", "left  (blocked)");
    c.restore();
  }

  return {
    id: "lidar_avoidance",
    name: "LiDAR Avoidance",
    lesson: "LiDAR Reactive",
    lessonCmd: `ros2 topic echo ${TOPIC_SCAN}`,
    ros2: {
      title: tx(
        "Reactive Control — LiDARで前方が空いていれば進む",
        "Reactive Control — drive forward when LiDAR shows the front is clear",
      ),
      summary:
        "講義用のLiDAR障害物回避を簡略化して再現します。" +
        "/robot/lidar/scanを購読して前方・右・左の各セクターの最小距離を計算し、" +
        "閾値に応じて前進・左旋回・右旋回・停止を切り替えるリアクティブ制御です。" +
        "計画や目標を使わず、純粋にセンサー値から即座に判断する、最も基本的な自律行動です。" +
        "thresholdを変えると挙動が大きく変化します（小さいほど積極的、大きいほど慎重）。",
      msgTypes: ["sensor_msgs/msg/LaserScan", "geometry_msgs/msg/Twist"],
      cli: [
        `ros2 topic hz ${TOPIC_SCAN}`,
        `ros2 topic echo ${TOPIC_SCAN} --once`,
        `ros2 topic info ${TOPIC_SCAN}`,
      ],
      python: `import rclpy, numpy as np
from rclpy.node import Node
from rclpy.qos import QoSProfile, QoSReliabilityPolicy, QoSHistoryPolicy
from geometry_msgs.msg import Twist
from sensor_msgs.msg import LaserScan

def normalize_angle(a):
    return (a + np.pi) % (2.0 * np.pi) - np.pi

class RobotLidarControl(Node):
    def __init__(self):
        super().__init__('robot_lidar_control')
        qos = QoSProfile(history=QoSHistoryPolicy.KEEP_LAST,
                         depth=10,
                         reliability=QoSReliabilityPolicy.BEST_EFFORT)
        self.cmd_vel_pub = self.create_publisher(
            Twist, '${TOPIC_CMD}', 10)
        self.create_subscription(
            LaserScan, '${TOPIC_SCAN}',
            self.callback_scan, qos)
        self.front_min = self.right_min = self.left_min = None
        self.create_timer(0.1, self.process)

    def callback_scan(self, data):
        # ±15° = front, それ以外 = right / left
        front, right, left = data.range_max, data.range_max, data.range_max
        a = data.angle_min
        for r in data.ranges:
            if r == 0.0 or r < data.range_min:
                a += data.angle_increment; continue
            sa = normalize_angle(a + np.pi/2)
            if -np.deg2rad(15) <= sa <= np.deg2rad(15):
                front = min(front, r)
            elif sa < -np.deg2rad(15):
                right = min(right, r)
            else:
                left = min(left, r)
            a += data.angle_increment
        self.front_min, self.right_min, self.left_min = front, right, left

    def process(self):
        vel = Twist()
        threshold = 1.0  # m
        if self.front_min and self.front_min > threshold:
            vel.linear.x = 0.2
        elif self.right_min and self.right_min < threshold:
            vel.angular.z = 0.5      # rotate left
        elif self.left_min and self.left_min < threshold:
            vel.angular.z = -0.5     # rotate right
        self.cmd_vel_pub.publish(vel)`,
      realWorld: tx(
        "実機へ移すには、LiDARとBase ControllerのTopic、座標系、速度制限に合わせる必要があります。このようなリアクティブ制御は障害物を避けられますが、袋小路にはまったり、同じ動作を繰り返したりすることがあります。目的地まで安定して進むには、Nav2のような経路計画との組み合わせが有効です。",
        "Moving this logic to a physical robot requires matching the LiDAR and base-controller topics, frames, and velocity limits. Reactive control can avoid obstacles, but may become trapped or repeat behaviors. Combining it with a planner such as Nav2 helps the robot reach destinations more reliably.",
      ),
      state: {
        nodes: ["/robot_lidar_control", "/robot_node"],
        topics: [
          {
            name: TOPIC_CMD,
            type: "geometry_msgs/msg/Twist",
            pub: ["/robot_lidar_control"],
            sub: ["/robot_node"],
          },
          {
            name: TOPIC_SCAN,
            type: "sensor_msgs/msg/LaserScan",
            pub: ["/robot_node"],
            sub: ["/robot_lidar_control"],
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
  order: 9,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "距離の観測と決められた規則から、次の動きを選びます。",
        en: "Choose the next motion from measured ranges and fixed rules.",
      },
      steps: [
        {
          icon: "sense",
          title: {
            ja: "前・右・左を測る",
            en: "Read three sectors",
          },
          text: {
            ja: "模擬LiDARで、各方向のいちばん近い障害物を調べます。",
            en: "Simulated LiDAR finds the nearest obstacle in each sector.",
          },
        },
        {
          icon: "settings",
          title: {
            ja: "距離と基準を比べる",
            en: "Compare with threshold",
          },
          text: {
            ja: "thresholdを境に、規則を上から順に調べます。",
            en: "Check the rules in order using the distance threshold.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "前進・旋回・停止",
            en: "Move, turn, or stop",
          },
          text: {
            ja: "観測が変わるたびに動きを切り替えます。",
            en: "Switch motion as the observed ranges change.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "距離を見て、進む・曲がるを切り替える",
      en: "Choose motion from LiDAR ranges",
    },
    learn: {
      ja: "模擬LiDARの前・右・左の距離から、前進・旋回・停止を選びます。切り替えの基準となる距離（threshold）を変え、どこで曲がり始めるかを比べましょう。",
      en: "Use simulated LiDAR ranges to choose forward motion, turning, or stopping. Change threshold, the switching distance, and compare where the robot begins to turn.",
    },
    goal: {
      ja: "threshold・fwd_speed（前進速度）・turn_speed（旋回速度）を調整し、障害物に衝突せずGOALへ到達しましょう。",
      en: "Tune threshold, fwd_speed, and turn_speed to reach GOAL without hitting an obstacle.",
    },
    first: {
      ja: "用意されたブロックのままRUNを押し、障害物の前での動きを見ます。STOPで止め、thresholdだけを変えてもう一度RUNしてみましょう。",
      en: "Press RUN with the supplied block and watch the robot near an obstacle. Press STOP, change only threshold, and RUN again.",
    },
    details: {
      ja: "距離の観測はTopic /robot/lidar/scanに流れ、角度ごとの距離をまとめるsensor_msgs/msg/LaserScan形式で表します。規則は順に調べます。前方の最小距離がthresholdより大きければ前進し、そうでなければ、右がthreshold未満なら左旋回、次に左がthreshold未満なら右旋回します。どれも成立しなければ停止します。左右とも近い場合は左旋回を優先します。現在の観測に反応する方法なので、障害物を避けられても目的地へ着けるとは限りません。",
      en: "The Topic /robot/lidar/scan carries sensor_msgs/msg/LaserScan, which groups distance measurements by angle. Rules are checked in order: move forward if the minimum front range is greater than threshold. Otherwise turn left if the right range is below threshold; otherwise turn right if the left range is below threshold. Stop if none applies. Left turning takes priority when both sides are close. Reacting to current observations can avoid obstacles without guaranteeing arrival at the goal.",
    },
  },
  strings: {
    ja: {
      collision: "衝突 — thresholdを上げるかfwd_speedを下げて再度RUN",
      hint: "thresholdを変えて反応性を調整 / STOPで停止",
      palette_hint: "/robot/lidar/scanの各セクターの最小距離を使ったリアクティブ制御",
      single_block: "lidar_avoid は1つだけ使います。既存ブロックの値を調整してください。",
      running: "LiDAR障害物回避を実行中 — STOPで停止",
      stop: "停止 — パラメータを調整して再度RUN",
      tip: "thresholdを調整してRUN — LiDARで障害物を避けながらGOALへ",
    },
    en: {
      collision: "Collision — raise threshold or lower fwd_speed and RUN again",
      hint: "Adjust threshold for reactivity / STOP to halt",
      palette_hint: "Reactive avoidance using /robot/lidar/scan sector minima",
      single_block: "Use one lidar_avoid block. Adjust the values in the existing block.",
      running: "LiDAR avoidance running — press STOP to halt",
      stop: "Stopped — adjust parameters and RUN again",
      tip: "Tune the threshold and RUN — avoid obstacles via LiDAR → GOAL",
    },
  },
  build: makeLidarAvoidance,
});
