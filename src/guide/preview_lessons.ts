// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";
import { getTheme, theme, themeColor, withA } from "../core/theme";
import { stageColor } from "../lib/stage_colors";
import { COURSE_TARGETS, drawArm, drawWorkspace, fk, ik } from "../lib/arm";
import { drawTriangleCourse, TRIANGLE_VERTICES } from "../lib/triangle_course";
import { laneCenter } from "../lib/imitation_model";
import { RL_WIDTH, RL_HEIGHT, RL_WALLS, RL_GOAL, RL_BONUS } from "../lib/reinforcement_model";
import { toGray, gaussianBlur, cannyEdges } from "../lib/imgproc";
import { COMMAND_PERIOD, commandProgress, packetOpacity } from "../learning/velocity_stream";
import { panel, line, dot, text, bot, ease, mix, type PreviewRenderer } from "./preview_art";

type Point = [number, number];
type Context = CanvasRenderingContext2D;
type Wall = [number, number, number, number];
const TAU = Math.PI * 2;

// Scripted excerpts of the playable lessons: same sprites, arm, course and
// source image. These illustrations never start a stage or mutate saved data.
function label(
  c: Context,
  value: string,
  x: number,
  y: number,
  color = theme.fgMid,
  size = 9,
  align: CanvasTextAlign = "left",
): void {
  text(c, value, x, y, color, size, align);
}

function goal(c: Context, x: number, y: number, t: number, radius = 12): void {
  dot(c, x, y, radius, withA(theme.ok, 0.12));
  c.beginPath();
  c.arc(x, y, radius, 0, TAU);
  c.strokeStyle = theme.ok;
  c.lineWidth = 1.5;
  c.stroke();
  c.beginPath();
  c.arc(x, y, radius + 3 + Math.sin(t * 2) * 2, 0, TAU);
  c.strokeStyle = withA(theme.ok, 0.3);
  c.lineWidth = 1;
  c.stroke();
  label(c, "GOAL", x, y - radius - 9, theme.ok, 8, "center");
}

function walls(c: Context, rectangles: Wall[]): void {
  for (const [x, y, w, h] of rectangles) {
    panel(c, x, y, w, h, stageColor("#8298b4"), withA(theme.fgDim, 0.65), 1);
    line(
      c,
      [
        [x + 1, y + 1],
        [x + w - 1, y + 1],
      ],
      withA("#ffffff", 0.17),
    );
  }
}

function along(
  points: Point[],
  progress: number,
): { x: number; y: number; angle: number; trace: Point[] } {
  const lengths = points
    .slice(1)
    .map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let distance = Math.min(1, Math.max(0, progress)) * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (distance <= lengths[i] || i === lengths.length - 1) {
      const u = lengths[i] ? distance / lengths[i] : 0;
      const x = mix(points[i][0], points[i + 1][0], u),
        y = mix(points[i][1], points[i + 1][1], u);
      return {
        x,
        y,
        angle: Math.atan2(points[i + 1][1] - points[i][1], points[i + 1][0] - points[i][0]),
        trace: [...points.slice(0, i + 1), [x, y]],
      };
    }
    distance -= lengths[i];
  }
  return { x: points[0][0], y: points[0][1], angle: 0, trace: [points[0]] };
}

function run(c: Context, points: Point[], t: number, duration = 9, scale = 0.8): void {
  const phase = (t % duration) / duration,
    at = along(points, Math.min(1, phase / 0.87));
  c.save();
  c.globalAlpha = phase > 0.95 ? (1 - phase) / 0.05 : Math.min(1, phase / 0.035);
  line(c, at.trace, withA(theme.accent, 0.7), 1.7);
  bot(c, at.x, at.y, at.angle, theme.accent, scale, t);
  c.restore();
}

function scan(
  c: Context,
  x: number,
  y: number,
  angle: number,
  rectangles: Wall[],
  range: number,
  count = 28,
): void {
  for (let i = 0; i < count; i++) {
    const a = angle + (i * TAU) / count;
    let distance = range;
    for (let d = 3; d < range; d += 1.5) {
      const xx = x + Math.cos(a) * d,
        yy = y + Math.sin(a) * d;
      if (
        xx < 8 ||
        xx > 312 ||
        yy < 8 ||
        yy > 152 ||
        rectangles.some(([wx, wy, w, h]) => xx >= wx && xx <= wx + w && yy >= wy && yy <= wy + h)
      ) {
        distance = d;
        break;
      }
    }
    const end: Point = [x + Math.cos(a) * distance, y + Math.sin(a) * distance];
    const color = distance < 23 ? theme.danger : theme.accent;
    line(c, [[x, y], end], withA(color, getTheme() === "light" ? 0.42 : 0.2));
    if (distance < range) dot(c, end[0], end[1], 1.3, color);
  }
}

function graphNode(
  c: Context,
  x: number,
  title: string,
  port: string,
  type: string,
  color: string,
  input: boolean,
): void {
  panel(c, x, 17, 111, 61, theme.floor, withA(color, 0.65), 4);
  panel(c, x + 1, 18, 109, 19, withA(color, 0.12), undefined, 2);
  label(c, title, x + 7, 27, color, 9);
  const px = input ? x : x + 111;
  label(
    c,
    port,
    input ? x + 12 : x + 99,
    51,
    color,
    port.length > 13 ? 7.5 : 8.5,
    input ? "left" : "right",
  );
  label(c, type, input ? x + 12 : x + 99, 66, theme.fgDim, 7, input ? "left" : "right");
  dot(c, px, 54, 5, color);
  if (input) dot(c, px, 54, 2.5, theme.floor);
}

// L2 adds a second link between L1's nodes. Neither link disappears while idle.
function driveNodes(c: Context, withService: boolean) {
  for (const x of [16, 210]) {
    const sender = x === 16;
    panel(c, x, 12, 94, 70, theme.floor, theme.lineSoft, 4);
    panel(c, x + 1, 13, 92, 20, theme.canvasPanel, undefined, 2);
    label(c, sender ? "/command_node" : "/robot_node", x + 47, 23, theme.fg, 9, "center");
    label(c, sender ? "Publisher" : "Subscriber", x + 47, 45, theme.accent, 9, "center");
    if (withService) label(c, sender ? "Client" : "Server", x + 47, 70, theme.warn, 9, "center");
  }
  function channel(name: string, y: number, color: string) {
    label(c, name, 160, y - 13, color, 8.5, "center");
    line(
      c,
      [
        [110, y],
        [210, y],
      ],
      color,
      2,
    );
    dot(c, 110, y, 5, color);
    dot(c, 210, y, 5, color);
    dot(c, 210, y, 2.5, theme.floor);
  }
  channel("Topic  /cmd_vel", 45, theme.accent);
  if (withService) channel("Service  /get_distance", 70, theme.warn);
  else label(c, "Twist", 160, 63, theme.fgMid, 9, "center");
}

