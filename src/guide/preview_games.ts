// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getTheme, theme, themeColor, withA } from "../core/theme";
import { stageColor as sc } from "../lib/stage_colors";
import { drawZone } from "../lib/draw";
import { ARM, drawArm, fk, ik } from "../lib/arm";
import {
  drawRaceCarBody,
  drawFollowerBuddy,
  drawSumoOpponent,
  drawRescueVictim,
  drawPatrolEnemy,
  drawKitchenFood,
  type KitchenFood,
} from "../lib/stage_actors";
import { type PreviewRenderer, line, dot, text, bot, ease, mix } from "./preview_art";

type Point = [number, number];
const TAU = Math.PI * 2;

function rect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke?: string,
) {
  c.fillStyle = fill;
  c.fillRect(x, y, w, h);
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = 1;
    c.strokeRect(x, y, w, h);
  }
}

function circle(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  width = 1,
  fill?: string,
) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

function wall(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  rect(
    c,
    x,
    y,
    w,
    h,
    themeColor("#c5d2e3", "rgba(170, 188, 212, 0.75)"),
    themeColor("#586a82", "rgba(88, 106, 130, 0.5)"),
  );
}

/** Arc-length sampling keeps motion continuous along the demonstrated route. */
function sample(points: Point[], progress: number) {
  const lengths = points
    .slice(1)
    .map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  let distance = Math.max(0, Math.min(0.999999, progress)) * total;
  let index = 0;
  while (index < lengths.length - 1 && distance > lengths[index]) distance -= lengths[index++];
  const a = points[index],
    b = points[index + 1];
  const p = distance / lengths[index];
  return {
    x: mix(a[0], b[0], p),
    y: mix(a[1], b[1], p),
    angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
    index,
    p,
  };
}

function motion(
  c: CanvasRenderingContext2D,
  points: Point[],
  progress: number,
  t: number,
  scale = 1,
) {
  const r = sample(points, progress);
  line(c, [...points.slice(0, r.index + 1), [r.x, r.y]], withA(theme.accent, 0.45), 1.3);
  bot(c, r.x, r.y, r.angle, theme.accent, scale, t);
  return r;
}

function zone(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  label: string,
  color: string,
  t: number,
) {
  c.save();
  c.translate(x, y);
  c.scale(0.8, 0.8);
  drawZone(c, { x: 0, y: 0, r: r / 0.8 }, color, "", t);
  c.restore();
  text(c, label, x, y - r - 11, sc(color), 8);
}

function burst(c: CanvasRenderingContext2D, x: number, y: number, u: number, color: string) {
  if (u < 0 || u > 1) return;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    dot(
      c,
      x + Math.cos(a) * (5 + u * 23),
      y + Math.sin(a) * (5 + u * 23),
      1.5,
      withA(color, 1 - u),
    );
  }
}

const delivery: PreviewRenderer = (c, t) => {
  wall(c, 101, 18, 31, 47);
  wall(c, 208, 81, 33, 48);
  wall(c, 110, 102, 57, 24);
  const path: Point[] = [
    [49, 130],
    [49, 45],
    [78, 45],
    [78, 79],
    [173, 79],
    [173, 42],
    [274, 42],
    [274, 119],
    [274, 146],
    [49, 146],
    [49, 130],
  ];
  const u = (t % 14) / 14,
    pose = sample(path, u);
  const carrying = pose.index >= 1 && pose.index < 7;
  zone(c, 49, 45, 17, "PICKUP", "#087764", t);
  zone(c, 274, 119, 17, "DELIVER", "#075f93", t);
  motion(c, path, u, t, 0.98);
  if (carrying) {
    rect(c, pose.x - 7, pose.y - 25, 14, 10, sc("#925b00"), sc("#d97706"));
    text(c, "PKG", pose.x, pose.y - 20, themeColor("#ffffff", "#7c4a03"), 5.5);
  }
  if (pose.index === 7) burst(c, 274, 119, pose.p, theme.ok);
};

