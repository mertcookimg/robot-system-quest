// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { localizationStars } from "../../lib/lesson_stars";
import { stageColor } from "../../lib/stage_colors";
import { drawWrappedText } from "../../lib/canvas_text";

// localization_mission: Monte Carlo Localization (Particle Filter / AMCL)
// Sequel to mapping_mission: the map is now KNOWN and the unknown is the
// robot's own pose. Scatter ~300 hypotheses (particles) across the map, then
// drive with WASD teleop. Every step each particle is moved like the robot
// (motion update) and re-weighted by how well its predicted LiDAR scan
// matches the robot's real scan (measurement update); a low-variance
// resampler kills bad hypotheses and multiplies good ones until the cloud
// collapses onto the true pose.
//
// GOAL (GLOBAL LOCALIZATION): fill the LOCALIZE meter by converging the cloud
// onto the robot, then hold it — clear. GLOBAL RELOCALIZE (G key / screen
// button = ROS `/reinitialize_global_localization`) re-scatters the cloud at
// any time: an optional toy for replaying the convergence, and a nod to the
// kidnapped-robot problem it exists to solve.
import { type Stage, type GameContext } from "../../types";
import { getTheme, theme, themeColor, withA } from "../../core/theme";

import { defineStage } from "../../core/stage_def";
import { lessonFlow } from "../../learning/lesson_flow";
import {
  drawHint,
  drawTimer,
  fmtCanvasTwist,
  drawRobotBody,
  drawRobotLabel,
  clearBackground,
} from "../../lib/draw";
import { Particles } from "../../lib/particles";
import { teleop } from "../../lib/teleop";
import { makeOverlayPanel } from "../../lib/overlay_panel";
import { onLangChange, t, tx } from "../../i18n";
import { isOverlayPadActive } from "../../lib/overlaypad";

// ── Room grid (KNOWN map). TWO IDENTICAL ROOMS that are exact TRANSLATED copies
//    of each other (left room cols 1-5, right room cols 7-11, shifted +6), joined
//    by a shared corridor along the top (row 1). Translation — not mirroring — is
//    deliberate: the likelihood compares LiDAR beams by index, and a reflection
//    reverses beam order, so a mirror twin would NOT actually score equally. A
//    translated twin (same heading) produces a byte-identical scan, so the filter
//    genuinely cannot tell the two rooms apart and holds BOTH as candidates. The
//    single exception is one LANDMARK wall in the right room (row 7, col 10) with
//    no left-room twin: the whole puzzle is to drive to where that asymmetry
//    shows up and collapse the two candidates into one. ──
const TILE = 38;
const COLS = 14;
const ROWS = 10;
const ROBOT_R = 12;
const WORLD_Y = 30;

const LIN_SPEED = 120;
const ANG_SPEED = 2.2;
const PX_PER_M = 100;

// 0 = free, 1 = wall. The two rooms are translation-symmetric (col c in 1-5 ↔ col
// c+6 in 7-11) EXCEPT the landmark at row 7 / col 10 — see the comment above.
// prettier-ignore
const maze: number[][] = [
  [1,1,1,1,1,1,1,1,1,1,1,1,1,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,0,1],  // top corridor joins the two rooms
  [1,1,1,0,1,1,1,1,1,0,1,1,1,1],  // room ceilings; doorways at col3 & col9
  [1,0,0,0,0,0,1,0,0,0,0,0,1,1],  // Upper half of each room kept OPEN so the start
  [1,0,0,0,0,0,1,0,0,0,0,0,1,1],  // and the path up to the corridor are clear.
  [1,0,0,0,0,0,1,0,0,0,0,0,1,1],  // START sits here, in open space.
  [1,0,1,0,1,0,1,0,1,0,1,0,1,1],  // Lower half carries the SAME pillar pattern in
  [1,0,0,0,0,0,1,0,0,0,1,0,1,1],  // both rooms (left cols1-5 == right cols7-11 +6),
  [1,0,0,0,0,0,1,0,0,0,0,0,1,1],  // except the LANDMARK at col10/row7 (no twin col4)
  [1,1,1,1,1,1,1,1,1,1,1,1,1,1],
];
// The lone landmark cell that breaks the translation symmetry — deep in the
// right room, far from the start's twin, so both candidates survive until the
// robot drives across and down to it.
const LANDMARK = { col: 10, row: 7 };

// Start in the LEFT room's centre, whose translated twin (right room centre)
// looks identical from here — so the cloud splits into two candidates and stays
// split until the robot drives across to where the landmark tells them apart.
const START = { col: 3, row: 5 };

// ── Particle filter tuning ──
const N_PARTICLES = 600; // hypotheses scattered across the map. Higher than a
// plain AMCL demo on purpose: both mirror chambers must
// stay well-populated so the two candidates are visibly
// held side by side instead of one starving out.
const N_BEAMS = 12; // LiDAR beams used for the likelihood. Enough to lock the
// pose WITHIN a room quickly, so each room-blob is tight
// and the filter reliably converges once the ambiguity is
// resolved — the two identical rooms supply the ambiguity.
const MCL_HZ = 10; // filter update rate (decoupled from 60 fps render)
const MAX_RANGE = 150; // LiDAR range in px (1.5 m). Deliberately short so the
// robot sees only its local surroundings: from the
// start corner it cannot see the distant landmark, so
// the left- and right-chamber hypotheses look equally
// good and BOTH survive. The player has to drive down
// toward the landmark to break the tie. (A long range
// would reveal the landmark instantly and collapse the
// ambiguity before it can be seen.)
const RAY_STEP = 6; // raycast marching step in px
const SIGMA = 64; // measurement noise std in px (Gaussian beam model).
// Tight enough for each room-blob to gather and the
// filter to commit reliably once the two rooms are told
// apart, soft enough that the two identical rooms keep
// comparable weight until the landmark breaks the tie.
const Z_RAND = 0.05; // per-beam uniform mixture term (AMCL's z_rand). Slightly
// raised so ordinary beam mismatches barely dent a
// particle, keeping both chambers alive till the landmark
const TRANS_NOISE = 0.14; // motion noise: fraction of translation
const TRANS_NOISE_MIN = 1.6;
const ANG_NOISE = 0.11; // motion noise: fraction of rotation
const ANG_NOISE_MIN = 0.02;
const INJECT_FRAC = 0.06; // 6% random particles injected each resample — a touch
// higher so a chamber that briefly loses population
// gets re-seeded and the tie is restored
const COPY_JITTER_POS = 2.2;
const COPY_JITTER_ANG = 0.03;
// Only run a filter step after enough motion (AMCL's update_min_d / update_min_a):
// resampling a static robot destroys diversity without adding information.
const UPDATE_MIN_D = 3; // px of accumulated translation
const UPDATE_MIN_A = 0.04; // rad of accumulated rotation