// Keep the course and the goal in the same place in L1–L3.
// Each protocol determines what crosses the wire and what the learner sees.
function communication(kind: "topic" | "service" | "action"): PreviewRenderer {
  return (c, t) => {
    const time = t % (kind === "service" ? 13.5 : kind === "action" ? 12 : 9);
    // In L2, only the separate "Move halfway" step uses L1's velocity topic.
    const driveStart = kind === "service" ? 7 : 0;
    const driveDuration = kind === "service" ? 3 : 7.5;
    const elapsed = time - driveStart;
    const commandIndex = Math.floor(Math.min(elapsed, driveDuration) / COMMAND_PERIOD);
    const color = kind === "service" ? theme.warn : theme.accent2;
    let u: number;
    function packet(caption: string, progress: number, reverse: boolean) {
      const action = kind === "action";
      const y = action ? 54 : 70;
      const left = action ? 127 : 110;
      const right = 320 - left;
      if (action) label(c, caption, 160, 39, color, 10, "center");
      else label(c, caption, 24, 104, color, 11);
      const tip = reverse ? left + 9 : right - 9;
      const tail = reverse ? tip + 5 : tip - 5;
      line(
        c,
        [
          [tail, y - 4],
          [tip, y],
          [tail, y + 4],
        ],
        color,
        2,
      );
      const ink = action ? color : withA(color, packetOpacity(progress));
      dot(c, mix(left, right, reverse ? 1 - progress : progress), y, 4, ink);
    }
    panel(c, 16, 91, 288, 57, theme.canvasPanel, theme.lineSoft, 0);
    if (kind === "action") {
      line(
        c,
        [
          [127, 54],
          [193, 54],
        ],
        color,
        2,
      );
      graphNode(c, 16, "nav_client", "/navigate_to_pose", "NavigateToPose", color, false);
      graphNode(c, 193, "nav_server", "/navigate_to_pose", "NavigateToPose", color, true);
    } else {
      driveNodes(c, kind === "service");
      // The final command is the single stop at the end of the drive.
      if (elapsed >= 0) {
        const progress = commandProgress(elapsed - commandIndex * COMMAND_PERIOD);
        if (progress !== undefined)
          dot(c, mix(110, 210, progress), 45, 4, withA(theme.accent, packetOpacity(progress)));
      }
    }
    if (kind === "service") {
      u = Math.min(0.5, Math.max(0, elapsed / driveDuration / 2));
      if (time < 1.5) {
        label(c, tx("距離を聞く", "Ask distance"), 24, 104, color, 11);
      } else if (time < 2.5) {
        packet(tx("要求", "Request"), time - 1.5, false);
        label(c, tx("ゴールまであと何m？", "How far to the goal?"), 94, 104, theme.fg, 11);
      } else if (time < 4.5) {
        label(c, "6.0 m", 24, 104, theme.fg, 11);
        label(
          c,
          tx("答えを返す（初回は手動）", "Send reply (first time only)"),
          250,
          104,
          color,
          11,
          "right",
        );
      } else if (time < 5.5) {
        packet(tx("応答", "Response"), time - 4.5, true);
        label(c, "6.0 m", 250, 104, theme.fg, 11, "right");
      } else {
        label(c, tx("1回目  6.0 m", "1st reply  6.0 m"), 24, 104, theme.fg, 11);
        if (time < driveStart) {
          label(c, tx("半分まで進む", "Move halfway"), 135, 104, theme.accent, 11);
        } else if (elapsed < driveDuration + COMMAND_PERIOD) {
          label(c, elapsed < driveDuration ? "1.0 m/s" : "0 m/s", 135, 104, theme.accent, 11);
        } else {
          // Leave the choice to the learner instead of playing either outcome.
          label(
            c,
            tx("待ってみる ／ もう一度聞く", "Wait and see  /  Ask again"),
            116,
            104,
            color,
            10,
          );
        }
      }
    } else if (kind === "action") {
      const drive = time - 3.5;
      u = Math.min(1, Math.max(0, drive / 6));
      if (time < 1.5) label(c, tx("移動を頼む", "Send Goal"), 24, 104, color, 11);
      else if (time < 2.5) packet("Goal", time - 1.5, false);
      else if (drive < 0) packet(tx("受理", "Accepted"), time - 2.5, true);
      else if (drive < 6) {
        packet("Feedback", (drive * 2) % 1, true);
        const remaining = (6 - Math.floor(drive * 2) / 2).toFixed(1);
        label(c, tx(`あと ${remaining} m`, `${remaining} m to go`), 24, 104, theme.fg, 11);
      } else if (drive < 7) packet("Result", drive - 6, true);
      else label(c, tx("到着  SUCCEEDED", "Arrived  SUCCEEDED"), 24, 104, theme.ok, 11);
    } else {
      u = Math.min(1, time / driveDuration);
      const count = commandIndex + 1;
      label(c, tx(`指令 ${count}件目`, `Command ${count}`), 24, 104, theme.accent, 11);
      label(c, u < 1 ? "0.8 m/s" : tx("0 m/s  停止", "0 m/s  Stop"), 126, 104, theme.fg, 11);
    }
    const idleTime = kind === "action" ? t : 0;
    goal(c, 281, 126, idleTime, 9);
    bot(c, 40 + 241 * u, 126, 0, theme.accent, 0.85, idleTime);
  };
}