const follower: PreviewRenderer = (c, t) => {
  wall(c, 103, 10, 27, 27);
  wall(c, 210, 135, 38, 25);
  const position = (time: number) => ({
    x: 162 + Math.sin(time * 0.43) * 105,
    y: 80 + Math.sin(time * 0.86) * 26,
    angle: Math.atan2(Math.cos(time * 0.86) * 52, Math.cos(time * 0.43) * 105),
  });
  const leader = position(t),
    r = position(t - 0.8);
  const distance = Math.hypot(leader.x - r.x, leader.y - r.y);
  const color = distance > 19 && distance < 46 ? theme.ok : theme.warn;
  c.save();
  c.fillStyle = withA(color, 0.07);
  c.beginPath();
  c.arc(leader.x, leader.y, 46, 0, TAU);
  c.arc(leader.x, leader.y, 19, 0, TAU, true);
  c.fill("evenodd");
  c.setLineDash([3, 4]);
  circle(c, leader.x, leader.y, 19, withA(color, 0.45));
  circle(c, leader.x, leader.y, 46, withA(color, 0.45));
  c.restore();
  line(
    c,
    [
      [r.x, r.y],
      [leader.x, leader.y],
    ],
    withA(color, 0.6),
    1,
    [3, 4],
  );
  c.save();
  c.translate(leader.x, leader.y);
  c.rotate(leader.angle);
  c.scale(0.95, 0.95);
  drawFollowerBuddy(c, t, leader.angle);
  c.restore();
  bot(c, r.x, r.y, Math.atan2(leader.y - r.y, leader.x - r.x), theme.accent, 1, t);
};

const lidar: PreviewRenderer = (c, t) => {
  const blocks = [
    { x: 95, y: 20, w: 34, h: 43 },
    { x: 212, y: 98, w: 33, h: 42 },
    { x: 263, y: 28, w: 24, h: 30 },
  ];
  const robotX = 164 + Math.sin(t * 0.45) * 31,
    robotY = 82 + Math.sin(t * 0.9) * 9;
  rect(c, 0, 0, 320, 160, theme.canvasBg);
  for (let x = 0; x < 320; x += 14)
    for (let y = 0; y < 160; y += 14) {
      if (Math.hypot(x + 7 - robotX, y + 7 - robotY) > 102) continue;
      rect(
        c,
        x,
        y,
        14,
        14,
        themeColor("#edf3fb", "rgba(60,78,130,0.22)"),
        themeColor("#93a7c1", "rgba(78,96,148,0.28)"),
      );
    }
  for (const b of blocks)
    rect(
      c,
      b.x,
      b.y,
      b.w,
      b.h,
      themeColor("#8fa7c6", "rgba(120,152,210,0.55)"),
      themeColor("#075985", "#56b6e8"),
    );
  for (let i = 0; i < 50; i++) {
    const a = (i / 50) * TAU + Math.sin(t * 0.5) * 0.02,
      dx = Math.cos(a),
      dy = Math.sin(a);
    let distance = 100;
    for (let d = 4; d < distance; d += 2) {
      const x = robotX + dx * d,
        y = robotY + dy * d;
      if (blocks.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h))
        distance = d;
    }
    const x = robotX + dx * distance,
      y = robotY + dy * distance;
    line(
      c,
      [
        [robotX, robotY],
        [x, y],
      ],
      withA(theme.accentDeep, 0.17),
      0.7,
    );
    if (distance < 100) dot(c, x, y, 1.4, theme.accent);
  }
  zone(c, 65, 104, 10, "DATA", "#925b00", t);
  bot(c, robotX, robotY, Math.cos(t * 0.45) * 0.25, theme.accent, 1.1, t);
};

