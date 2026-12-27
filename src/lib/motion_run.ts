// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { H, W, type GameContext, type GhostPose } from "../types";
import { canvasAngularFromRos, rosYawFromCanvas } from "./control_math";
import { fmtTwist } from "./draw";
import {
  feedbackMotionCommand,
  timedMotionCommand,
  type MotionCommand,
  type MotionComparison,
} from "./motion_comparison";
import type { Trail } from "./trail";
import type { TriangleTracker } from "./triangle_course";
import { canTravel, type Aabb } from "./walls";

export type TimedBlock = { kind: "cmd_vel"; linear: number; angular: number; duration: number };
export type FeedbackBlock =
  | { kind: "go_straight"; distance: number; velocity: number }
  | { kind: "turn_left" | "turn_right"; angle: number; yawrate: number };

export const PX_PER_M = 100;
const ROBOT_R = 14;
const EPS = 1e-10;
export const MISSION = {
  start: { x: 80, y: 80, theta: 0 },
  goal: { x: 720, y: 420, r: 32 },
  walls: [
    { x: 230, y: 130, w: 24, h: 280 },
    { x: 420, y: 110, w: 24, h: 280 },
    { x: 600, y: 200, w: 24, h: 250 },
  ],
};

type Course =
  | { triangle: TriangleTracker }
  | { walls: readonly Aabb[]; goal: { x: number; y: number; r: number } };
interface Setup {
  robot: GhostPose;
  course: Course;
  comparison: MotionComparison;
  trail: Trail;
  cmdTopic: string;
  odomTopic: string;
}

function timeToTarget(
  cmd: MotionCommand,
  origin: GhostPose,
  pose: GhostPose,
  seconds: number,
): number {
  if (cmd.target === "duration") return Math.max(0, cmd.value - seconds);

  // Odometry is exact in these lessons. Robot.theta is already unwrapped, so
  // turns through ±π and complete revolutions have a measurable displacement.
  const straight = cmd.target === "distance";
  const target = straight ? cmd.value : (cmd.value * Math.PI) / 180;
  const measured = straight
    ? Math.hypot(pose.x - origin.x, pose.y - origin.y) / PX_PER_M
    : Math.abs(pose.theta - origin.theta);
  const rate = Math.abs(straight ? cmd.linear : cmd.angular);
  if (target - measured <= EPS) return 0;
  return rate === 0 ? Infinity : (target - measured) / rate;
}

/** One motion engine for the timed and odometry versions of both courses.
 * Finish each block exactly at its target, then give any unused time to the next. */
export class MotionRun {
  index = -1;
  elapsed = 0;
  blockSeconds = 0;
  private origin: GhostPose;
  private blocks: (TimedBlock | FeedbackBlock)[] = [];
  private pubSeconds = 0;

  constructor(private readonly setup: Setup) {
    this.origin = { ...setup.robot };
  }

  get length() {
    return this.blocks.length;
  }

  get command(): MotionCommand {
    const b = this.blocks[this.index];
    if (b.kind === "cmd_vel") return timedMotionCommand(b.linear, b.angular, b.duration);
    // In the mission the selected turn sets its sign; the controller exercise
    // allows experimenting with the direction of a signed yaw rate.
    if ("walls" in this.setup.course && b.kind !== "go_straight")
      return feedbackMotionCommand({ ...b, yawrate: Math.abs(b.yawrate) });
    return feedbackMotionCommand(b);
  }

  reset() {
    this.blocks = [];
    this.index = -1;
    this.elapsed = this.blockSeconds = this.pubSeconds = 0;
  }

  start(program: readonly (TimedBlock | FeedbackBlock)[]) {
    this.reset();
    // Keep timed commands as issued at RUN. Feedback blocks allow live tuning.
    this.blocks = program.map((b) => (b.kind === "cmd_vel" ? { ...b } : b));
    this.index = 0;
    this.origin = { ...this.setup.robot };
    this.setup.comparison.begin(this.command, this.origin);
  }

  advance(g: GameContext, dt: number): "running" | "done" | "collision" | "goal" {
    const { robot, course, comparison, trail, cmdTopic, odomTopic } = this.setup;
    while (this.index < this.length) {
      const cmd = this.command;
      const remaining = timeToTarget(cmd, this.origin, robot, this.blockSeconds);
      const step = Math.min(dt, remaining);
      // Integrate constant linear/angular velocity along a circular arc.
      const rotation = canvasAngularFromRos(cmd.angular) * step;
      const half = rotation / 2;
      const distance = cmd.linear * PX_PER_M * step * (half === 0 ? 1 : Math.sin(half) / half);
      const x = robot.x + distance * Math.cos(robot.theta + half);
      const y = robot.y + distance * Math.sin(robot.theta + half);
      this.elapsed += step;
      this.blockSeconds += step;
      if ("walls" in course && !canTravel(course.walls, robot, x, y, ROBOT_R)) return "collision";
      robot.x = Math.max(ROBOT_R, Math.min(W - ROBOT_R, x));
      robot.y = Math.max(ROBOT_R, Math.min(H - ROBOT_R, y));
      robot.theta += rotation;

      if (this.index === 0) comparison.observe(robot, step);
      trail.update(step, robot.x, robot.y);
      this.pubSeconds += step;
      if (this.pubSeconds + EPS >= 0.1) {
        this.pubSeconds -= 0.1;
        g.publish(cmdTopic, fmtTwist(cmd.linear, cmd.angular));
        g.publish(
          odomTopic,
          `nav_msgs/msg/Odometry x:${(robot.x / PX_PER_M).toFixed(3)} y:${((H - robot.y) / PX_PER_M).toFixed(3)} yaw:${rosYawFromCanvas(robot.theta).toFixed(3)}`,
        );
      }

      if ("triangle" in course) course.triangle.observe(robot.x, robot.y);
      else if (Math.hypot(robot.x - course.goal.x, robot.y - course.goal.y) <= course.goal.r)
        return "goal";

      if (remaining > dt + EPS) return "running";
      // A live velocity reversal or the canvas boundary can prevent the
      // predicted final step from reaching its odometry target.
      if (
        cmd.target !== "duration" &&
        timeToTarget(cmd, this.origin, robot, this.blockSeconds) > EPS
      )
        return "running";
      if (this.index === 0) comparison.finish();
      if (cmd.target !== "duration") g.publish(cmdTopic, fmtTwist(0, 0));
      this.index++;
      this.blockSeconds = 0;
      this.origin = { ...robot };
      dt -= step;
      if (dt < EPS) break;
    }
    return this.index === this.length ? "done" : "running";
  }
}