const tf: PreviewRenderer = (c, t) => {
  const rectangles: Wall[] = [
    [12, 20, 203, 4],
    [12, 20, 4, 122],
    [12, 138, 203, 4],
    [211, 20, 4, 122],
    [44, 43, 40, 5],
    [83, 43, 5, 29],
    [151, 43, 39, 5],
    [151, 43, 5, 29],
    [44, 116, 40, 5],
    [83, 93, 5, 28],
    [151, 93, 5, 28],
  ];
  panel(c, 12, 20, 203, 122, withA(theme.scrim, 0.6), theme.lineSoft, 0);
  walls(c, rectangles);
  const error = (1 + Math.sin(t * 0.7)) / 2,
    x = 114,
    y = 82;
  for (let i = 0; i < 42; i++) {
    const a = (i * TAU) / 42;
    let d = 100;
    for (let step = 2; step < 100; step++) {
      const xx = x + Math.cos(a) * step,
        yy = y + Math.sin(a) * step;
      if (
        rectangles.some(([wx, wy, w, h]) => xx >= wx && xx <= wx + w && yy >= wy && yy <= wy + h)
      ) {
        d = step;
        break;
      }
    }
    dot(
      c,
      x + Math.cos(a + error * 0.15) * d + error * 5,
      y + Math.sin(a + error * 0.15) * d,
      1.7,
      error < 0.18 ? theme.ok : theme.danger,
    );
  }
  bot(c, x, y, 0, theme.accent, 0.9, t);
  dot(c, x + 10, y + 5, 3, theme.accent);
  panel(c, 230, 27, 77, 36, theme.canvasPanel, theme.lineSoft, 2);
  label(c, "base_link", 268, 38, theme.accent, 8, "center");
  label(c, "↓ laser", 268, 53, theme.accent2, 8, "center");
  ["x", "y", "yaw"].forEach((name, i) => {
    const yy = 83 + i * 20;
    label(c, name, 234, yy, theme.fgDim, 8);
    line(
      c,
      [
        [257, yy],
        [304, yy],
      ],
      theme.lineSoft,
      3,
    );
    dot(c, 267 + error * (20 - i * 4), yy, 3, theme.accent2);
  });
};

function blocks(c: Context, closed: boolean, active: number): void {
  panel(c, 210, 13, 101, 134, theme.panel, theme.lineSoft, 2);
  label(c, "▶ RUN", 222, 26, theme.ok, 9);
  for (let i = 0; i < 3; i++) {
    const yy = 40 + i * 32,
      color = i === active ? theme.warn : theme.accent;
    panel(
      c,
      218,
      yy,
      85,
      25,
      withA(color, i === active ? 0.15 : 0.06),
      withA(color, i === active ? 0.9 : 0.35),
      3,
    );
    label(c, closed ? (i % 2 ? "turn_left" : "go_straight") : "cmd_vel", 224, yy + 8, color, 8);
    label(
      c,
      closed ? (i % 2 ? "120°" : "1.4 m") : i % 2 ? "ω: 1.0  t: 2.1" : "v: 0.5  t: 2.8",
      224,
      yy + 18,
      theme.fgDim,
      7,
    );
  }
}

function triangle(closed: boolean): PreviewRenderer {
  return (c, t) => {
    const phase = (t % 9) / 9;
    blocks(c, closed, Math.floor(phase * 3));
    c.save();
    c.translate(-171, -122);
    c.scale(0.72, 0.72);
    drawTriangleCourse(c);
    const points: Point[] = [
      ...TRIANGLE_VERTICES.map((p): Point => [p.x, p.y]),
      [TRIANGLE_VERTICES[0].x, TRIANGLE_VERTICES[0].y],
    ];
    const at = along(points, phase);
    line(c, at.trace, theme.accent, 2.5);
    bot(c, at.x, at.y, at.angle, theme.accent, 1.05, t);
    c.restore();
  };
}

function mission(closed: boolean): PreviewRenderer {
  return (c, t) => {
    walls(c, [
      [89, 40, 9, 87],
      [159, 34, 9, 87],
      [225, 62, 9, 78],
    ]);
    const points: Point[] = [
      [32, 25],
      [125, 25],
      [125, 139],
      [192, 139],
      [192, 27],
      [270, 27],
      [270, 124],
    ];
    line(c, points, withA(theme.accent, 0.23), 1.5, [3, 5]);
    goal(c, 270, 124, t, 10);
    run(c, points, t, 12, 0.75);
    panel(c, 10, 131, 93, 19, withA(theme.scrim, 0.92), theme.lineSoft, 2);
    label(
      c,
      closed ? "go_straight(1.4)" : "cmd_vel(0.5, 2.8)",
      16,
      141,
      closed ? theme.ok : theme.accent,
      7.5,
    );
  };
}

const lidar: PreviewRenderer = (c, t) => {
  const rectangles: Wall[] = [
    [88, 38, 8, 69],
    [149, 57, 8, 75],
    [211, 19, 8, 82],
    [6, 6, 308, 3],
    [6, 151, 308, 3],
  ];
  walls(c, rectangles);
  const points: Point[] = [
    [32, 79],
    [65, 79],
    [65, 24],
    [119, 24],
    [119, 140],
    [182, 140],
    [182, 115],
    [253, 115],
    [282, 79],
  ];
  const phase = (t % 13) / 13,
    at = along(points, Math.min(1, phase / 0.9));
  scan(c, at.x, at.y, at.angle, rectangles, 72, 32);
  goal(c, 282, 79, t, 10);
  line(c, at.trace, theme.accent, 1.4);
  c.save();
  c.globalAlpha = phase > 0.96 ? (1 - phase) / 0.04 : 1;
  bot(c, at.x, at.y, at.angle, theme.accent, 0.8, t);
  c.restore();
};

const parameters: PreviewRenderer = (c, t) => {
  const points: Point[] = [
    [25, 127],
    [75, 127],
    [121, 88],
    [72, 53],
    [143, 31],
    [191, 79],
    [208, 126],
  ];
  line(c, points, withA(theme.accent, 0.3), 1.4, [3, 5]);
  for (const [x, y] of [
    [102, 138],
    [142, 83],
    [50, 39],
    [173, 22],
    [218, 91],
  ]) {
    c.beginPath();
    c.moveTo(x, y - 5);
    c.lineTo(x + 5, y + 4);
    c.lineTo(x - 5, y + 4);
    c.closePath();
    c.fillStyle = theme.warn;
    c.fill();
  }
  goal(c, 208, 126, t, 8);
  run(c, points, t, 10, 0.75);
  panel(c, 236, 16, 75, 130, theme.panel, theme.lineSoft, 2);
  ["max_speed", "turn_gain", "accel"].forEach((name, i) => {
    const y = 36 + i * 38,
      u = (1 + Math.sin(t * 0.5 + i)) / 2;
    label(c, name, 243, y, theme.accent, 8);
    line(
      c,
      [
        [243, y + 13],
        [302, y + 13],
      ],
      theme.lineSoft,
      3,
    );
    dot(c, 249 + u * 47, y + 13, 3.5, theme.accent);
  });
};