const patrol: PreviewRenderer = (c, t) => {
  wall(c, 119, 57, 20, 44);
  wall(c, 220, 104, 52, 15);
  const u = (t % 12) / 12,
    hacked = u > 0.4 && u < 0.88;
  const guard = {
    x: 210 + Math.sin(t * 0.65) * 32,
    y: 61,
    theta: Math.PI * 0.75 + Math.sin(t * 0.65) * 0.55,
  };
  if (!hacked) {
    c.save();
    c.translate(guard.x, guard.y);
    c.rotate(guard.theta);
    c.fillStyle = withA(theme.danger, 0.1);
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 91, -0.35, 0.35);
    c.closePath();
    c.fill();
    c.restore();
  }
  c.save();
  c.translate(guard.x, guard.y);
  c.scale(0.65, 0.65);
  drawPatrolEnemy(c, { ...guard, x: 0, y: 0 }, hacked, t);
  c.restore();
  const color = hacked ? theme.ok : theme.accent;
  rect(c, 49, 32, 27, 33, withA(color, 0.12), color);
  for (let y = 38; y < 61; y += 6)
    line(
      c,
      [
        [52, y],
        [73, y],
      ],
      withA(color, 0.6),
      1,
    );
  text(c, hacked ? "✓" : "CAM", 62, 49, color, hacked ? 13 : 8);
  let r;
  if (u < 0.42)
    r = motion(
      c,
      [
        [42, 125],
        [84, 80],
      ],
      ease(Math.min(1, u / 0.25)),
      t,
      0.95,
    );
  else
    r = motion(
      c,
      [
        [84, 80],
        [84, 130],
        [285, 130],
        [285, 145],
        [42, 145],
        [42, 125],
      ],
      (u - 0.42) / 0.58,
      t,
      0.95,
    );
  if (u >= 0.25 && u <= 0.42)
    line(
      c,
      [
        [r.x, r.y],
        [63, 49],
      ],
      theme.accent,
      1.4,
      [2, 3],
    );
};

const racing: PreviewRenderer = (c, t) => {
  rect(c, 0, 0, 320, 160, sc("#e7eff8"));
  const path: Point[] = [
    [160, 134],
    [227, 134],
    [269, 122],
    [284, 91],
    [280, 57],
    [262, 27],
    [222, 12],
    [168, 9],
    [114, 12],
    [72, 28],
    [41, 58],
    [33, 93],
    [52, 122],
    [101, 134],
    [160, 134],
  ];
  line(c, path, sc("#637892"), 35);
  line(c, path, sc("#cad6e5"), 33);
  line(c, path, sc("#925b00"), 1, [4, 6]);
  for (let x = 156; x < 164; x += 3)
    for (let y = 117; y < 152; y += 5)
      rect(c, x, y, 3, 5, ((x - 156) / 3 + (y - 117) / 5) % 2 ? "#ffffff" : "#172b4d");
  for (const [x, y, label] of [
    [280, 57, "CP1"],
    [168, 9, "CP2"],
    [41, 58, "CP3"],
  ] as const) {
    circle(c, x, y, 8, withA(theme.warn, 0.7), 1, withA(theme.warn, 0.1));
    if (y > 20) text(c, label, x, y - 14, theme.warn, 7);
  }
  const entrants = [
    { bodyColor: "#fef3e8", outline: "#2d2540", accent: "#075f93", isPlayer: true, lag: 0 },
    { bodyColor: "#be2949", outline: "#7f1d1d", accent: "#fcd34d", isPlayer: false, lag: 0.075 },
    { bodyColor: "#a3e635", outline: "#3f6212", accent: "#fef3e8", isPlayer: false, lag: 0.13 },
  ];
  for (const e of entrants) {
    const r = sample(path, (((t / 11 - e.lag) % 1) + 1) % 1);
    c.save();
    c.translate(r.x, r.y);
    c.rotate(r.angle);
    c.scale(0.85, 0.85);
    drawRaceCarBody(c, e, t);
    c.restore();
  }
  text(c, "LAP 1 / 3", 159, 73, theme.accent, 10);
};

