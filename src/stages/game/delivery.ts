// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { themeColor } from "../../core/theme";

import { stageColor } from "../../lib/stage_colors";

// delivery: Delivery — warehouse pickup-and-deliver mission (walls only, no enemies).
import { W, H, type Stage, type GameContext } from "../../types";
import {
  drawGrid,
  drawZone,
  drawRobotBody,
  drawRobotLabel,
  drawTimer,
  drawHint,
  fmtCanvasTwist,
  clearBackground,
} from "../../lib/draw";
import { rosAngularFromCanvas } from "../../lib/control_math";
import { Particles } from "../../lib/particles";
import { teleop } from "../../lib/teleop";
import { Trail } from "../../lib/trail";
import { formatPose, formatTwist, formatSeconds } from "../../lib/hud";
import { canMoveTo as inWalls } from "../../lib/walls";
import { defineRos2Concept, state, topic } from "../../lib/ros2_concept";
import { t, tx } from "../../i18n";
import { timedGameStars } from "../../lib/game_stars";
import { defineStage } from "../../core/stage_def";

const ROBOT_R = 16;
const BASE_LIN = 200;
const BASE_ANG = 2.5;
const TOPIC = "/robot/manual_control/cmd_vel";

const walls = [
  { x: 200, y: 100, w: 100, h: 80 },
  { x: 480, y: 80, w: 80, h: 120 },
  { x: 320, y: 280, w: 160, h: 60 },
  { x: 120, y: 350, w: 100, h: 80 },
  { x: 580, y: 320, w: 80, h: 100 },
];
const PICKUP = { x: 80, y: 80, r: 26 };
const DELIVERY = { x: 720, y: 440, r: 26 };
const START = { x: 400, y: 250, theta: 0 };