const MAPPING_MAP = [
  "11111111111111",
  "10000010000001",
  "10110110111101",
  "10100000000001",
  "10101101110111",
  "10000100010001",
  "11110111011101",
  "10000000000001",
  "10111110111101",
  "11111111111111",
];
const LOCALIZATION_MAP = [
  "11111111111111",
  "10000000000001",
  "11101111101111",
  "10000010000011",
  "10000010000011",
  "10000010000011",
  "10101010101011",
  "10000010001011",
  "10000010000011",
  "11111111111111",
];
function maze(
  c: Context,
  map: string[],
  reveal = Infinity,
  mini = false,
  left = 9,
  top = 10,
  cell = 14,
): void {
  for (let row = 0; row < map.length; row++)
    for (let col = 0; col < map[row].length; col++) {
      const seen = col + row * 0.18 < reveal,
        wall = map[row][col] === "1";
      c.fillStyle = !seen
        ? themeColor("#8194ae", "#111e32")
        : wall
          ? mini
            ? theme.accent2
            : stageColor("#8298b4")
          : theme.floor;
      c.fillRect(left + col * cell, top + row * cell, cell + 0.2, cell + 0.2);
      if (seen && wall && !mini) {
        c.strokeStyle = withA(theme.fgDim, 0.3);
        c.lineWidth = 0.5;
        c.strokeRect(left + col * cell, top + row * cell, cell, cell);
      }
    }
}
const mapping: PreviewRenderer = (c, t) => {
  const phase = (t % 12) / 12,
    points: Point[] = [
      [30, 31],
      [72, 31],
      [72, 59],
      [114, 59],
      [184, 59],
    ];
  const at = along(points, Math.min(1, phase / 0.85)),
    reveal = at.x / 14 + 0.6;
  maze(c, MAPPING_MAP, reveal);
  const rectangles: Wall[] = [];
  MAPPING_MAP.forEach((row, y) =>
    [...row].forEach((value, x) => {
      if (value === "1") rectangles.push([9 + x * 14, 10 + y * 14, 14, 14]);
    }),
  );
  c.save();
  c.beginPath();
  c.rect(9, 10, 196, 140);
  c.clip();
  scan(c, at.x, at.y, t * 0.3, rectangles, 45, 24);
  bot(c, at.x, at.y, at.angle, theme.accent, 0.55, t);
  c.restore();
  label(c, "/map", 222, 25, theme.accent, 10);
  maze(c, MAPPING_MAP, reveal, true, 220, 41, 6);
  label(c, tx("観測済み", "Observed"), 222, 119, theme.fgDim, 8);
  panel(c, 220, 130, 84, 5, theme.lineSoft, undefined, 0);
  panel(c, 220, 130, Math.max(2, 84 * Math.min(1, reveal / 14)), 5, theme.accent, undefined, 0);
};
const localization: PreviewRenderer = (c, t) => {
  const u = (1 + Math.sin(t * 0.45)) / 2;
  maze(c, LOCALIZATION_MAP);
  for (let group = 0; group < 2; group++) {
    const cx = 58 + group * 84,
      cy = 87;
    c.save();
    c.globalAlpha = group ? 1 - u * 0.9 : 1;
    for (let i = 0; i < 64; i++) {
      const a = i * 2.39996,
        r = (3 + (1 - u) * 15) * Math.sqrt((i + 1) / 64),
        x = cx + Math.cos(a) * r,
        y = cy + Math.sin(a) * r;
      line(
        c,
        [
          [x, y],
          [x + 2.2, y - 0.6],
        ],
        withA(theme.accent2, 0.7),
        1,
      );
    }
    c.restore();
  }
  bot(c, 58, 87, -Math.PI / 2, theme.accent, 0.65, t);
  panel(c, 149, 108, 14, 14, withA(theme.warn, 0.45), theme.warn, 0);
  label(c, "LOCALIZE", 222, 29, theme.accent, 9);
  panel(c, 220, 43, 85, 8, theme.lineSoft, undefined, 0);
  panel(c, 220, 43, 85 * Math.max(0.03, u), 8, theme.ok, undefined, 0);
  label(c, tx("粒子の候補", "Pose particles"), 222, 77, theme.accent2, 8);
  label(c, "/amcl_pose", 222, 98, theme.fgDim, 8);
};
const navigation: PreviewRenderer = (c, t) => {
  const rectangles: Wall[] = [
    [99, 32, 9, 70],
    [99, 121, 79, 8],
    [178, 64, 9, 70],
    [218, 19, 79, 8],
  ];
  for (const [x, y, w, h] of rectangles)
    panel(c, x - 7, y - 7, w + 14, h + 14, withA(theme.warn, 0.07), undefined, 2);
  walls(c, rectangles);
  const points: Point[] = [
    [32, 27],
    [74, 27],
    [77, 110],
    [133, 110],
    [138, 46],
    [199, 46],
    [220, 82],
    [282, 111],
  ];
  line(c, points, withA(theme.ok, 0.8), 1.8);
  goal(c, 282, 111, t, 10);
  line(
    c,
    [
      [282, 111],
      [300, 111],
      [296, 107],
    ],
    theme.ok,
    2,
  );
  run(c, points, t, 11, 0.75);
  label(c, "/plan", 14, 146, theme.ok, 8);
};