function pitch(c: CanvasRenderingContext2D, tennis = false) {
  rect(c, 0, 0, 320, 160, sc(tennis ? "#dcecf9" : "#dce8f5"));
  rect(c, 14, 20, 292, 121, sc(tennis ? "#cce7df" : "#cfebdb"), sc(tennis ? "#075f93" : "#2f6b52"));
  const markings = sc(tennis ? "#27644e" : "#2f6b52");
  if (!tennis) {
    for (let x = 14; x < 306; x += 48) rect(c, x, 20, 24, 121, "rgba(255,255,255,0.035)");
    for (let x = 9; x < 320; x += 13) {
      rect(c, x, 7, 6, 3, withA(x < 160 ? theme.accent : theme.danger, 0.5));
      rect(c, x, 151, 6, 3, withA(x < 160 ? theme.accent : theme.danger, 0.5));
    }
    line(
      c,
      [
        [160, 20],
        [160, 141],
      ],
      markings,
    );
    circle(c, 160, 80, 21, markings);
    dot(c, 160, 80, 1.5, markings);
    for (const x of [14, 268]) rect(c, x, 49, 38, 62, "transparent", markings);
    for (const x of [14, 289]) rect(c, x, 62, 17, 36, "transparent", markings);
    for (const x of [3, 306]) {
      rect(c, x, 65, 11, 31, withA(theme.accent, 0.15), markings);
      for (let y = 69; y < 96; y += 5)
        line(
          c,
          [
            [x, y],
            [x + 11, y],
          ],
          withA(markings, 0.5),
          0.7,
        );
    }
  } else {
    rect(c, 160, 20, 146, 121, sc("rgba(56,117,98,0.08)"));
    for (const y of [36, 125])
      line(
        c,
        [
          [14, y],
          [306, y],
        ],
        markings,
      );
    for (const x of [92, 228])
      line(
        c,
        [
          [x, 36],
          [x, 125],
        ],
        markings,
      );
    line(
      c,
      [
        [92, 80],
        [228, 80],
      ],
      markings,
    );
    rect(c, 162, 16, 5, 130, "rgba(0,0,0,0.2)");
    rect(c, 159, 14, 3, 133, sc("#dbeafe"));
    for (let y = 20; y < 142; y += 5)
      line(
        c,
        [
          [159, y],
          [162, y + 2],
        ],
        "rgba(15,23,42,0.65)",
        0.7,
      );
    dot(c, 160, 14, 2.5, theme.warn);
    dot(c, 160, 147, 2.5, theme.warn);
  }
}

function teamRobot(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  team: "P" | "E",
  t: number,
  size = 0.9,
) {
  bot(c, x, y, angle, theme.accent, size, t);
  circle(c, x, y, 15 * size, team === "P" ? theme.accent : theme.danger, 1.3);
}

const soccer: PreviewRenderer = (c, t) => {
  pitch(c);
  const u = (t % 9) / 9,
    pass = ease(Math.min(1, u / 0.28)),
    dribble = ease(Math.max(0, Math.min(1, (u - 0.28) / 0.35))),
    shot = ease(Math.max(0, Math.min(1, (u - 0.63) / 0.2)));
  const receiverX = mix(157, 225, dribble),
    receiverY = mix(108, 83, dribble);
  teamRobot(c, 80, 56, 0.6, "P", t, 0.8);
  teamRobot(c, receiverX, receiverY, -0.1, "P", t);
  teamRobot(c, 230, 50 + Math.sin(t * 0.8) * 16, Math.PI, "E", t, 0.85);
  teamRobot(c, 280, 81 + Math.sin(t) * 10, Math.PI, "E", t, 0.75);
  let ball: Point;
  if (u < 0.28) {
    ball = [mix(93, 172, pass), mix(61, 108, pass)];
    line(
      c,
      [
        [93, 61],
        [172, 108],
      ],
      withA(theme.accent, 0.5),
      1.2,
      [3, 4],
    );
  } else if (u < 0.63) ball = [receiverX + 15, receiverY - 2];
  else ball = [mix(240, 309, shot), mix(81, 78, shot)];
  c.save();
  c.globalAlpha = u > 0.9 ? (1 - u) / 0.1 : u < 0.04 ? u / 0.04 : 1;
  dot(c, ball[0], ball[1] + 2, 4, "rgba(0,0,0,0.2)");
  dot(c, ball[0], ball[1], 4, "#fef3c7");
  dot(c, ball[0] + 0.5, ball[1], 1.4, "#172b4d");
  c.restore();
  if (u > 0.82) burst(c, 307, 79, (u - 0.82) / 0.18, theme.warn);
};