export function makeDelivery(): Stage {
  let g!: GameContext;
  const robot = { x: START.x, y: START.y, theta: START.theta };
  const cmd = { lin: 0, ang: 0 };
  const trail = new Trail({ max: 80 });
  const particles = new Particles();
  let mission: "idle" | "carrying" | "delivered" = "idle";
  let elapsed = 0;
  let cleared = false;
  let animTime = 0;
  let pubAcc = 0;
  let bumpFlash = 0;

  function reset() {
    robot.x = START.x;
    robot.y = START.y;
    robot.theta = START.theta;
    cmd.lin = 0;
    cmd.ang = 0;
    trail.reset();
    particles.reset();
    mission = "idle";
    elapsed = 0;
    cleared = false;
    bumpFlash = 0;
    g.ghost.startRecording();
    g.setStatus(t("delivery.status.pickup"), "");
  }

  function init(ctx: GameContext) {
    g = ctx;
    reset();
  }

  function update(dt: number) {
    animTime += dt;
    particles.update(dt);
    if (cleared) return;
    elapsed += dt;

    const tw = teleop(g.keys, { baseLin: BASE_LIN, baseAng: BASE_ANG });
    cmd.lin = tw.lin;
    cmd.ang = tw.ang;

    const nx = robot.x + cmd.lin * Math.cos(robot.theta) * dt;
    const ny = robot.y + cmd.lin * Math.sin(robot.theta) * dt;
    if (inWalls(walls, nx, ny, ROBOT_R)) {
      robot.x = nx;
      robot.y = ny;
    } else if (cmd.lin !== 0) {
      bumpFlash = 1;
      cleared = true;
      g.crash(t("delivery.crash.wall"));
      return;
    }
    robot.theta += cmd.ang * dt;
    if (bumpFlash > 0) bumpFlash = Math.max(0, bumpFlash - dt);

    trail.update(dt, robot.x, robot.y);
    pubAcc += dt;
    if (pubAcc > 1 / 20) {
      pubAcc = 0;
      g.publish(TOPIC, fmtCanvasTwist(cmd.lin / BASE_LIN, cmd.ang));
      g.publish(
        "/robot/odom",
        `pose_px: {x: ${robot.x.toFixed(1)}, y: ${robot.y.toFixed(1)}} yaw: ${robot.theta.toFixed(3)}`,
      );
      g.publish(
        "/robot/pose",
        `frame: world position_px: {x: ${robot.x.toFixed(1)}, y: ${robot.y.toFixed(1)}} yaw: ${robot.theta.toFixed(3)}`,
      );
    }

    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);
    checkMission();

    g.setHud([
      `mission:   ${mission}`,
      `pose:      ${formatPose(robot)}`,
      `cmd_vel:   ${formatTwist({ v: cmd.lin, w: rosAngularFromCanvas(cmd.ang) }, { pxPerM: BASE_LIN })}`,
      `elapsed:   ${formatSeconds(elapsed, 1)}`,
    ]);
  }

  function checkMission() {
    if (mission === "idle") {
      const dx = robot.x - PICKUP.x;
      const dy = robot.y - PICKUP.y;
      if (dx * dx + dy * dy < PICKUP.r * PICKUP.r) {
        mission = "carrying";
        particles.burst(PICKUP.x, PICKUP.y, "#087764", 32, 240);
        g.sfx.pickup();
        g.shake(0.3);
        g.setStatus(t("delivery.status.deliver"), "var(--accent)");
      }
    } else if (mission === "carrying") {
      const dx = robot.x - DELIVERY.x;
      const dy = robot.y - DELIVERY.y;
      if (dx * dx + dy * dy < DELIVERY.r * DELIVERY.r) {
        mission = "delivered";
        cleared = true;
        particles.burst(DELIVERY.x, DELIVERY.y, "#075f93", 36);
        particles.burst(DELIVERY.x, DELIVERY.y, "#925b00", 24);
        g.sfx.deliver();
        g.shake(0.6);
        g.setStatus(t("delivery.status.complete"), "var(--ok)");
        const stars = timedGameStars("delivery", elapsed);
        const stats =
          `Time      <b>${elapsed.toFixed(2)} s</b><br>` + `Distance  <b>${trail.length}</b> nodes`;
        const timeSeconds = elapsed;
        g.setTimeout(() => {
          g.sfx.clear();
          g.showClear(stars, stats, { timeSeconds });
        }, 800);
      }
    }
  }

  function draw() {
    const ctx = g.ctx;
    clearBackground(ctx);

    const vg = ctx.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, 600);
    vg.addColorStop(0, stageColor("rgba(7, 95, 147, 0.04)"));
    vg.addColorStop(1, stageColor("rgba(0, 0, 0, 0)"));
    ctx.fillStyle = stageColor(vg);
    ctx.fillRect(0, 0, W, H);

    drawGrid(ctx);

    for (const wall of walls) {
      ctx.fillStyle = themeColor("#c5d2e3", stageColor("rgba(170, 188, 212, 0.75)"));
      ctx.strokeStyle = themeColor("#586a82", stageColor("rgba(88, 106, 130, 0.5)"));
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(wall.x, wall.y, wall.w, wall.h, 4);
      ctx.fill();
      ctx.stroke();
    }

    if (mission === "idle") drawZone(ctx, PICKUP, "#087764", "PICKUP", animTime);
    if (mission === "carrying") drawZone(ctx, DELIVERY, "#075f93", "DELIVER", animTime);

    trail.draw(ctx, 0.55);
    particles.draw(ctx);

    // Ghost replay.
    g.ghost.draw(ctx, elapsed, animTime);

    // Robot.
    ctx.save();
    ctx.translate(robot.x, robot.y);
    ctx.rotate(robot.theta);
    drawRobotBody(ctx, bumpFlash, animTime);
    if (mission === "carrying") {
      ctx.rotate(-robot.theta);
      ctx.save();
      // Carry the marker below the robot when its usual position is offscreen.
      if (robot.y < 36) ctx.translate(0, 44);
      ctx.fillStyle = stageColor("#925b00");
      ctx.strokeStyle = stageColor("#d97706");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-9, -29, 18, 12, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = themeColor("#ffffff", "#7c4a03");
      ctx.font = "600 7px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("PKG", 0, -21);
      ctx.restore();
      ctx.rotate(robot.theta);
    }
    ctx.rotate(-robot.theta);
    drawRobotLabel(ctx);
    ctx.restore();

    drawTimer(ctx, elapsed, g.getBestTime());
    if (g.ghost.hasReplay()) drawGhostBadge(ctx);
    drawHint(ctx, t("delivery.hint"));
  }

  function drawGhostBadge(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.fillStyle = stageColor("rgba(109, 66, 181, 0.18)");
    ctx.strokeStyle = stageColor("rgba(109, 66, 181, 0.5)");
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(12, 12, 96, 22, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = stageColor("#6d42b5");
    ctx.font = "600 10px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("vs GHOST", 22, 23);
    ctx.beginPath();
    ctx.arc(95, 23, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function dispose() {
    /* nothing */
  }

  return {
    id: "delivery",
    name: "Delivery",
    lesson: "Pick up a package and deliver it to the goal",
    lessonCmd: "ros2 topic echo /robot/manual_control/cmd_vel",
    ros2: defineRos2Concept({
      title: tx("Publisher — Topicでロボットを動かす", "Publisher — drive the robot via a topic"),
      summary:
        "WASD / 矢印キーのキー入力がgeometry_msgs/msg/Twistに変換され、Topic /robot/manual_control/cmd_velへpublishされます。" +
        "ROS 2では、Node同士がTopicを通してMessageをやり取りします。これは最も基本的なPub/Sub通信です。",
      msgTypes: [
        "geometry_msgs/msg/Twist",
        "nav_msgs/msg/Odometry",
        "geometry_msgs/msg/PoseStamped",
      ],
      cli: [
        "ros2 topic list",
        "ros2 topic info /robot/manual_control/cmd_vel",
        "ros2 topic echo /robot/manual_control/cmd_vel",
        "ros2 topic echo /robot/odom",
      ],
      python: `import rclpy
from rclpy.node import Node
from geometry_msgs.msg import Twist

class Teleop(Node):
    def __init__(self):
        super().__init__('teleop')
        self.pub = self.create_publisher(Twist, '/robot/manual_control/cmd_vel', 10)

    def send(self, lin: float, ang: float):
        msg = Twist()
        msg.linear.x = lin   # forward speed [m/s]
        msg.angular.z = ang  # angular velocity [rad/s]
        self.pub.publish(msg)`,
      realWorld: tx(
        "実機では、Base Controllerが起動し、Topic名・型・安全条件が合っているときに/cmd_velの指令が走行へ反映されます。操作前に周囲の安全と非常停止の方法を確認してください。",
        "On a physical robot, /cmd_vel commands affect motion only when the base controller is active and the topic, type, and safety conditions match. Check the surroundings and emergency-stop method before operation.",
      ),
      state: state({
        nodes: ["/robot_node", "/teleop"],
        topics: [
          topic("/robot/manual_control/cmd_vel", "geometry_msgs/msg/Twist", {
            pub: ["/teleop"],
            sub: ["/robot_node"],
          }),
          topic("/robot/odom", "nav_msgs/msg/Odometry", { pub: ["/robot_node"] }),
          topic("/robot/pose", "geometry_msgs/msg/PoseStamped", { pub: ["/robot_node"] }),
        ],
      }),
    }),
    init,
    update,
    draw,
    reset,
    dispose,
  };
}

export default defineStage({
  mode: "game",
  order: 1,
  diagram: `
<svg viewBox="0 0 420 120" role="img" aria-label="WASD publisher to robot subscriber via /robot/manual_control/cmd_vel">
  <defs>
    <marker id="ld-delivery-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="light-dark(#087764, #5eead4)"/>
    </marker>
  </defs>
  <rect x="8" y="26" width="148" height="68" rx="8" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#075f93, #7dd3fc)" stroke-width="1.5"/>
  <text x="82" y="56" text-anchor="middle" fill="light-dark(#075f93, #7dd3fc)" font-family="ui-monospace, monospace" font-size="12" font-weight="700">teleop_node</text>
  <text x="82" y="78" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="10">WASD → Publisher</text>
  <rect x="264" y="26" width="148" height="68" rx="8" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#6d42b5, #c4b5fd)" stroke-width="1.5"/>
  <text x="338" y="56" text-anchor="middle" fill="light-dark(#6d42b5, #c4b5fd)" font-family="ui-monospace, monospace" font-size="12" font-weight="700">robot</text>
  <text x="338" y="78" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="10">Subscriber</text>
  <line x1="156" y1="60" x2="262" y2="60" stroke="light-dark(#087764, #5eead4)" stroke-width="2" marker-end="url(#ld-delivery-arrow)"/>
  <circle r="3.5" fill="light-dark(#925b00, #fbbf24)">
    <animateMotion dur="1.6s" repeatCount="indefinite" path="M 158 60 L 258 60"/>
  </circle>
  <text x="210" y="16" text-anchor="middle" fill="light-dark(#087764, #5eead4)" font-family="ui-monospace, monospace" font-size="10" font-weight="700">/robot/manual_control/cmd_vel</text>
  <text x="210" y="80" text-anchor="middle" fill="light-dark(#586a82, #a4b5cd)" font-family="ui-monospace, monospace" font-size="9">geometry_msgs/msg/Twist</text>
</svg>
`,
  lessonModal: {
    title: {
      ja: "Publisher入門 — 速度指令をTopicへ配信する",
      en: "Publisher basics — publishing velocity commands",
    },
    learn: {
      ja: "キー入力を速度指令に変換し、/robot/manual_control/cmd_velへpublishします。このTopicを購読しているロボットが指令を受け取って動きます。これがROS 2におけるPublisherとSubscriberの役割です。",
      en: "Your key presses are converted into velocity commands and published on /robot/manual_control/cmd_vel. The subscribing robot receives the commands and moves, illustrating the roles of a ROS 2 Publisher and Subscriber.",
    },
    goal: {
      ja: "WASD / 矢印キーでロボットを動かしましょう。まず緑の円で荷物を拾い、青の円まで運べばクリアです。\n壁に当たるとやり直しになります。",
      en: "Drive the robot with WASD / arrows. Pick up the package at the green ring, then deliver it to the blue ring to clear!\nHitting a wall = retry.",
    },
    first: {
      ja: "WASD / 矢印キー（またはゲームパッドの左スティック）でロボットを動かし、緑のリングへ向かいましょう。",
      en: "Use WASD / arrows (or the left stick on a pad) to drive the robot to the green ring.",
    },
  },
  strings: {
    ja: {
      "status.pickup": "緑のリングまで移動してパッケージをピックアップ",
      "status.deliver": "青のリングまでパッケージを配達せよ",
      "status.complete": "DELIVERY COMPLETE",
      "crash.wall": "壁に衝突",
      hint: "WASD / 矢印キー 移動 / 壁 = 失敗 / R リスタート",
    },
    en: {
      "status.pickup": "Drive to the green ring to pick up the package",
      "status.deliver": "Deliver the package to the blue ring",
      "status.complete": "DELIVERY COMPLETE",
      "crash.wall": "Crashed into wall",
      hint: "WASD / arrows to move / walls = fail / R to restart",
    },
  },
  build: makeDelivery,
});