function makeCanvas(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d"),
    data = context?.createImageData(width, height);
  if (!context || !data?.data) return null;
  data.data.set(rgba);
  context.putImageData(data, 0, 0);
  return canvas;
}
function grayRgba(gray: Uint8ClampedArray | Uint8Array, binary = false): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(gray.length * 4);
  for (let i = 0; i < gray.length; i++) {
    const value = binary ? (gray[i] ? 240 : 10) : gray[i];
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = value;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
let photoBuffers: HTMLCanvasElement[] | undefined;
let photoPreparation: Promise<void> | undefined;
let photoLoadFailed = false;

/** Called near the viewport; drawing alone must never fetch or process the photo. */
export function prepareLessonPreview(id: string): Promise<void> | undefined {
  if (id !== "image_processing") return;
  if (photoPreparation) return photoPreparation;
  photoLoadFailed = false;
  photoPreparation = import("./preview_photos")
    .then(({ createPreviewPhotos }) => {
      photoBuffers = createPreviewPhotos();
    })
    .catch((error: unknown) => {
      photoLoadFailed = true;
      photoPreparation = undefined;
      throw error;
    });
  // Callers can handle the failure and repaint; an ignored preparation is safe too.
  void photoPreparation.catch(() => {});
  return photoPreparation;
}
const imageProcessing: PreviewRenderer = (c, t) => {
  const noise = Math.floor(t / 7) % 2 === 1,
    pair = noise ? [2, 3] : [0, 1];
  label(
    c,
    noise
      ? tx("ノイズを平滑化", "Noise → smoothing")
      : tx("カラー → グレースケール", "Color → grayscale"),
    12,
    12,
    theme.accent,
    10,
  );
  pair.forEach((index, i) => {
    const x = 12 + i * 154,
      source = photoBuffers?.[index];
    panel(c, x - 1, 29, 144, 108, theme.panel, theme.lineSoft, 0);
    if (source) c.drawImage(source, x, 30, 142, 106);
    else {
      label(
        c,
        photoLoadFailed
          ? tx("画像を読み込めませんでした", "Image unavailable")
          : tx("画像を準備中…", "Preparing image…"),
        x + 71,
        photoLoadFailed ? 76 : 83,
        theme.fgMid,
        8,
        "center",
      );
      if (photoLoadFailed)
        label(c, tx("再表示で再試行", "Retry on next view"), x + 71, 91, theme.fgMid, 8, "center");
    }
    label(
      c,
      i ? tx("処理後", "After") : tx("元の画像", "Before"),
      x + 71,
      147,
      theme.fgMid,
      9,
      "center",
    );
  });
  if (!photoBuffers) return;
  const x = 39 + (Math.sin(t * 0.6) + 1) * 40;
  for (const offset of [0, 154]) {
    c.strokeStyle = theme.warn;
    c.lineWidth = 1.5;
    c.strokeRect(x + offset - 7, 70, 14, 14);
  }
};

const CAMERA_WALLS: Wall[] = [
  [0, 0, 520, 4],
  [0, 496, 520, 4],
  [0, 0, 4, 500],
  [516, 0, 4, 500],
  [130, 110, 60, 18],
  [220, 80, 18, 90],
  [300, 160, 80, 18],
  [80, 290, 18, 90],
  [200, 380, 80, 18],
  [380, 240, 18, 80],
  [320, 380, 18, 80],
];
const CAMERA_OBJECTS = [
  { x: 200, y: 230, r: 14, color: "#fb7185", rgb: [251, 113, 133], name: "ball" },
  { x: 320, y: 240, r: 14, color: "#5eead4", rgb: [94, 234, 212], name: "bottle" },
  { x: 410, y: 180, r: 16, color: "#c4b5fd", rgb: [196, 181, 253], name: "person" },
  { x: 130, y: 410, r: 14, color: "#fbbf24", rgb: [251, 191, 36], name: "cone" },
  { x: 280, y: 100, r: 12, color: "#86efac", rgb: [134, 239, 172], name: "box" },
];
const CAMERA_ROUTE: Point[] = [
  [60, 60],
  [60, 180],
  [150, 250],
  [270, 230],
  [360, 320],
  [450, 430],
];
const cameraCache = new Map<
  boolean,
  { frame: number; color: HTMLCanvasElement | null; edges: HTMLCanvasElement | null }
>();
function cameraFrame(t: number, edge: boolean) {
  const frame = Math.floor(t * 8),
    cached = cameraCache.get(edge);
  if (cached?.frame === frame) return cached;
  const at = along(CAMERA_ROUTE, (t % 16) / 16),
    width = 100,
    height = 75,
    horizon = 30,
    focal = 55;
  const rgba = new Uint8ClampedArray(width * height * 4),
    cos = Math.cos(at.angle),
    sin = Math.sin(at.angle);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let rgb = [4 + y * 0.47, 6 + y * 0.6, 14 + y * 0.93];
      if (y >= horizon) {
        const distance = (focal * 28) / Math.max(1, y - horizon),
          lateral = ((x - width / 2) * distance) / focal;
        const wx = at.x + cos * distance - sin * lateral,
          wy = at.y + sin * distance + cos * lateral;
        rgb = [26, 33, 56];
        if (wx < 0 || wx > 520 || wy < 0 || wy > 500) rgb = [22, 28, 42];
        else {
          if (
            CAMERA_WALLS.some(
              ([xx, yy, w, h]) => wx >= xx && wx <= xx + w && wy >= yy && wy <= yy + h,
            )
          )
            rgb = [58, 67, 102];
          for (const object of CAMERA_OBJECTS)
            if (Math.hypot(wx - object.x, wy - object.y) < object.r) rgb = object.rgb;
          if (edge)
            for (let i = 0; i < CAMERA_ROUTE.length - 1; i++) {
              const [ax, ay] = CAMERA_ROUTE[i],
                [bx, by] = CAMERA_ROUTE[i + 1],
                dx = bx - ax,
                dy = by - ay;
              const u = Math.max(
                0,
                Math.min(1, ((wx - ax) * dx + (wy - ay) * dy) / (dx * dx + dy * dy)),
              );
              if (Math.hypot(wx - ax - dx * u, wy - ay - dy * u) < 6) rgb = [250, 204, 21];
            }
        }
        const fog = Math.min(1, distance / 320) * 0.7;
        rgb = rgb.map((value, channel) => value * (1 - fog) + [22, 28, 42][channel] * fog);
      }
      const index = (y * width + x) * 4;
      rgba[index] = rgb[0];
      rgba[index + 1] = rgb[1];
      rgba[index + 2] = rgb[2];
      rgba[index + 3] = 255;
    }
  const gray = edge ? gaussianBlur(toGray(rgba, width, height), width, height, 0.6) : undefined;
  const result = {
    frame,
    color: makeCanvas(rgba, width, height),
    edges: gray
      ? makeCanvas(grayRgba(cannyEdges(gray, width, height, 20, 55), true), width, height)
      : null,
  };
  cameraCache.set(edge, result);
  return result;
}
function cameraMission(edge: boolean): PreviewRenderer {
  return (c, t) => {
    // Start near the colored objects so a static/reduced-motion poster also
    // shows the camera's useful output rather than an empty distant floor.
    t += 4.3;
    const at = along(CAMERA_ROUTE, (t % 16) / 16);
    c.save();
    c.translate(6, 5);
    c.scale(0.3, 0.3);
    c.fillStyle = theme.floor;
    c.fillRect(0, 0, 520, 500);
    walls(c, CAMERA_WALLS);
    if (edge) line(c, CAMERA_ROUTE, "#facc15", 10);
    for (const object of CAMERA_OBJECTS) {
      dot(c, object.x, object.y, object.r, object.color);
      c.strokeStyle = "#172b4d";
      c.lineWidth = 2;
      c.stroke();
    }
    c.save();
    c.translate(at.x, at.y);
    c.rotate(at.angle);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(180, -140);
    c.lineTo(180, 140);
    c.closePath();
    c.fillStyle = withA(theme.accent, 0.11);
    c.fill();
    c.strokeStyle = withA(theme.accent, 0.4);
    c.lineWidth = 2;
    c.stroke();
    c.restore();
    bot(c, at.x, at.y, at.angle, theme.accent, 2, t);
    c.restore();
    panel(c, 172, 0, 148, 160, theme.rightPane, theme.lineSoft, 0);
    label(c, edge ? "CAMERA / EDGES" : "CAMERA + DETECTOR", 182, 15, theme.accent, 8);
    const buffers = cameraFrame(t, edge);
    if (buffers.color) c.drawImage(buffers.color, 181, 30, 130, 97.5);
    if (edge && buffers.edges) {
      const divider = 25 + (1 + Math.sin(t * 0.5)) * 38;
      c.save();
      c.beginPath();
      c.rect(181 + divider, 30, 130 - divider, 97.5);
      c.clip();
      c.drawImage(buffers.edges, 181, 30, 130, 97.5);
      c.restore();
      line(
        c,
        [
          [181 + divider, 30],
          [181 + divider, 128],
        ],
        theme.accent,
        1.5,
      );
      label(c, "σ 0.6   low 20   high 55", 181, 145, theme.fgDim, 7.5);
    } else if (!edge) {
      const threshold = Math.floor(t / 5) % 2 ? 0.7 : 0.4;
      c.save();
      c.beginPath();
      c.rect(181, 30, 130, 97.5);
      c.clip();
      CAMERA_OBJECTS.forEach((object, i) => {
        const dx = object.x - at.x,
          dy = object.y - at.y,
          depth = dx * Math.cos(at.angle) + dy * Math.sin(at.angle),
          lateral = -dx * Math.sin(at.angle) + dy * Math.cos(at.angle);
        if (depth <= 30) return;
        const x = 181 + (50 + (55 * lateral) / depth) * 1.3,
          y = 30 + (30 + (55 * 28) / depth) * 1.3;
        const size = Math.max(8, ((55 * object.r) / depth) * 2.6),
          confidence = [0.92, 0.76, 0.61, 0.86, 0.67][i];
        if (confidence < threshold || x + size < 181 || x - size > 311) return;
        c.strokeStyle = object.color;
        c.lineWidth = 1.2;
        c.strokeRect(x - size / 2, y - size / 2, size, size);
        panel(c, x - size / 2, y - size / 2 - 11, 12, 11, object.color, undefined, 0);
        label(c, String(i + 1), x - size / 2 + 6, y - size / 2 - 5, "#172b4d", 8, "center");
      });
      c.restore();
      label(c, `threshold ≥ ${threshold.toFixed(1)}`, 181, 145, theme.fgDim, 8);
    }
    c.strokeStyle = theme.fgDim;
    c.lineWidth = 0.7;
    c.strokeRect(181, 30, 130, 97.5);
  };
}