const treasure: PreviewRenderer = (c, t) => {
  const path: Point[] = [
    [39, 122],
    [39, 47],
    [95, 47],
    [95, 88],
    [180, 88],
    [180, 40],
    [274, 40],
    [274, 123],
    [39, 123],
  ];
  const u = (t % 16) / 16,
    r = sample(path, u);
  rect(c, 0, 0, 320, 160, theme.canvasBg);
  for (let x = 0; x < 320; x += 16)
    for (let y = 0; y < 160; y += 16) {
      const distance = Math.hypot(x - r.x, y - r.y);
      rect(
        c,
        x,
        y,
        16,
        16,
        distance < 110 ? theme.floor : withA(theme.floor, 0.2),
        withA(theme.line, distance < 110 ? 0.25 : 0.06),
      );
    }
  for (const [x, y, w, h] of [
    [59, 61, 20, 42],
    [114, 24, 45, 44],
    [201, 69, 44, 37],
  ])
    wall(c, x, y, w, h);
  for (const [x, y, name] of [
    [95, 47, "A"],
    [180, 40, "B"],
    [274, 123, "C"],
  ] as const) {
    const close = Math.hypot(x - r.x, y - r.y) < 85;
    c.save();
    c.globalAlpha = close ? 1 : 0.35;
    rect(c, x - 9, y - 6, 18, 13, sc("#925b00"), "rgba(0,0,0,0.55)");
    rect(c, x - 9, y - 1, 18, 3, sc("#92400e"));
    rect(c, x - 2, y - 1, 4, 5, sc("#fef3c7"));
    text(c, name, x, y - 13, theme.warn, 8);
    c.restore();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    line(
      c,
      [
        [r.x, r.y],
        [r.x + Math.cos(a) * 61, r.y + Math.sin(a) * 61],
      ],
      withA(theme.accentDeep, 0.1),
      0.6,
    );
  }
  motion(c, path, u, t, 0.95);
};

const tag: PreviewRenderer = (c, t) => {
  rect(c, 8, 10, 304, 142, sc("rgba(232,239,247,0.55)"), withA(theme.accent, 0.4));
  for (const [x, y, w, h] of [
    [91, 53, 34, 44],
    [204, 65, 29, 41],
  ]) {
    rect(c, x, y, w, h, sc("rgba(94,110,160,0.85)"), sc("rgba(180,200,240,0.5)"));
    for (let i = 0; i < w - 2; i += 7)
      line(
        c,
        [
          [x + i, y + 2],
          [x + i + 6, y + 11],
        ],
        "rgba(180,200,240,0.18)",
      );
  }
  const route: Point[] = [
    [51, 120],
    [56, 35],
    [162, 34],
    [272, 36],
    [275, 127],
    [160, 128],
    [51, 120],
  ];
  for (const [lag, color] of [
    [0, theme.accent],
    [0.07, theme.danger],
    [0.13, theme.warn],
  ] as const) {
    const u = (((t / 10 - lag) % 1) + 1) % 1,
      r = sample(route, u);
    bot(c, r.x, r.y, r.angle, theme.accent, lag ? 0.92 : 1.05, t);
    circle(c, r.x, r.y, lag ? 14 : 16, color, 1.3);
    if (lag) {
      const lead = sample(route, (t / 10) % 1);
      line(
        c,
        [
          [r.x, r.y],
          [lead.x, lead.y],
        ],
        withA(color, 0.18),
        0.8,
        [2, 4],
      );
    }
  }
};

const sumo: PreviewRenderer = (c, t) => {
  circle(c, 160, 80, 70, themeColor("#79531d", "#b08d57"), 3, sc("rgba(209,220,235,0.8)"));
  c.save();
  c.setLineDash([4, 4]);
  circle(c, 160, 80, 49, withA(theme.accent, getTheme() === "light" ? 0.5 : 0.25));
  c.restore();
  for (const x of [146, 174])
    line(
      c,
      [
        [x, 71],
        [x, 89],
      ],
      withA(theme.fg, 0.6),
      1.5,
    );
  const u = (t % 8) / 8,
    approach = ease(Math.min(1, u / 0.3)),
    push = ease(Math.max(0, Math.min(1, (u - 0.3) / 0.46))),
    reset = ease(Math.max(0, (u - 0.85) / 0.15));
  const playerX = mix(113 + approach * 33 + push * 42, 113, reset),
    enemyX = mix(203 - approach * 29 + push * 45, 203, reset);
  bot(c, playerX, 80, 0, theme.accent, 1.1, t);
  c.save();
  c.translate(enemyX, 80);
  c.scale(1.05, 1.05);
  drawSumoOpponent(c, { x: 0, y: 0, theta: Math.PI }, false);
  c.restore();
  if (u > 0.28 && u < 0.4) burst(c, 161, 80, (u - 0.28) / 0.12, theme.warn);
  if (push > 0.8) {
    c.strokeStyle = withA(theme.danger, 0.7);
    c.lineWidth = 4;
    c.beginPath();
    c.arc(160, 80, 70, -0.4, 0.4);
    c.stroke();
  }
};