// ── Convergence criteria — all computed over the DOMINANT CLUSTER (particles
//    near the best hypothesis), so the random injections and stray modes can
//    never poison the metric the way a global weighted mean would. ──
const CLUSTER_R = 70; // px: particles within this radius of the best particle
const SHARE_THRESH = 0.6; // cluster must hold >60% of the total weight
const COUNT_THRESH = 0.25; // ...and >25% of the particles — blocks a single lucky
// particle grabbing the weight from counting as converged
const SPREAD_THRESH = 42; // cluster position std must drop below this (px)
const ERR_THRESH = 34; // estimate-vs-truth error must drop below this (px)
const HOLD = 1.5; // ...sustained for this long (s) to count as converged

// ── Candidate (mode) counting — how many distinct high-weight hypotheses
//    still survive. Starts high with a global scatter, drops step by step to 1
//    as the robot drives past features that rule modes out. This is the readout
//    that makes "narrowing down" visible; it does NOT gate the clear. ──
const MODE_R = 60; // px: particles within this radius = same candidate
const MODE_MIN_SHARE = 0.15; // a cluster holding >15% of the PARTICLES counts as
// a real surviving candidate. Counting particles (not
// weight) tracks where the cloud physically sits — the
// weight can spike onto one mode long before the dots
// actually gather there, so it is a poor "candidates"
// readout.
const GATHER_SHARE = 0.22; // until the biggest cluster holds this share, the
// cloud hasn't gathered anywhere yet — it is still a
// diffuse global scatter (report "many", not a count).

// Side panel layout (right of the world).
const PANEL_X = 552;
const PANEL_W = 236;

// Big LOCALIZE meter (the clear condition itself) across the top of the world.
const METER_X = 14;
const METER_Y = 5;
const METER_W = 516;
const METER_H = 20;
// The converge part fills 0..80% of the bar; the HOLD part fills the rest.
const METER_SPLIT = 0.8;

interface P {
  x: number;
  y: number;
  theta: number;
  weight: number;
}

interface Ray {
  angle: number;
  dist: number;
}