function armView(c: Context): void {
  c.translate(-36, -75);
  c.scale(0.49, 0.49);
}
function armTargets(c: Context, active: number, t: number): void {
  COURSE_TARGETS.forEach((target, i) => {
    dot(
      c,
      target.x,
      target.y,
      i === active ? 14 : 8,
      withA(i === active ? theme.warn : theme.ok, i === active ? 0.2 : 0.08),
    );
    c.beginPath();
    c.arc(target.x, target.y, i === active ? 14 + Math.sin(t * 3) * 2 : 8, 0, TAU);
    c.strokeStyle = i === active ? theme.warn : withA(theme.ok, 0.5);
    c.lineWidth = 2;
    c.stroke();
    label(c, String(i + 1), target.x, target.y, i === active ? theme.warn : theme.ok, 13, "center");
  });
}
function armLesson(inverse: boolean): PreviewRenderer {
  return (c, t) => {
    const phase = ((t % 15) / 15) * COURSE_TARGETS.length,
      i = Math.floor(phase),
      from = COURSE_TARGETS[i],
      to = COURSE_TARGETS[(i + 1) % COURSE_TARGETS.length],
      u = ease(Math.min(1, (phase - i) / 0.8));
    let q1: number, q2: number;
    if (inverse) {
      const solution = ik(mix(from.x, to.x, u), mix(from.y, to.y, u), true);
      q1 = solution.q1;
      q2 = solution.q2;
    } else {
      const a = ik(from.x, from.y, true),
        b = ik(to.x, to.y, true);
      q1 = mix(a.q1, b.q1, u);
      q2 = mix(a.q2, b.q2, u);
    }
    c.save();
    armView(c);
    drawWorkspace(c);
    armTargets(c, (i + 1) % COURSE_TARGETS.length, t);
    if (inverse) {
      const target = ik(to.x, to.y, false);
      drawArm(c, target.q1, target.q2, { ghost: true });
    }
    drawArm(c, q1, q2, { showGauges: !inverse });
    c.restore();
    label(c, inverse ? "IK → /joint_states" : "/joint_states", 12, 12, theme.accent, 9);
    label(
      c,
      inverse
        ? tx("目標を動かす", "Move the target")
        : `q1 ${((q1 * 180) / Math.PI).toFixed(0)}°   q2 ${((q2 * 180) / Math.PI).toFixed(0)}°`,
      12,
      149,
      theme.fgMid,
      9,
    );
  };
}
const pickPlace: PreviewRenderer = (c, t) => {
  const dock = Math.floor(t / 7) % 3,
    phase = (t % 7) / 7,
    docks: Point[] = [
      [245, 235],
      [400, 190],
      [555, 235],
    ],
    colors = [theme.ok, theme.warn, theme.danger],
    from: Point = [330, 348],
    to = docks[dock];
  const u = ease(Math.min(1, Math.max(0, (phase - 0.2) / 0.5)));
  const tip: Point =
    phase < 0.2
      ? [from[0], mix(275, 330, ease(phase / 0.2))]
      : phase < 0.7
        ? [mix(from[0], to[0], u), mix(330, to[1] - 15, u) - Math.sin(u * Math.PI) * 38]
        : [
            mix(to[0], from[0], ease((phase - 0.7) / 0.3)),
            mix(to[1] - 15, 275, ease((phase - 0.7) / 0.3)),
          ];
  c.save();
  armView(c);
  drawWorkspace(c);
  docks.forEach(([x, y], i) => {
    panel(c, x - 38, y - 27, 76, 54, withA(colors[i], 0.12), colors[i], 9);
    label(c, ["A", "B", "C"][i], x, y, colors[i], 18, "center");
  });
  panel(c, 175, 326, 450, 54, theme.panel2, theme.fgDim, 8);
  c.save();
  c.beginPath();
  c.rect(180, 331, 440, 44);
  c.clip();
  for (let x = 150 + ((t * 25) % 36); x < 660; x += 36)
    line(
      c,
      [
        [x, 333],
        [x + 23, 373],
      ],
      withA(theme.accent, 0.35),
      3,
    );
  c.restore();
  const solution = ik(tip[0], tip[1], true),
    held = phase >= 0.2 && phase < 0.7;
  drawArm(c, solution.q1, solution.q2);
  const actualTip = fk(solution.q1, solution.q2).ee,
    parcel = held ? [actualTip.x, actualTip.y + 16] : phase >= 0.7 ? to : from;
  panel(c, parcel[0] - 14, parcel[1] - 13, 28, 26, colors[dock], theme.canvasBg, 4);
  label(c, ["A", "B", "C"][dock], parcel[0], parcel[1], theme.onAccent, 13, "center");
  c.restore();
  label(c, "CONVEYOR →", 12, 149, theme.fgDim, 8);
};