const battery: PreviewRenderer = (c, t) => {
  wall(c, 125, 31, 26, 60);
  wall(c, 217, 95, 37, 24);
  const u = (t % 12) / 12,
    path: Point[] = [
      [46, 83],
      [86, 119],
      [178, 119],
      [188, 50],
      [274, 50],
      [274, 141],
      [75, 141],
      [46, 83],
    ];
  const charging = u > 0.82,
    progress = charging ? 0 : u / 0.82,
    r = sample(path, progress);
  const charge = charging ? mix(0.2, 1, ease((u - 0.82) / 0.18)) : 1 - progress * 0.8;
  circle(c, 46, 83, 23, theme.warn, charging ? 2 : 1, withA(theme.warn, 0.1));
  line(
    c,
    [
      [49, 70],
      [40, 84],
      [47, 84],
      [43, 96],
      [54, 80],
      [47, 80],
    ],
    theme.warn,
    2.4,
  );
  text(c, charging ? "CHARGING" : "DOCK", 46, 49, theme.warn, 8);
  for (const [x, y] of [
    [188, 50],
    [274, 50],
  ] as const)
    circle(c, x, y, 7, theme.ok, 1.3, withA(theme.ok, 0.1));
  motion(c, path, progress, t, 1);
  rect(c, r.x - 16, r.y - 23, 32, 6, theme.panel, theme.line);
  rect(c, r.x - 14, r.y - 21, 28 * charge, 2, charge < 0.3 ? theme.danger : theme.ok);
};

const kitchen: PreviewRenderer = (c, t) => {
  const u = (t % 10) / 10,
    pickup = { x: 94, y: 111 },
    plate = { x: 232, y: 76 };
  const pickupPhase = ease(Math.min(1, u / 0.18)),
    transfer = ease(Math.max(0, Math.min(1, (u - 0.18) / 0.38))),
    returning = ease(Math.max(0, (u - 0.68) / 0.32));
  let targetX = mix(160, pickup.x, pickupPhase),
    targetY = mix(58, pickup.y - 8, pickupPhase);
  if (u > 0.18) {
    targetX = mix(pickup.x, plate.x, transfer);
    targetY = mix(pickup.y - 8, plate.y - 22, transfer) - Math.sin(transfer * Math.PI) * 35;
  }
  if (u > 0.68) {
    targetX = mix(plate.x, 160, returning);
    targetY = mix(plate.y - 22, 58, returning);
  }
  const scale = 0.43,
    base: Point = [160, 138];
  const target = {
    x: ARM.base.x + (targetX - base[0]) / scale,
    y: ARM.base.y + (targetY - base[1]) / scale,
  };
  const joints = ik(target.x, target.y, true),
    tip = fk(joints.q1, joints.q2).ee;
  circle(c, base[0], base[1], (ARM.L1 + ARM.L2) * scale, withA(theme.accent, 0.12));
  rect(c, 22, 104, 276, 27, sc("#d8e2ef"), theme.line);
  rect(c, 24, 108, 272, 18, sc("#637892"));
  for (let i = 0; i < 25; i++) {
    const x = 25 + ((i * 12 + t * 15) % 270);
    line(
      c,
      [
        [x, 109],
        [x - 5, 124],
      ],
      withA(theme.fg, 0.16),
      1,
    );
  }
  c.save();
  c.translate(plate.x, plate.y);
  c.scale(1, 0.48);
  circle(c, 0, 0, 28, theme.accent, 1.4, sc("rgba(7,95,147,0.08)"));
  c.restore();
  for (const [i, kind] of ["bun", "patty", "cheese"].entries())
    drawKitchenFood(c, kind as KitchenFood, plate.x, plate.y - i * 5, 0.7);
  if (u > 0.56) drawKitchenFood(c, "bun", plate.x, plate.y - 16, 0.7);
  if (u < 0.18) drawKitchenFood(c, "bun", pickup.x, pickup.y, 0.65);
  drawKitchenFood(c, "tomato", 37 + ((t * 12) % 35), 116, 0.55);
  drawKitchenFood(c, "lettuce", 274, 116, 0.55);
  c.save();
  c.translate(base[0], base[1]);
  c.scale(scale, scale);
  c.translate(-ARM.base.x, -ARM.base.y);
  drawArm(c, joints.q1, joints.q2);
  c.restore();
  if (u >= 0.18 && u <= 0.56)
    drawKitchenFood(
      c,
      "bun",
      base[0] + (tip.x - ARM.base.x) * scale,
      base[1] + (tip.y - ARM.base.y) * scale + 6,
      0.65,
    );
};