export function makeLocalizationMission(): Stage {
  let g!: GameContext;

  const robot = {
    x: START.col * TILE + TILE / 2,
    y: WORLD_Y + START.row * TILE + TILE / 2,
    theta: 0,
  };
  const cmd = { v: 0, w: 0 };
  const fx = new Particles(); // celebration/relocalize burst fx
  let cloud: P[] = []; // the particle filter hypotheses

  // Relative beam angles, evenly spaced around the robot.
  const beam: number[] = [];
  for (let i = 0; i < N_BEAMS; i++) beam.push((i / N_BEAMS) * Math.PI * 2);

  let elapsed = 0;
  let mclAcc = 0;
  let distinguished = false;
  let holdPeak = 0;
  // Keep filter noise independent of rendering, particles and prior attempts.
  // G draws the next cloud, while a full reset repeats the exercise.
  let seed = 0;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let pubAcc = 0;
  let convergeTimer = 0; // time the cloud has stayed converged
  let bumpFlash = 0;
  let cleared = false;
  let prevG = false;

  // Odometry accumulated between filter steps (commanded, like a real robot's
  // wheel odometry — it does not know about collisions).
  let travelDs = 0;
  let travelDtheta = 0;

  // Estimate = weighted mean of the dominant cluster, refreshed each filter
  // step. clusterShare = fraction of total weight inside that cluster (the
  // convergence readout), spread = position std within it.
  let estX = robot.x,
    estY = robot.y,
    estTheta = 0;
  let clusterShare = 0; // weight fraction in the dominant cluster
  let clusterCount = 0; // particle-count fraction in it
  let spread = CLUSTER_R;
  let estErr = 0;
  let modeCount = 1; // distinct surviving candidates (readout)
  let diffuse = true; // cloud not gathered anywhere yet ("many")
  let modeCenters: { x: number; y: number; n: number }[] = []; // their locations

  // Robot's most recent real scan (for rendering).
  let lastScan: Ray[] = [];

  let editorEl: HTMLElement | null = null;
  let overlayHandle: ReturnType<typeof makeOverlayPanel> | null = null;
  let offLanguage = () => {};

  // ── Small helpers ──
  function cellCenter(col: number, row: number) {
    return { x: col * TILE + TILE / 2, y: WORLD_Y + row * TILE + TILE / 2 };
  }
  function gauss(): number {
    let u = 0,
      v = 0;
    while (u === 0) u = random();
    while (v === 0) v = random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function isWall(col: number, row: number): boolean {
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return true;
    return maze[row][col] === 1;
  }
  function randFreePose(): P {
    for (let tries = 0; tries < 50; tries++) {
      const col = 1 + Math.floor(random() * (COLS - 2));
      const row = 1 + Math.floor(random() * (ROWS - 2));
      if (maze[row][col] === 1) continue;
      return {
        x: col * TILE + TILE / 2 + (random() - 0.5) * TILE * 0.6,
        y: WORLD_Y + row * TILE + TILE / 2 + (random() - 0.5) * TILE * 0.6,
        theta: random() * Math.PI * 2,
        weight: 1 / N_PARTICLES,
      };
    }
    const c = cellCenter(START.col, START.row);
    return { x: c.x, y: c.y, theta: random() * Math.PI * 2, weight: 1 / N_PARTICLES };
  }
  function scatterAll() {
    cloud = [];
    distinguished = false;
    holdPeak = travelDs = travelDtheta = mclAcc = 0;
    for (let i = 0; i < N_PARTICLES; i++) cloud.push(randFreePose());
    convergeTimer = 0;
    // Refresh the metrics immediately (uniform weights → tiny cluster share).
    computeEstimate();
  }

  // Circle-vs-tile collision, identical scheme to mapping_mission.
  function canMoveTo(x: number, y: number): boolean {
    const minCol = Math.max(0, Math.floor((x - ROBOT_R) / TILE));
    const maxCol = Math.min(COLS - 1, Math.floor((x + ROBOT_R) / TILE));
    const minRow = Math.max(0, Math.floor((y - WORLD_Y - ROBOT_R) / TILE));
    const maxRow = Math.min(ROWS - 1, Math.floor((y - WORLD_Y + ROBOT_R) / TILE));
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        if (!isWall(c, r)) continue;
        const wx = c * TILE;
        const wy = WORLD_Y + r * TILE;
        const cx = Math.max(wx, Math.min(x, wx + TILE));
        const cy = Math.max(wy, Math.min(y, wy + TILE));
        const dx = x - cx,
          dy = y - cy;
        if (dx * dx + dy * dy < ROBOT_R * ROBOT_R) return false;
      }
    }
    return true;
  }

  // Raycast to the nearest wall from (x, y) along absolute `angle`.
  function rayDist(x: number, y: number, angle: number): number {
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    for (let d = RAY_STEP; d <= MAX_RANGE; d += RAY_STEP) {
      const col = Math.floor((x + dx * d) / TILE);
      const row = Math.floor((y + dy * d - WORLD_Y) / TILE);
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return d;
      if (maze[row][col] === 1) return d;
    }
    return MAX_RANGE;
  }

  // ── One particle-filter iteration: motion → measurement → resample ──
  function mclStep() {
    // 1. Motion update — replay the accumulated odometry onto every particle
    //    with noise. Rotate first, then translate along the new heading.
    const ds = travelDs;
    const dth = travelDtheta;
    travelDs = 0;
    travelDtheta = 0;
    for (const p of cloud) {
      p.theta += dth + gauss() * (ANG_NOISE * Math.abs(dth) + ANG_NOISE_MIN);
      const d = ds + gauss() * (TRANS_NOISE * Math.abs(ds) + TRANS_NOISE_MIN);
      p.x += d * Math.cos(p.theta);
      p.y += d * Math.sin(p.theta);
    }

    // 2. Measurement update — the robot's REAL scan (ground truth pose).
    const zRobot: number[] = [];
    lastScan = [];
    for (let i = 0; i < N_BEAMS; i++) {
      const a = robot.theta + beam[i];
      const d = rayDist(robot.x, robot.y, a);
      zRobot.push(d);
      lastScan.push({ angle: a, dist: d });
    }
    // The alternate starting pose is exactly six columns to the right.
    // Only a scan inconsistent with that translated path rules it out.
    if (!distinguished) {
      const start = cellCenter(START.col, START.row);
      const twinX = robot.x + 6 * TILE;
      distinguished =
        Math.hypot(robot.x - start.x, robot.y - start.y) >= TILE &&
        (!canMoveTo(twinX, robot.y) ||
          lastScan.some(
            ({ angle, dist }) => Math.abs(dist - rayDist(twinX, robot.y, angle)) >= 2 * RAY_STEP,
          ));
    }
    // Weight each particle with a per-beam Gaussian + uniform mixture
    // (AMCL's z_hit + z_rand beam model). The uniform floor keeps the weight
    // field smooth: one wrong beam dents a particle instead of erasing it,
    // which prevents premature collapse onto a single wrong hypothesis.
    let wsum = 0;
    for (const p of cloud) {
      let w = 1;
      for (let i = 0; i < N_BEAMS; i++) {
        const zp = rayDist(p.x, p.y, p.theta + beam[i]);
        const err = zRobot[i] - zp;
        w *= Math.exp(-(err * err) / (2 * SIGMA * SIGMA)) + Z_RAND;
      }
      p.weight = w + 1e-300;
      wsum += p.weight;
    }
    if (wsum > 0) for (const p of cloud) p.weight /= wsum;
    else for (const p of cloud) p.weight = 1 / N_PARTICLES;

    // 3. Estimate (dominant-cluster mean) + spread — computed BEFORE
    //    resampling so the weights are still meaningful.
    computeEstimate();

    // 4. Low-variance resampling + a few random injections (helps recover from
    //    the kidnapped-robot problem and prevents particle depletion).
    resample();
  }

  function computeEstimate() {
    // Anchor the dominant cluster on the highest-weight particle, then take
    // the weighted mean over its neighborhood only. A global weighted mean
    // would be dragged around by injected particles and secondary modes.
    let best = cloud[0];
    for (const p of cloud) if (p.weight > best.weight) best = p;
    const r2 = CLUSTER_R * CLUSTER_R;
    let sx = 0,
      sy = 0,
      sc = 0,
      ss = 0,
      wsum = 0,
      cnt = 0;
    for (const p of cloud) {
      const dx = p.x - best.x,
        dy = p.y - best.y;
      if (dx * dx + dy * dy > r2) continue;
      sx += p.weight * p.x;
      sy += p.weight * p.y;
      sc += p.weight * Math.cos(p.theta);
      ss += p.weight * Math.sin(p.theta);
      wsum += p.weight;
      cnt++;
    }
    // Weights are normalized to 1 over the full cloud, so the cluster's
    // weight sum IS its share of the total probability mass.
    clusterShare = wsum;
    clusterCount = cnt / cloud.length;
    if (wsum > 0) {
      estX = sx / wsum;
      estY = sy / wsum;
      estTheta = Math.atan2(ss, sc);
    }
    let varsum = 0;
    for (const p of cloud) {
      const dx = p.x - best.x,
        dy = p.y - best.y;
      if (dx * dx + dy * dy > r2) continue;
      const ex = p.x - estX,
        ey = p.y - estY;
      varsum += p.weight * (ex * ex + ey * ey);
    }
    spread = wsum > 0 ? Math.sqrt(varsum / wsum) : CLUSTER_R;
    estErr = Math.hypot(estX - robot.x, estY - robot.y);
    modeCount = countModes();
  }

  // How many distinct places the cloud physically occupies right now. Greedy
  // weight-ordered clustering: walk the particles heaviest-first, drop each
  // into the first candidate within MODE_R or open a new one, then count the
  // candidates holding a meaningful share of the PARTICLES. Starts high with a
  // global scatter and drops toward 1 as driving rules candidates out.
  function countModes(): number {
    const sorted = cloud.slice().sort((a, b) => b.weight - a.weight);
    const centers: { x: number; y: number; sx: number; sy: number; n: number }[] = [];
    const r2 = MODE_R * MODE_R;
    for (const p of sorted) {
      let placed = false;
      for (const c of centers) {
        const dx = p.x - c.x,
          dy = p.y - c.y;
        if (dx * dx + dy * dy < r2) {
          c.sx += p.x;
          c.sy += p.y;
          c.n++;
          placed = true;
          break;
        }
      }
      if (!placed) centers.push({ x: p.x, y: p.y, sx: p.x, sy: p.y, n: 1 });
    }
    const N = cloud.length;
    let largest = 0;
    for (const c of centers) if (c.n > largest) largest = c.n;
    // Diffuse = nothing has gathered yet (even the densest spot is thin): the
    // cloud is still spread everywhere, which is "many candidates", not one.
    diffuse = largest < GATHER_SHARE * N;
    modeCenters = centers
      .filter((c) => c.n > MODE_MIN_SHARE * N)
      .map((c) => ({ x: c.sx / c.n, y: c.sy / c.n, n: c.n }));
    return Math.max(1, modeCenters.length);
  }

  function resample() {
    const M = cloud.length;
    const nInject = Math.floor(M * INJECT_FRAC);
    const next: P[] = [];
    // Low-variance (systematic) resampler over the whole set.
    const step = 1 / M;
    let r = random() * step;
    let c = cloud[0].weight;
    let i = 0;
    for (let m = 0; m < M; m++) {
      const U = r + m * step;
      while (U > c && i < M - 1) {
        i++;
        c += cloud[i].weight;
      }
      const src = cloud[i];
      next.push({
        x: src.x + gauss() * COPY_JITTER_POS,
        y: src.y + gauss() * COPY_JITTER_POS,
        theta: src.theta + gauss() * COPY_JITTER_ANG,
        weight: 1 / M,
      });
    }
    // Replace a random handful with fresh global samples.
    for (let k = 0; k < nInject; k++) {
      next[Math.floor(random() * M)] = randFreePose();
    }
    cloud = next;
  }

  function converged(): boolean {
    return (
      clusterShare > SHARE_THRESH &&
      clusterCount > COUNT_THRESH &&
      spread < SPREAD_THRESH &&
      estErr < ERR_THRESH
    );
  }

  // GLOBAL RELOCALIZE — optional: re-scatter the cloud and watch it re-converge
  // (mirrors the kidnapped-robot recovery service on a real robot).
  function relocalize() {
    if (cleared) return;
    scatterAll();
    fx.burst(robot.x, robot.y, "#6d42b5", 24, 200);
    g.sfx.bump();
    // Mirrors: ros2 service call /reinitialize_global_localization std_srvs/srv/Empty
    g.publish(
      "/localization/events",
      `std_msgs/msg/String data: ${JSON.stringify(JSON.stringify({ service: "/reinitialize_global_localization", success: true, particles: N_PARTICLES }))}`,
    );
    g.setStatus(t("localization_mission.status.relocalize"), "var(--accent)");
  }

  // ── Lifecycle ──
  function reset() {
    const c = cellCenter(START.col, START.row);
    robot.x = c.x;
    robot.y = c.y;
    robot.theta = 0;
    cmd.v = 0;
    cmd.w = 0;
    elapsed = 0;
    seed = 12345;
    pubAcc = 0;
    convergeTimer = 0;
    bumpFlash = 0;
    cleared = false;
    prevG = false;
    lastScan = [];
    fx.reset();
    scatterAll(); // also refreshes estimate / clusterShare / spread
    g.setStatus(t("localization_mission.status.start"), "");
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    if (editorEl) editorEl.style.display = "none";
    setupOverlay();
    reset();
  }

  function dispose() {
    offLanguage();
    overlayHandle?.dispose();
    overlayHandle = null;
  }

  function setupOverlay() {
    overlayHandle = makeOverlayPanel(
      g.overlay,
      [
        {
          kind: "choice",
          label: () =>
            tx(
              "推定がずれたら、ロボットの位置を変えずに候補をまき直せます。",
              "If the estimate drifts, scatter the dots again without moving the robot.",
            ),
          choices: [{ key: "reloc", label: () => t("localization_mission.btn.relocalize") }],
          active: () => "",
          onSelect: () => relocalize(),
        },
      ],
      { placement: "dock" },
    );
    offLanguage = onLangChange(overlayHandle.refresh);
  }

  // ── UPDATE ──
  function update(dt: number) {
    fx.update(dt);
    if (cleared) return;

    elapsed += dt;
    if (bumpFlash > 0) bumpFlash = Math.max(0, bumpFlash - dt);

    // GLOBAL RELOCALIZE on the G key (edge-triggered) — the screen button
    // calls relocalize() directly.
    const gDown = g.keys.has("g");
    if (gDown && !prevG) relocalize();
    prevG = gDown;

    // Teleop drive.
    const tw = teleop(g.keys, { baseLin: LIN_SPEED, baseAng: ANG_SPEED });
    cmd.v = tw.lin;
    cmd.w = tw.ang;

    robot.theta += cmd.w * dt;
    const nx = robot.x + cmd.v * Math.cos(robot.theta) * dt;
    const ny = robot.y + cmd.v * Math.sin(robot.theta) * dt;
    if (canMoveTo(nx, ny)) {
      robot.x = nx;
      robot.y = ny;
    } else if (cmd.v !== 0) {
      bumpFlash = 1;
      g.sfx.bump();
    }
    // Accumulate commanded odometry (collisions are invisible to odometry).
    travelDs += cmd.v * dt;
    travelDtheta += cmd.w * dt;

    // Run the particle filter at a fixed rate, but only once the robot has
    // actually moved — odometry keeps accumulating while gated, so no motion
    // is ever lost.
    mclAcc += dt;
    if (mclAcc >= 1 / MCL_HZ - 1e-9) {
      mclAcc -= 1 / MCL_HZ;
      if (Math.abs(travelDs) > UPDATE_MIN_D || Math.abs(travelDtheta) > UPDATE_MIN_A) {
        mclStep();
      }
    }
    // Keep the error readout live even between filter steps.
    estErr = Math.hypot(estX - robot.x, estY - robot.y);

    // Convergence hold timer → clear once the cloud stays converged long enough.
    if (distinguished && converged()) {
      convergeTimer += dt;
      holdPeak = Math.max(holdPeak, estErr);
    } else {
      convergeTimer = holdPeak = 0;
    }
    if (convergeTimer >= HOLD - 1e-9) {
      winStage();
      return;
    }

    // Periodic ROS publishes (topic names match the ROS Lab CLI examples).
    pubAcc += dt;
    if (pubAcc > 1 / 5) {
      pubAcc = 0;
      g.publish("/cmd_vel", fmtCanvasTwist(cmd.v / PX_PER_M, cmd.w));
      g.publish(
        "/amcl_pose",
        `geometry_msgs/msg/PoseWithCovarianceStamped summary ` +
          `x:${(estX / PX_PER_M).toFixed(2)} y:${(estY / PX_PER_M).toFixed(2)} ` +
          `θ:${estTheta.toFixed(2)} spread:${(spread / PX_PER_M).toFixed(2)}m`,
      );
      g.publish(
        "/particle_cloud",
        `nav2_msgs/msg/ParticleCloud particles:${cloud.length} spread:${(spread / PX_PER_M).toFixed(2)}m`,
      );
      if (lastScan.length) {
        g.publish(
          "/scan",
          `sensor_msgs/msg/LaserScan ranges:[${lastScan.map((ray) => (ray.dist / PX_PER_M).toFixed(2)).join(",")}]`,
        );
      }
    }

    g.setHud(makeHud());
  }

  function winStage() {
    cleared = true;
    cmd.v = 0;
    cmd.w = 0;
    fx.burst(robot.x, robot.y, "#087764", 40, 260);
    g.shake(0.5);
    g.setStatus(t("localization_mission.status.clear"), "var(--ok)");
    const stars = localizationStars(holdPeak / PX_PER_M);
    const stats =
      `Converged onto the true pose<br>` +
      `Peak error during hold <b>${(holdPeak / PX_PER_M).toFixed(2)} m</b><br>` +
      `Time <b>${elapsed.toFixed(2)} s</b>`;
    g.awardStars(stars, stats, undefined, { timeSeconds: elapsed });
  }

  function convergencePct(): number {
    // Fraction of particles physically inside the dominant cluster — starts
    // near 0% with a uniform scatter and approaches 100% as the survivors
    // gather in one place. (Weight share is too jumpy for a progress bar:
    // one lucky particle can spike it for a frame.) The ~4% injected
    // particles are always elsewhere, so 90% counts as fully converged.
    return Math.min(1, clusterCount / 0.9) * 100;
  }

  // Single 0..1 progress value behind the LOCALIZE meter = the clear condition
  // itself. Gathering fills the first METER_SPLIT of the bar; the HOLD seconds
  // fill the rest. A cloud gathered in the WRONG place is discounted by the
  // estimate error, so a false convergence never fills the bar.
  function meterProgress(): number {
    if (cleared) return 1;
    const conv = convergencePct() / 100;
    const errFactor = estErr < ERR_THRESH ? 1 : Math.max(0.1, ERR_THRESH / estErr);
    const holdFrac = Math.min(1, convergeTimer / HOLD);
    return Math.min(1, METER_SPLIT * conv * errFactor + (1 - METER_SPLIT) * holdFrac);
  }

  function goalLine(): string {
    return distinguished
      ? tx(
          "部屋の違いを確認。推定位置を1.5秒間安定させよう",
          "Rooms distinguished. Hold the estimate for 1.5 s.",
        )
      : t("localization_mission.hud.goal.step1");
  }

  // Candidate readout text: "many" while the cloud is still a diffuse scatter,
  // otherwise the number of gathered clusters.
  function modeLabel(): string {
    return diffuse && !cleared ? t("localization_mission.hud.modes.many") : `${modeCount}`;
  }
  // True only when the cloud has genuinely split into ≥2 gathered candidates
  // (a diffuse scatter is uncertainty, not a clean two-way tie).
  function isTwoWayTie(): boolean {
    return !cleared && !diffuse && modeCount >= 2;
  }

  function makeHud(): string[] {
    return [
      goalLine(),
      `${t("localization_mission.hud.meter")}: ${(meterProgress() * 100).toFixed(0)}%`,
      `${t("localization_mission.hud.modes")}: ${modeLabel()}`,
      `${t("localization_mission.hud.particles")}: ${cloud.length}`,
      `${t("localization_mission.hud.spread")}: ${(spread / PX_PER_M).toFixed(2)} m`,
      `${t("localization_mission.hud.err")}: ${(estErr / PX_PER_M).toFixed(2)} m`,
      `hold: ${convergeTimer.toFixed(1)} / ${HOLD}s · max ${(holdPeak / PX_PER_M).toFixed(2)}m`,
      `time: ${elapsed.toFixed(1)}s`,
    ];
  }

  // ── DRAW ──
  function draw() {
    const ctx = g.ctx;
    clearBackground(ctx);
    drawWorld(ctx);
    drawParticleCloud(ctx);
    drawCandidateRings(ctx);
    drawLidarRays(ctx);
    drawEstimate(ctx);
    // True robot sprite.
    ctx.save();
    ctx.translate(robot.x, robot.y);
    ctx.rotate(robot.theta);
    drawRobotBody(ctx, bumpFlash, elapsed);
    ctx.rotate(-robot.theta);
    drawRobotLabel(ctx);
    ctx.restore();
    fx.draw(ctx);
    drawSidePanel(ctx);
    drawMeter(ctx);
    drawTimer(ctx, elapsed, g.getBestTime());
    drawHint(ctx, drivingHint());
  }

  function drivingHint(): string {
    if (cleared) return t("localization_mission.status.clear");
    if (convergeTimer > 0) {
      const seconds = (Math.ceil((HOLD - convergeTimer) * 10) / 10).toFixed(1);
      return tx(
        `位置が絞れました。キーやスティックを離して、あと${seconds}秒待とう。`,
        `Position found. Release the controls and wait ${seconds} s.`,
      );
    }
    if (isOverlayPadActive())
      return tx(
        "🎮 Aで候補をまき直す · Bで走行に戻る",
        "🎮 A scatters the dots · B returns to driving",
      );
    if (bumpFlash > 0)
      return tx(
        "壁に接触。いったん止まり、← → / A Dで向きを変えよう。",
        "Hit a wall. Stop and turn with ← → / A D.",
      );
    if (distinguished)
      return tx(
        "部屋を特定。← → / A Dで少し旋回し、青い点を集めよう。",
        "Room identified. Turn a little with ← → / A D to bring the blue dots together.",
      );
    if (!lastScan.length) return t("localization_mission.hint");
    return tx(
      "↑ / Wで1マス以上前進し、上の通路や★の壁を観測。← → / A Dで旋回。",
      "Drive at least one tile (↑ / W) to see the upper corridor or ★ wall. Turn with ← → / A D.",
    );
  }

  // ── The clear condition as one big meter ──
  function drawMeter(ctx: CanvasRenderingContext2D) {
    const progress = meterProgress();
    const splitX = METER_X + METER_W * METER_SPLIT;
    ctx.save();
    // Track.
    ctx.fillStyle = withA(theme.scrim, 0.9);
    ctx.fillRect(METER_X, METER_Y, METER_W, METER_H);
    // Converge segment (blue) + hold segment (green).
    const fillW = METER_W * Math.min(progress, METER_SPLIT);
    ctx.fillStyle = stageColor("#075f93");
    ctx.fillRect(METER_X, METER_Y, fillW, METER_H);
    if (progress > METER_SPLIT) {
      ctx.fillStyle = stageColor("#087764");
      ctx.fillRect(splitX, METER_Y, METER_W * (progress - METER_SPLIT), METER_H);
    }
    // Split tick + border.
    ctx.strokeStyle = themeColor("#425570", "rgba(255,255,255,0.35)");
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(splitX + 0.5, METER_Y);
    ctx.lineTo(splitX + 0.5, METER_Y + METER_H);
    ctx.stroke();
    ctx.strokeStyle = stageColor(progress >= 1 ? "#087764" : "rgba(7, 95, 147,0.6)");
    ctx.strokeRect(METER_X + 0.5, METER_Y + 0.5, METER_W - 1, METER_H - 1);
    // Label + percent.
    ctx.font = "700 11px ui-monospace, monospace";
    ctx.textBaseline = "middle";
    const labels = () => {
      ctx.textAlign = "left";
      ctx.fillText(t("localization_mission.meter.label"), METER_X + 8, METER_Y + METER_H / 2 + 1);
      ctx.textAlign = "right";
      ctx.fillText(
        progress >= 1 ? "100% ✓" : `${(progress * 100).toFixed(0)}%`,
        METER_X + METER_W - 8,
        METER_Y + METER_H / 2 + 1,
      );
    };
    ctx.fillStyle = theme.fg;
    labels();
    // Invert only the portion over the colored progress fill.
    ctx.beginPath();
    ctx.rect(METER_X, METER_Y, METER_W * Math.min(1, progress), METER_H);
    ctx.clip();
    ctx.fillStyle = theme.onAccent;
    labels();
    ctx.restore();
  }

  function drawWorld(ctx: CanvasRenderingContext2D) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * TILE;
        const y = WORLD_Y + r * TILE;
        if (maze[r][c] === 1) {
          const isLandmark = c === LANDMARK.col && r === LANDMARK.row;
          ctx.fillStyle = themeColor(
            isLandmark ? "#f6e5be" : "#8194ae",
            isLandmark ? "#3b2f1a" : "#43536e",
          );
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = stageColor(isLandmark ? "#925b00" : "rgba(88, 106, 130,0.28)");
          ctx.lineWidth = isLandmark ? 1.5 : 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
          if (isLandmark) {
            // The one asymmetric wall — the clue that breaks the tie between
            // the two candidate chambers.
            ctx.fillStyle = stageColor("#925b00");
            ctx.font = "700 16px ui-monospace, monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("★", x + TILE / 2, y + TILE / 2 + 1);
          }
        } else {
          ctx.fillStyle = stageColor("#edf3fb");
          ctx.fillRect(x, y, TILE, TILE);
        }
      }
    }
  }

  function drawParticleCloud(ctx: CanvasRenderingContext2D) {
    ctx.save();
    for (const p of cloud) {
      // Overlapping particles in a cluster naturally read as brighter, so a
      // constant per-particle alpha communicates density.
      ctx.globalAlpha = getTheme() === "light" ? 0.8 : 0.5;
      ctx.fillStyle = stageColor("#075f93");
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
      ctx.fill();
      // Short heading tick.
      ctx.globalAlpha = getTheme() === "light" ? 0.7 : 0.35;
      ctx.strokeStyle = stageColor("#075f93");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(p.theta) * 5, p.y + Math.sin(p.theta) * 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // While more than one candidate survives, ring each cluster and label it "?"
  // so the ambiguity is unmistakable: "the robot thinks it could be HERE or
  // HERE". The rings vanish the moment the cloud collapses to a single answer.
  function drawCandidateRings(ctx: CanvasRenderingContext2D) {
    if (!isTwoWayTie()) return;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = stageColor(withA("#925b00", 0.85));
    ctx.font = "700 11px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const c of modeCenters) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = stageColor(withA("#925b00", 0.9));
      ctx.fillText("?", c.x, c.y - 34);
    }
    ctx.restore();
  }

  function drawLidarRays(ctx: CanvasRenderingContext2D) {
    if (!lastScan.length) return;
    ctx.save();
    for (const ray of lastScan) {
      const ex = robot.x + Math.cos(ray.angle) * ray.dist;
      const ey = robot.y + Math.sin(ray.angle) * ray.dist;
      ctx.strokeStyle = themeColor("rgba(8, 119, 100,0.75)", "rgba(94, 234, 212,0.28)");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(robot.x, robot.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.fillStyle = stageColor("#087764");
      ctx.beginPath();
      ctx.arc(ex, ey, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawEstimate(ctx: CanvasRenderingContext2D) {
    // Dashed line from the estimate "ghost" to the true robot = the error.
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = withA(theme.accent2, getTheme() === "light" ? 0.85 : 0.5);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(estX, estY);
    ctx.lineTo(robot.x, robot.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Estimate marker (purple diamond + heading).
    ctx.translate(estX, estY);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = stageColor("#6d42b5");
    ctx.fillStyle = stageColor(withA("#6d42b5", 0.18));
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(8, 0);
    ctx.lineTo(0, 8);
    ctx.lineTo(-8, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(estTheta) * 12, Math.sin(estTheta) * 12);
    ctx.stroke();
    ctx.fillStyle = stageColor("#6d42b5");
    ctx.font = "700 8px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText("EST", 0, -12);
    ctx.restore();
  }

  function drawSidePanel(ctx: CanvasRenderingContext2D) {
    const px = PANEL_X;
    const py = 40;
    const ph = 286;
    ctx.save();
    ctx.fillStyle = withA(theme.scrim, 0.85);
    ctx.strokeStyle = themeColor("#637892", "rgba(255,255,255,0.25)");
    ctx.lineWidth = 1;
    ctx.fillRect(px, py, PANEL_W, ph);
    ctx.strokeRect(px, py, PANEL_W, ph);

    // Title.
    ctx.fillStyle = stageColor("#075f93");
    ctx.font = "700 12px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.fillText("PARTICLE FILTER", px + 12, py + 22);
    ctx.font = "9px ui-monospace, monospace";
    ctx.textAlign = "right";
    ctx.fillStyle = stageColor("#425570");
    ctx.fillText("/amcl_pose", px + PANEL_W - 12, py + 22);

    // Single objective — the clear condition, visible from second 0.
    ctx.textAlign = "left";
    ctx.font = "700 11px ui-monospace, monospace";
    ctx.fillStyle = stageColor(cleared ? "#087764" : "#172b4d");
    ctx.fillText(
      `${cleared ? "✔" : "□"} ${t("localization_mission.check.step1")}`,
      px + 12,
      py + 48,
    );

    // Candidates remaining — the headline number. Amber while the robot is
    // still unsure (many, or a two-way tie), teal once it is down to one.
    const unsure = !cleared && (diffuse || modeCount >= 2);
    ctx.font = "700 11px ui-monospace, monospace";
    ctx.fillStyle = stageColor("#425570");
    ctx.fillText(t("localization_mission.hud.modes"), px + 12, py + 74);
    ctx.textAlign = "right";
    ctx.fillStyle = stageColor(unsure ? "#925b00" : "#087764");
    ctx.fillText(modeLabel(), px + PANEL_W - 12, py + 74);

    // Numbers (plain words — the theory lives in the ROS Lab panel).
    ctx.textAlign = "left";
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillStyle = stageColor("#425570");
    ctx.fillText(t("localization_mission.hud.particles"), px + 12, py + 100);
    ctx.fillText(t("localization_mission.hud.spread"), px + 12, py + 118);
    ctx.fillText(t("localization_mission.hud.err"), px + 12, py + 136);
    ctx.textAlign = "right";
    ctx.fillStyle = stageColor("#172b4d");
    ctx.font = "700 10px ui-monospace, monospace";
    ctx.fillText(`${cloud.length}`, px + PANEL_W - 12, py + 100);
    ctx.fillText(`${(spread / PX_PER_M).toFixed(2)} m`, px + PANEL_W - 12, py + 118);
    ctx.fillStyle = stageColor(estErr < ERR_THRESH ? "#087764" : "#925b00");
    ctx.fillText(`${(estErr / PX_PER_M).toFixed(2)} m`, px + PANEL_W - 12, py + 136);

    // Legend.
    ctx.textAlign = "left";
    ctx.font = "9px ui-monospace, monospace";
    ctx.fillStyle = stageColor("#925b00");
    ctx.fillText("■", px + 12, py + 168);
    ctx.fillStyle = stageColor("#425570");
    ctx.fillText(t("localization_mission.legend.real"), px + 26, py + 168);
    ctx.fillStyle = stageColor("#6d42b5");
    ctx.fillText("◆", px + 12, py + 184);
    ctx.fillStyle = stageColor("#425570");
    ctx.fillText(t("localization_mission.legend.est"), px + 26, py + 184);
    ctx.fillStyle = stageColor("#075f93");
    ctx.fillText("•", px + 12, py + 200);
    ctx.fillStyle = stageColor("#425570");
    ctx.fillText(t("localization_mission.legend.particles"), px + 26, py + 200);

    // Call to action — nudge toward the landmark while candidates are tied.
    ctx.font = "700 10px ui-monospace, monospace";
    if (!distinguished || isTwoWayTie()) {
      ctx.fillStyle = stageColor("#925b00");
      drawWrappedText(
        ctx,
        t("localization_mission.cta.disambiguate"),
        px + 12,
        py + 230,
        PANEL_W - 24,
        16,
      );
    } else {
      ctx.fillStyle = stageColor("#075f93");
      drawWrappedText(
        ctx,
        t("localization_mission.cta.converge"),
        px + 12,
        py + 230,
        PANEL_W - 24,
        16,
      );
    }
    ctx.restore();
  }

  return {
    id: "localization_mission",
    name: "Localization",
    lesson: "Monte Carlo Localization / Particle Filter",
    lessonCmd: "ros2 topic echo /amcl_pose",
    ros2: {
      title: tx(
        "MCL — 既知の地図の中で位置と向きを推定する",
        "MCL — estimate pose inside a known map",
      ),
      summary: tx(
        "このLessonはMCL（Monte Carlo Localization）を600粒子で実行します。移動による予測、LiDAR観測との照合、再サンプリングを繰り返して位置と向きの不確かさを更新します。Nav2のAMCL（Adaptive Monte Carlo Localization）のような粒子数の適応的調整は行いません。Gでは粒子だけを全域へ配置し直し、機体は動かしません。クリア判定には、このシミュレーションだけが知る真の位置との距離も使います。端末のspreadは粒子の位置の広がりを示す距離で、共分散行列ではありません。",
        "This lesson runs MCL (Monte Carlo Localization) with 600 fixed particles, updating pose uncertainty through motion prediction, LiDAR weighting and resampling. It does not adapt particle count like Nav2's AMCL (Adaptive Monte Carlo Localization). G redistributes only the particles, not the robot. The clear check also uses position error against ground truth available to this simulation. Terminal spread is a distance describing particle-position dispersion, not a covariance matrix.",
      ),
      msgTypes: [
        "geometry_msgs/msg/PoseWithCovarianceStamped",
        "nav2_msgs/msg/ParticleCloud",
        "sensor_msgs/msg/LaserScan",
        "std_msgs/msg/String",
        "geometry_msgs/msg/Twist",
      ],
      cli: [
        "ros2 topic echo /amcl_pose",
        "ros2 topic echo /particle_cloud --once",
        "ros2 service type /reinitialize_global_localization",
        "ros2 topic echo /localization/events",
      ],
      python: `# Fixed-count MCL sketch: motion update -> measurement update -> resample
import numpy as np

class ParticleFilter:
    def __init__(self, n, world_map):
        self.map = world_map
        self.p = sample_free_poses(world_map, n)   # (n, 3): x, y, theta
        self.w = np.full(n, 1.0 / n)

    def motion_update(self, ds, dtheta):
        n = len(self.p)
        self.p[:, 2] += dtheta + np.random.normal(0, 0.05, n)
        d = ds + np.random.normal(0, 0.02, n)
        self.p[:, 0] += d * np.cos(self.p[:, 2])
        self.p[:, 1] += d * np.sin(self.p[:, 2])

    def measurement_update(self, scan, sigma=0.3):
        for i, pose in enumerate(self.p):
            predicted = raycast(self.map, pose)     # expected ranges
            err = scan - predicted
            self.w[i] = np.exp(-np.sum(err ** 2) / (2 * sigma ** 2))
        self.w /= self.w.sum()

    def resample(self):
        # low-variance resampler + a few random injections
        idx = low_variance_sample(self.w)
        self.p = self.p[idx]
        self.w = np.full(len(self.p), 1.0 / len(self.p))`,
      realWorld: tx(
        "実機ではNav2のamcl Nodeが、既知の地図（/map）、LiDAR（/scan）、Odometry（TF odom → base_link）を入力として位置と向きを推定します。/initialposeで初期の位置・向きを与え、`/reinitialize_global_localization`で地図全域に仮説を配置し直せます。SLAMはMappingとLocalizationを別々に実行するのではなく、地図と位置・向きを互いに関連付けて推定します。",
        "On a real robot, Nav2's AMCL node estimates pose from a known /map, LiDAR /scan, and odometry (tf odom→base_link). You can provide an initial pose through /initialpose or redistribute hypotheses globally with `/reinitialize_global_localization`. SLAM does more than run separate mapping and localization processes at the same time: it estimates map and pose as a coupled problem.",
      ),
      state: {
        nodes: ["/teleop", "/robot_node", "/lidar_node", "/mcl_localizer"],
        topics: [
          {
            name: "/cmd_vel",
            type: "geometry_msgs/msg/Twist",
            pub: ["/teleop"],
            sub: ["/robot_node"],
          },
          {
            name: "/scan",
            type: "sensor_msgs/msg/LaserScan",
            pub: ["/lidar_node"],
            sub: ["/mcl_localizer"],
          },
          {
            name: "/amcl_pose",
            type: "geometry_msgs/msg/PoseWithCovarianceStamped",
            pub: ["/mcl_localizer"],
          },
          { name: "/particle_cloud", type: "nav2_msgs/msg/ParticleCloud", pub: ["/mcl_localizer"] },
          {
            name: "/localization/events",
            type: "std_msgs/msg/String",
            pub: ["/mcl_localizer"],
          },
        ],
        services: [
          {
            name: "/reinitialize_global_localization",
            type: "std_srvs/srv/Empty",
            node: "/mcl_localizer",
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
  order: 11.5,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "同じように見える部屋でも、観測と地図を比べて居場所を絞り込みます。",
        en: "Compare observations with the map to distinguish similar rooms.",
      },
      steps: [
        {
          icon: "map",
          title: {
            ja: "複数の場所を候補に",
            en: "Start with candidates",
          },
          text: {
            ja: "青い粒子は「ここかもしれない」という位置と向きです。",
            en: "Blue particles are candidate positions and headings.",
          },
        },
        {
          icon: "sense",
          title: {
            ja: "特徴のある壁を見る",
            en: "Observe a distinct wall",
          },
          text: {
            ja: "★付近へ移動し、模擬LiDARの距離と地図を比べます。",
            en: "Drive near ★ and compare simulated ranges with the map.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "合う候補が集まる",
            en: "Narrow the estimate",
          },
          text: {
            ja: "候補の広がりと、推定位置のずれを確かめます。",
            en: "Watch particle spread and estimated-position error shrink.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "観測と地図を比べて、自分の場所を絞り込む",
      en: "Find your position from ranges and a map",
    },
    learn: {
      ja: "青い粒子は、ロボットがいるかもしれない位置と向きです。似た部屋では候補が分かれます。模擬LiDARの距離と地図を照合し、特徴のある壁で候補が絞られる様子を見ましょう。",
      en: "Blue particles represent possible robot poses. Similar rooms leave several possibilities. Compare simulated LiDAR ranges with the map and watch a distinctive wall help narrow the candidates.",
    },
    goal: {
      ja: "1マス以上移動し、★の壁や上の通路で部屋の違いを観測しましょう。粒子が実際の位置の近くに集まった状態を1.5秒保ちます。",
      en: "Move at least one tile. Distinguish the rooms near the ★ wall or upper corridor, then keep the particles close to the true pose for 1.5 seconds.",
    },
    first: {
      ja: "画面の移動パッド、またはWASD／矢印キーで★の壁が見える場所へ進みます。青い粒子と紫の推定位置（EST）がどう変わるか見てみましょう。",
      en: "Use the on-screen driving pad or WASD/arrows to approach the wall marked ★. Watch the blue particles and purple estimated position (EST).",
    },
    details: {
      ja: "MCL（Monte Carlo Localization）は、多数の粒子で位置と向きの候補を表します。移動に合わせて候補を動かし、観測と地図が合う候補に大きな重みを付け、その重みに応じて選び直します（再サンプリング）。この教材は600粒子に固定し、Nav2のAMCLのような粒子数の調整はしません。クリア判定では、教材内で既知の実際の位置とのずれも確認します。実機では、候補が集中しただけで正しい場所と断定はできません。GLOBAL RELOCALIZEボタンまたはGで、機体を動かさず候補を全域へ置き直せます。",
      en: "MCL (Monte Carlo Localization) represents possible poses with particles. Motion moves the candidates; agreement between observations and the map increases their weights, and resampling selects candidates according to those weights. This lesson uses 600 fixed particles rather than adapting the count as Nav2 AMCL does. Its completion check also uses the true position known to the simulation. On a real robot, a concentrated cloud alone does not prove the estimate is correct. GLOBAL RELOCALIZE or G redistributes candidates without moving the robot.",
    },
  },
  strings: {
    ja: {
      hint: "まず← / Aで上を向き、↑ / Wで上の通路へ進んでみよう。",
      "status.start": "上の通路や★の壁を観測して、同じ形の部屋を見分けよう。Rで最初から。",
      "status.relocalize":
        "GLOBAL RELOCALIZE — 600 個の仮説を全域へ再散布 (/reinitialize_global_localization)",
      "status.clear": "LOCALIZED — 仮説が真の位置に収束した！",
      "btn.relocalize": "候補をまき直す (G)",
      "meter.label": "LOCALIZE",
      "check.step1": "自己位置を特定する",
      "hud.goal.step1": "1マス以上進み、★の壁や上の通路で部屋の違いを調べよう",
      "hud.meter": "メーター",
      "hud.modes": "残り候補",
      "hud.modes.many": "多数",
      "hud.particles": "仮説(点)の数",
      "hud.spread": "ばらつき",
      "hud.err": "推定のズレ",
      "legend.real": "真の位置 (robot)",
      "legend.est": "推定位置 (/amcl_pose)",
      "legend.particles": "仮説の点",
      "cta.converge": "走って仮説を1か所に集めよう",
      "cta.disambiguate": "★の壁や上の通路で部屋を見分けよう",
    },
    en: {
      hint: "First turn left (← / A) to face up. Drive forward (↑ / W) toward the upper corridor.",
      "status.start":
        "Observe the upper corridor or the ★ wall to tell the rooms apart. R restarts.",
      "status.relocalize":
        "GLOBAL RELOCALIZE — re-scattered 600 hypotheses (/reinitialize_global_localization)",
      "status.clear": "LOCALIZED — the hypotheses converged onto the true pose!",
      "btn.relocalize": "GLOBAL RELOCALIZE (G)",
      "meter.label": "LOCALIZE",
      "check.step1": "Find where you are",
      "hud.goal.step1": "Move a tile or more to distinguish the rooms near ★ or the upper corridor",
      "hud.meter": "meter",
      "hud.modes": "candidates left",
      "hud.modes.many": "many",
      "hud.particles": "hypotheses (dots)",
      "hud.spread": "scatter",
      "hud.err": "estimate error",
      "legend.real": "true pose (robot)",
      "legend.est": "estimate (/amcl_pose)",
      "legend.particles": "hypothesis dots",
      "cta.converge": "Drive to gather the hypotheses",
      "cta.disambiguate": "Scan the ★ wall or upper corridor",
    },
  },
  build: makeLocalizationMission,
});