const behavior: PreviewRenderer = (c, t) => {
  const blocked = Math.floor(t / 8) % 2 === 1,
    phase = (t % 8) / 8;
  // The edited Fallback(Sequence(Open?, Straight), Detour) selects both routes.
  panel(c, 53, 49, 211, 25, theme.panel, theme.lineSoft, 4);
  panel(c, 53, 116, 211, 35, theme.panel, theme.lineSoft, 4);
  const direct: Point[] = [
      [26, 94],
      [291, 94],
    ],
    detour: Point[] = [
      [26, 94],
      [26, 26],
      [291, 26],
      [291, 94],
    ];
  line(c, direct, withA(theme.accent, 0.45), 1.5, [3, 5]);
  line(c, detour, withA(theme.accent2, 0.5), 1.5, [3, 5]);
  if (blocked) {
    panel(c, 155, 79, 12, 31, withA(theme.warn, 0.15), theme.warn, 2);
    for (let y = 83; y < 108; y += 6)
      line(
        c,
        [
          [158, y],
          [164, y],
        ],
        theme.warn,
        2,
      );
  }
  const at = along(blocked ? detour : direct, ease(Math.min(1, Math.max(0, (phase - 0.17) / 0.7))));
  line(c, at.trace, blocked ? theme.accent2 : theme.accent, 2);
  goal(c, 291, 94, t, 9);
  bot(c, at.x, at.y, at.angle, theme.accent, 0.8, t);
  label(
    c,
    blocked ? "Fallback → Detour" : "Sequence → Straight",
    160,
    11,
    blocked ? theme.accent2 : theme.accent,
    9,
    "center",
  );
};
const imitation: PreviewRenderer = (c, t) => {
  const phase = (t % 10) / 10,
    points: Point[] = [];
  for (let x = 60; x <= 740; x += 4)
    points.push([17 + (x - 60) * 0.42, 80 + (laneCenter(x) - 250) * 0.4]);
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y - 17.6) : c.moveTo(x, y - 17.6)));
  [...points].reverse().forEach(([x, y]) => c.lineTo(x, y + 17.6));
  c.closePath();
  c.fillStyle = withA(theme.accent, 0.08);
  c.fill();
  c.strokeStyle = withA(theme.accent, 0.35);
  c.lineWidth = 1;
  c.stroke();
  line(c, points, withA(theme.fgDim, 0.55), 1, [2, 5]);
  const at = along(points, Math.min(1, phase / 0.88));
  line(c, at.trace, theme.accent, 1.6);
  bot(c, at.x, at.y, at.angle, theme.accent, 1, t);
  line(
    c,
    [
      [303, 62],
      [303, 98],
    ],
    theme.accent,
    2,
  );
  label(c, tx("操作を記録", "Record actions"), 12, 16, theme.accent, 10);
  label(
    c,
    `${tx("操作", "Action")} ${Math.sin(t * 1.2) > 0 ? "↑" : "↓"}`,
    14,
    145,
    theme.fgMid,
    10,
  );
  label(c, "observation → action", 306, 145, theme.fgDim, 8, "right");
};