const swarm: PreviewRenderer = (c, t) => {
  wall(c, 127, 0, 11, 53);
  wall(c, 127, 110, 11, 50);
  wall(c, 231, 54, 10, 57);
  circle(c, 42, 85, 24, theme.ok, 1.5, withA(theme.ok, 0.1));
  text(c, "BASE", 42, 47, theme.ok, 8);
  const u = (t % 14) / 14,
    progress = u < 0.5 ? ease(u / 0.5) : 1 - ease((u - 0.5) / 0.5);
  const path: Point[] = [
      [71, 85],
      [184, 84],
      [200, 127],
      [276, 127],
    ],
    carrier = sample(path, progress),
    carrying = u >= 0.5;
  const scout = sample(
    [
      [86, 70],
      [184, 70],
      [202, 32],
      [275, 32],
      [278, 107],
    ],
    Math.min(1, progress + 0.12),
  );
  line(
    c,
    [
      [42, 85],
      [113, 80],
      [carrier.x, carrier.y],
      [scout.x, scout.y],
    ],
    withA(theme.accent2, 0.6),
    1.1,
    [3, 4],
  );
  bot(c, 113, 80, 0, theme.accent, 0.8, t);
  bot(c, scout.x, scout.y, carrying ? scout.angle + Math.PI : scout.angle, theme.accent, 0.85, t);
  bot(
    c,
    carrier.x,
    carrier.y,
    carrying ? carrier.angle + Math.PI : carrier.angle,
    theme.accent,
    1,
    t,
  );
  const victim = carrying
    ? { x: carrier.x + 17, y: carrier.y, carried: true }
    : { x: 284, y: 127, carried: false };
  c.save();
  c.translate(victim.x, victim.y);
  c.scale(0.7, 0.7);
  // The stage's label clamps to its 800px canvas. Keep the shared body and
  // position the uncarried label in this smaller viewport instead.
  drawRescueVictim(c, { x: 0, y: 0, carried: true }, 0);
  c.restore();
  if (!carrying) text(c, "BOT 1", victim.x, victim.y - 17, theme.warn, 7);
  for (const [x, y, role] of [
    [113, 62, "RELAY"],
    [scout.x, scout.y - 18, "SCOUT"],
    [carrier.x, carrier.y + 19, "CARRY"],
  ] as const)
    text(c, role, x, y, theme.accent, 7);
};

const baseball: PreviewRenderer = (c, t) => {
  const sky = c.createLinearGradient(0, 0, 0, 100);
  sky.addColorStop(0, sc("#dcecf9"));
  sky.addColorStop(1, sc("#f1f7fb"));
  c.fillStyle = sky;
  c.fillRect(0, 0, 320, 160);
  rect(c, 0, 51, 320, 39, sc("#c5d3e4"));
  for (let row = 0; row < 3; row++)
    for (let x = 6; x < 320; x += 9)
      dot(
        c,
        x,
        59 + row * 7 - Math.sin((x / 320) * Math.PI) * 5,
        1.2,
        [theme.accent, theme.warn, theme.accent2][(Math.floor(x / 9) + row) % 3],
      );
  rect(c, 0, 81, 320, 14, sc("#b8dbd5"), theme.ok);
  rect(c, 0, 95, 320, 65, sc("#87bd9c"));
  const diamond: Point[] = [
    [160, 96],
    [267, 136],
    [160, 158],
    [52, 136],
    [160, 96],
  ];
  line(c, diamond, sc("#a87348"), 12);
  line(c, diamond, themeColor("#425570", "rgba(255,255,255,0.8)"), 0.8);
  for (const [x, y] of diamond.slice(0, 4)) rect(c, x - 2, y - 2, 4, 4, "#f8fafc");
  for (const x of [24, 297]) {
    line(
      c,
      [
        [x, 64],
        [x, 21],
      ],
      sc("#586a82"),
      2,
    );
    rect(c, x - 15, 15, 30, 9, sc("#1e293b"));
    for (let i = 0; i < 4; i++) rect(c, x - 12 + i * 7, 17, 4, 4, themeColor("#fff", "#bae6fd"));
  }
  const u = (t % 5.5) / 5.5,
    hit = u > 0.62;
  bot(c, 62, 111, 0, theme.accent, 1.5, t);
  bot(c, 276, 121, Math.PI, theme.accent, 1.7, t);
  c.save();
  c.translate(hit ? 265 : 285, hit ? 117 : 106);
  c.rotate(hit ? Math.PI + 0.12 : -0.98);
  line(
    c,
    [
      [0, 0],
      [36, 0],
    ],
    theme.warn,
    4,
  );
  line(
    c,
    [
      [0, 0],
      [11, 0],
    ],
    sc("#475569"),
    3,
  );
  c.restore();
  rect(c, 241, 89, 25, 31, "transparent", withA(theme.accent, 0.65));
  const p = hit ? (u - 0.62) / 0.38 : u / 0.62;
  const x = hit ? 252 - p * 161 : mix(82, 252, ease(p)),
    y = hit ? 104 - p * 100 + p * p * 48 : mix(92, 104, ease(p)) - Math.sin(p * Math.PI) * 12;
  if (u < 0.97) {
    dot(c, x, y, hit ? 3.5 : 2.5 + p * 1.5, "#fef3c7");
    line(
      c,
      [
        [x - 1, y - 2],
        [x + 1, y + 2],
      ],
      theme.danger,
      0.8,
    );
  }
  if (u > 0.62 && u < 0.77) burst(c, 252, 104, (u - 0.62) / 0.15, theme.warn);
};

const tennis: PreviewRenderer = (c, t) => {
  pitch(c, true);
  const a = t * 1.15,
    leftY = 80 + Math.sin(a * 2 - 0.2) * 30,
    rightY = 80 + Math.sin(a * 2 + 0.2) * 30;
  bot(c, 45, leftY, 0, theme.accent, 1.05, t);
  bot(c, 275, rightY, Math.PI, theme.accent, 1.05, t);
  for (const [x, y, side] of [
    [45, leftY, 1],
    [275, rightY, -1],
  ]) {
    const swing = Math.pow(Math.max(0, side > 0 ? -Math.sin(a) : Math.sin(a)), 10);
    c.save();
    c.translate(x + side * 11, y - 3);
    c.rotate(side > 0 ? -0.85 + swing * 1.2 : Math.PI + 0.85 - swing * 1.2);
    line(
      c,
      [
        [0, 0],
        [17, 0],
      ],
      side > 0 ? theme.warn : sc("#b22c7a"),
      2.3,
    );
    c.beginPath();
    c.ellipse(23, 0, 8, 11, 0, 0, TAU);
    c.strokeStyle = theme.fg;
    c.lineWidth = 1.6;
    c.stroke();
    line(
      c,
      [
        [16, 0],
        [30, 0],
      ],
      withA(theme.fgDim, 0.6),
      0.7,
    );
    line(
      c,
      [
        [23, -9],
        [23, 9],
      ],
      withA(theme.fgDim, 0.6),
      0.7,
    );
    c.restore();
  }
  const x = 160 + Math.sin(a) * 93,
    groundY = 80 + Math.sin(a * 2) * 30,
    h = Math.abs(Math.cos(a)) * 12;
  dot(c, x, groundY + 3, 3, "rgba(0,0,0,0.2)");
  dot(c, x, groundY - h, 3.8, "#d9f99d");
  for (let i = 1; i <= 4; i++) {
    const q = a - i * 0.04;
    dot(
      c,
      160 + Math.sin(q) * 93,
      80 + Math.sin(q * 2) * 30 - Math.abs(Math.cos(q)) * 12,
      1.4,
      withA(theme.warn, 0.36 - i * 0.07),
    );
  }
};

export const gamePreviews: Record<string, PreviewRenderer> = {
  delivery,
  follower,
  lidar_explorer: lidar,
  patrol,
  racing,
  robo_soccer: soccer,
  treasure_map: treasure,
  tag_chase: tag,
  sumo_battle: sumo,
  battery_rush: battery,
  robo_kitchen: kitchen,
  swarm_rescue: swarm,
  robo_baseball: baseball,
  robo_tennis: tennis,
};