function gridBoard(
  c: Context,
  left: number,
  top: number,
  cell: number,
  reinforcement: boolean,
): void {
  for (let row = 0; row < RL_HEIGHT; row++)
    for (let col = 0; col < RL_WIDTH; col++) {
      const wall = reinforcement && RL_WALLS.some((p) => p.x === col && p.y === row),
        goalCell = reinforcement && col === RL_GOAL.x && row === RL_GOAL.y,
        bonus = reinforcement && col === RL_BONUS.x && row === RL_BONUS.y;
      panel(
        c,
        left + col * cell + 0.5,
        top + row * cell + 0.5,
        cell - 1,
        cell - 1,
        stageColor(wall ? "#475569" : goalCell ? "#cbe9df" : bonus ? "#f6e5be" : "#e8eff7"),
        themeColor("#8194ae", "#3b506d"),
        0,
      );
      if (bonus)
        label(
          c,
          "★",
          left + (col + 0.5) * cell,
          top + (row + 0.5) * cell,
          theme.warn,
          13,
          "center",
        );
      if (goalCell) {
        const x = left + (col + 0.3) * cell,
          y = top + (row + 0.22) * cell;
        line(
          c,
          [
            [x, y],
            [x, y + cell * 0.6],
          ],
          theme.ok,
          1.5,
        );
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + cell * 0.4, y + cell * 0.16);
        c.lineTo(x, y + cell * 0.32);
        c.closePath();
        c.fillStyle = theme.ok;
        c.fill();
      }
    }
}
const reinforcement: PreviewRenderer = (c, t) => {
  const left = 77,
    top = 26,
    cell = 22;
  gridBoard(c, left, top, cell, true);
  const route: Point[] = [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 2],
    [2, 2],
    [3, 2],
    [4, 2],
    [5, 2],
    [6, 2],
  ].map(([x, y]) => [left + (x + 0.5) * cell, top + (y + 0.5) * cell]);
  run(c, route, t, 9, cell / 36);
  label(
    c,
    tx("試して、報酬から学ぶ", "Try actions. Learn from rewards."),
    160,
    13,
    theme.fg,
    10,
    "center",
  );
  label(
    c,
    tx("旗 = ゴール / ★ = 寄り道", "Flag = goal / ★ = detour"),
    160,
    148,
    theme.fgMid,
    8,
    "center",
  );
};
const vla: PreviewRenderer = (c, t) => {
  const red = Math.floor(t / 7) % 2 === 0,
    left = 77,
    top = 27,
    cell = 22;
  gridBoard(c, left, top, cell, false);
  for (const [row, name, color] of [
    [2, "R", "#b93745"],
    [4, "B", "#285bc7"],
  ] as const) {
    const x = left + 5.5 * cell,
      y = top + (row + 0.5) * cell;
    panel(c, x - 7.5, y - 7.5, 15, 15, color, theme.fgDim, 0);
    label(c, name, x, y, "#ffffff", 9, "center");
  }
  const cells: Point[] = red
    ? [
        [1, 2],
        [2, 2],
        [3, 2],
        [4, 2],
        [5, 2],
      ]
    : [
        [1, 2],
        [1, 3],
        [1, 4],
        [2, 4],
        [3, 4],
        [4, 4],
        [5, 4],
      ];
  const phase = (t % 7) / 7,
    step = Math.min(cells.length - 1, Math.floor(phase * cells.length));
  const path: Point[] = cells
    .slice(0, step + 1)
    .map(([x, y]) => [left + (x + 0.5) * cell, top + (y + 0.5) * cell]);
  line(c, path, theme.accent, 1.4);
  const at = path[path.length - 1],
    last = path[path.length - 2] ?? at;
  bot(c, at[0], at[1], Math.atan2(at[1] - last[1], at[0] - last[0]), theme.accent, cell / 36, t);
  label(
    c,
    red ? tx("赤い箱へ行って", "Go to the red box") : tx("青い箱へ行って", "Go to the blue box"),
    160,
    13,
    red ? theme.danger : theme.accent,
    11,
    "center",
  );
  label(c, "V + L → A", 160, 148, theme.fgMid, 9, "center");
};
const world: PreviewRenderer = (c, t) => {
  const experiment = Math.floor(t / 8) % 3,
    phase = (t % 8) / 8,
    moving = experiment === 2;
  const candidates = moving ? [127, 245, 289] : [72, 163, 244],
    selected = experiment === 1 ? 2 : 1,
    target = experiment === 0 ? 176 : 257;
  const play = ease(Math.max(0, Math.min(1, (phase - 0.28) / 0.55))),
    x = mix(72, candidates[selected] + 2, play);
  label(
    c,
    [
      tx("近い目標", "Near target"),
      tx("目標だけ変更", "Change target only"),
      tx("初速を変更", "Change initial speed"),
    ][experiment],
    160,
    15,
    theme.fg,
    10,
    "center",
  );
  panel(c, 16, 51, 288, 60, theme.floor, undefined, 0);
  for (let xx = 24; xx < 302; xx += 14)
    line(
      c,
      [
        [xx, 106],
        [xx, 111],
      ],
      theme.fgDim,
      1,
    );
  line(
    c,
    [
      [72, 45],
      [72, 124],
    ],
    theme.fgDim,
    1,
    [2, 3],
  );
  line(
    c,
    [
      [target, 44],
      [target, 124],
    ],
    theme.ok,
    2,
  );
  candidates.forEach((xx, i) => {
    label(
      c,
      [tx("なし", "None"), tx("弱い", "Weak"), tx("強い", "Strong")][i],
      xx,
      40,
      i === selected ? theme.accent : theme.fgDim,
      8,
      "center",
    );
    c.fillStyle = withA(theme.accent, i === selected ? 0.18 : 0.07);
    c.fillRect(xx - 9, 73, 18, 18);
  });
  panel(c, x - 9, 73, 18, 18, "#e9a54b", themeColor("#925b00", "#ffe4b5"), 0);
  line(
    c,
    [
      [x - 9, 78],
      [x + 9, 78],
    ],
    themeColor("#925b00", "#ffe4b5"),
    1,
  );
  candidates.forEach((xx, i) => {
    c.setLineDash([3, 2]);
    c.strokeStyle = i === selected ? theme.accent : theme.fgDim;
    c.lineWidth = i === selected ? 1.5 : 0.8;
    c.strokeRect(xx - 9, 73, 18, 18);
    c.setLineDash([]);
  });
  bot(c, mix(48, 72, Math.min(1, play * 4)), 82, 0, theme.accent, 0.9, t);
  label(c, tx("開始", "Start"), 72, 136, theme.fgDim, 9, "center");
  label(c, tx("目標", "Target"), target, 136, theme.ok, 9, "center");
};

export const lessonPreviews: Record<string, PreviewRenderer> = {
  pubsub_builder: communication("topic"),
  service_builder: communication("service"),
  action_builder: communication("action"),
  tf_puzzle: tf,
  feedforward_controller: triangle(false),
  feedback_controller: triangle(true),
  feedforward_mission: mission(false),
  feedback_mission: mission(true),
  lidar_avoidance: lidar,
  param_tuner: parameters,
  mapping_mission: mapping,
  localization_mission: localization,
  navigation,
  image_processing: imageProcessing,
  edge_detection: cameraMission(true),
  object_detection: cameraMission(false),
  joint_teleop: armLesson(false),
  ik_reach: armLesson(true),
  pick_place: pickPlace,
  behavior_tree: behavior,
  imitation_learning: imitation,
  reinforcement_learning: reinforcement,
  vla_lab: vla,
  world_model: world,
};
