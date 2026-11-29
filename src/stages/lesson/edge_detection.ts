// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { theme, withA } from "../../core/theme";

import { stageColor } from "../../lib/stage_colors";

// edge_detection: Camera Line Follower
// Connects the blur → canny pipeline learned in image_processing to a
// pseudo-onboard camera and drives a line follower that steers on the
// centroid of the canny mask. Builds on lesson 7.
//
// The teleop + pseudo-camera plumbing (map, walls, camera capture,
// projection, physics, top-down rendering) lives in lib/camera_mission —
// this file keeps only what is specific to the canny capture gameplay.
import { type Stage, type GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { drawHint, COLORS, clearBackground } from "../../lib/draw";
import { rosAngularFromCanvas } from "../../lib/control_math";
import { toGray, gaussianBlur, cannyEdges, GAUSSIAN_SIGMA_MAX } from "../../lib/imgproc";
import { setupBlockProgram, type BlockProgramHandle } from "../../lib/block_program";
import {
  createCameraMission,
  type CameraTarget,
  PX_PER_M,
  MAP_W,
  IMG_W,
  IMG_H,
  FOCAL_LEN,
} from "../../lib/camera_mission";
import { formatPose } from "../../lib/hud";
import { t, tx } from "../../i18n";

const TOPIC_CMD = "/cmd_vel";
const TOPIC_IMG = "/image_raw";

// -- Yellow line waypoints (route hint).
const LINE_PATH: { x: number; y: number }[] = [
  { x: 60, y: 60 },
  { x: 60, y: 180 },
  { x: 150, y: 250 },
  { x: 270, y: 230 },
  { x: 360, y: 320 },
  { x: 450, y: 430 },
];

// -- Colored "observation targets" (decorative objects for canny).
const TARGETS: CameraTarget[] = [
  { x: 200, y: 230, r: 14, color: "#fb7185", label: "RED" },
  { x: 320, y: 240, r: 14, color: "#5eead4", label: "CYAN" },
  { x: 410, y: 180, r: 16, color: "#c4b5fd", label: "VIOLET" },
  { x: 130, y: 410, r: 14, color: "#fbbf24", label: "AMBER" },
  { x: 280, y: 100, r: 12, color: "#86efac", label: "GREEN" },
];

type Block =
  { kind: "gaussian_blur"; sigma: number } | { kind: "canny"; low: number; high: number };

function defaultBlock(kind: Block["kind"]): Block {
  if (kind === "gaussian_blur") return { kind, sigma: 1.0 };
  return { kind: "canny", low: 50, high: 120 };
}

export function makeCameraMission(): Stage {
  let g!: GameContext;
  const mission = createCameraMission({ targets: TARGETS, linePath: LINE_PATH });
  const { robot, particles, captured } = mission;
  let program: Block[] = [];
  let isRunning = false;
  let elapsed = 0;
  let pubAcc = 0;
  let runCount = 0;
  let cleared = false;

  // Last pipeline result.
  let camRgba: Uint8ClampedArray = new Uint8ClampedArray(IMG_W * IMG_H * 4);
  let detected: Uint8Array = new Uint8Array(IMG_W * IMG_H);

  // For the last frame: target indices currently in-view + their score
  // ratios, used to render lock-on reticles.
  const targetSeen: { idx: number; xi: number; yi: number; r: number; score: number }[] = [];
  let lastV = 0,
    lastW = 0;
  let lastPipelineMs = 0;

  let editorEl: HTMLElement | null = null;
  let statusBadgeEl: HTMLElement | null = null;
  let bp: BlockProgramHandle | null = null;

  function setStatusBadge(text: string, kind: "" | "running" | "success" | "error") {
    if (!statusBadgeEl) return;
    statusBadgeEl.textContent = text;
    statusBadgeEl.classList.remove("running", "success", "error");
    if (kind) statusBadgeEl.classList.add(kind);
  }

  function reset() {
    mission.reset();
    elapsed = 0;
    pubAcc = 0;
    cleared = false;
    isRunning = false;
    lastV = lastW = 0;
    targetSeen.length = 0;
    g.ghost.startRecording();
    setStatusBadge("idle", "");
    g.setStatus(t("edge_detection.tip"), "");
    refreshProgramUI();
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    statusBadgeEl = document.getElementById("be-status");
    if (editorEl) editorEl.style.display = "";
    mission.enter(ctx);

    if (program.length === 0 && runCount === 0) {
      // Default sample: slightly low σ → noisy but tunable to a working state.
      program = [
        { kind: "gaussian_blur", sigma: 0.6 },
        { kind: "canny", low: 35, high: 90 },
      ];
    }

    bp = setupBlockProgram<Block>({
      program,
      paletteHint: t("edge_detection.palette_hint"),
      blockKinds: [
        {
          kind: "gaussian_blur",
          label: "gaussian_blur",
          args: "sigma",
          defaults: () => defaultBlock("gaussian_blur"),
          params: (b) =>
            b.kind === "gaussian_blur"
              ? [
                  {
                    key: "sigma",
                    value: b.sigma,
                    step: 0.1,
                    min: 0,
                    max: GAUSSIAN_SIGMA_MAX,
                    unit: "σ",
                  },
                ]
              : [],
        },
        {
          kind: "canny",
          label: "canny",
          args: "low, high",
          defaults: () => defaultBlock("canny"),
          params: (b) =>
            b.kind === "canny"
              ? [
                  { key: "low", value: b.low, step: 5, unit: "low" },
                  { key: "high", value: b.high, step: 5, unit: "high" },
                ]
              : [],
        },
      ],
      isRunning: () => isRunning,
      activeWhenRunning: true,
      liveStructureEditing: true,
      onRun: () => onRun(),
      onStop: () => onStop(),
      onClear: () => {
        onStop();
        program.length = 0;
      },
    });

    reset();
    mission.captureCamera();
  }

  function dispose() {
    if (editorEl) editorEl.style.display = "none";
    bp?.dispose();
    bp = null;
    mission.leave();
  }

  function refreshProgramUI() {
    bp?.refresh();
  }

  // RUN/STOP exist as no-ops in teleop mode (used for timer reset).
  function onRun() {
    runCount++;
    mission.resetRun();
    elapsed = 0;
    pubAcc = 0;
    cleared = false;
    isRunning = true;
    lastV = lastW = 0;
    g.ghost.startRecording();
    setStatusBadge("running", "running");
    g.setStatus(t("edge_detection.run_msg"), "var(--accent)");
    refreshProgramUI();
  }

  function onStop() {
    if (!isRunning) return;
    isRunning = false;
    lastV = 0;
    lastW = 0;
    setStatusBadge("stopped", "");
    g.setStatus(t("edge_detection.stop"), "var(--warn)");
    refreshProgramUI();
  }

  // ====================================================================
  // Update each frame: capture → image processing → manual cmd_vel → physics.
  // ====================================================================
  function runImagePipeline() {
    camRgba = mission.captureCamera();
    const t0 = performance.now();
    let gray = toGray(camRgba, IMG_W, IMG_H);
    detected.fill(0);
    for (const block of program) {
      if (block.kind === "gaussian_blur") {
        gray = gaussianBlur(gray, IMG_W, IMG_H, block.sigma);
      } else if (block.kind === "canny") {
        const low = Math.max(0, Math.min(block.low, block.high));
        const high = Math.max(low, block.high);
        detected = cannyEdges(gray, IMG_W, IMG_H, low, high);
      }
    }
    lastPipelineMs = performance.now() - t0;
    // For each target: project to camera and capture if canny mask shows edges.
    updateTargetCapture();
  }

  // Circle detection score:
  //   ring match rate × (1 - inner-density penalty).
  // Ring: sample N points along the projected radius; an edge within
  // ±2px counts as a hit (lenient).
  // Inside: edges densely covering r*0.55 disc penalize (noise filter).
  function captureScore(cx: number, cy: number, projR: number): number {
    // -- Ring match rate (lenient 5x5 neighborhood).
    const N = Math.max(24, Math.floor((2 * Math.PI * projR) / 1.2));
    let ringHits = 0;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const px = Math.round(cx + projR * Math.cos(a));
      const py = Math.round(cy + projR * Math.sin(a));
      let found = false;
      for (let dy = -2; dy <= 2 && !found; dy++) {
        const yy = py + dy;
        if (yy < 0 || yy >= IMG_H) continue;
        const off = yy * IMG_W;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = px + dx;
          if (xx < 0 || xx >= IMG_W) continue;
          if (detected[off + xx]) {
            found = true;
            break;
          }
        }
      }
      if (found) ringHits++;
    }
    const ringRate = ringHits / N;

    // -- Interior edge density (penalty only for heavy noise).
    const innerR = projR * 0.55;
    const innerR2 = innerR * innerR;
    const ir = Math.max(1, Math.ceil(innerR));
    let inTotal = 0,
      inEdges = 0;
    for (let dy = -ir; dy <= ir; dy++) {
      const yy = Math.round(cy) + dy;
      if (yy < 0 || yy >= IMG_H) continue;
      const off = yy * IMG_W;
      for (let dx = -ir; dx <= ir; dx++) {
        if (dx * dx + dy * dy > innerR2) continue;
        const xx = Math.round(cx) + dx;
        if (xx < 0 || xx >= IMG_W) continue;
        inTotal++;
        if (detected[off + xx]) inEdges++;
      }
    }
    const inDensity = inTotal > 0 ? inEdges / inTotal : 0;
    // Penalty kicks in at density 0.4 and saturates at 0.7.
    const penalty = Math.max(0, Math.min(1, (inDensity - 0.4) * 3));

    return Math.max(0, ringRate * (1 - penalty));
  }

  const CAPTURE_THRESHOLD = 0.4; // 40% ring match captures the target
  const MIN_PROJ_R = 5;

  function updateTargetCapture() {
    targetSeen.length = 0;
    for (let i = 0; i < TARGETS.length; i++) {
      if (captured[i]) continue;
      const t = TARGETS[i];
      const proj = mission.projectToCamera(t.x, t.y);
      if (!proj) continue;
      const projR = (t.r * FOCAL_LEN) / proj.depth;
      // Skip targets too far away (projection too small).
      if (projR < MIN_PROJ_R) continue;
      const score = captureScore(proj.xi, proj.yi, projR);
      targetSeen.push({ idx: i, xi: proj.xi, yi: proj.yi, r: projR, score });
      if (score >= CAPTURE_THRESHOLD) {
        captured[i] = true;
        g.shake(0.18);
        particles.burst(t.x, t.y, t.color, 18, 180);
        g.sfx.pickup();
        g.publish(
          "/scan_target",
          `std_msgs/msg/String data: ${JSON.stringify(`captured ${t.label} (score ${score.toFixed(2)})`)}`,
        );
      }
    }
  }

  function update(dt: number) {
    particles.update(dt);
    if (cleared) return;
    mission.decayBump(dt);
    mission.pollTuneToggle();

    const { v, w } = mission.readDrive();
    lastV = v;
    lastW = w;

    // Only count as "running" when moving — idle doesn't advance the timer.
    if (!isRunning && (v !== 0 || w !== 0)) {
      isRunning = true;
      setStatusBadge("running", "running");
      g.setStatus(t("edge_detection.run_msg2"), "var(--accent)");
    }
    if (isRunning) elapsed += dt;
    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    // Image processing pipeline (every frame — edge map updates live).
    runImagePipeline();

    // Pseudo-publish /cmd_vel and /image_raw messages.
    pubAcc += dt;
    if (pubAcc > 0.1) {
      pubAcc = 0;
      g.publish(
        TOPIC_CMD,
        `geometry_msgs/msg/Twist linear.x:${v.toFixed(2)} angular.z:${rosAngularFromCanvas(w).toFixed(2)}`,
      );
      g.publish(
        TOPIC_IMG,
        `sensor_msgs/msg/Image ${IMG_W}x${IMG_H} bgr8 (pipeline ${lastPipelineMs.toFixed(1)}ms)`,
      );
    }

    // Physics + collision.
    if (mission.stepPhysics(v, w, dt)) {
      lastV = 0;
      lastW = 0;
    }

    // Goal: enter the GOAL zone with all targets captured.
    if (mission.goalReached()) {
      if (mission.allCaptured()) {
        isRunning = false;
        cleared = true;
        setStatusBadge("success", "success");
        g.shake(0.4);
        particles.burst(robot.x, robot.y, COLORS.OK, 36);
        const stars = elapsed < 30 ? 3 : elapsed < 50 ? 2 : 1;
        const stats =
          `Time   <b>${elapsed.toFixed(2)} s</b><br>` +
          `targets <b>${mission.capturedCount()} / ${TARGETS.length}</b><br>` +
          `pipeline <b>${lastPipelineMs.toFixed(1)} ms / frame</b>`;
        const timeSeconds = elapsed;
        g.setTimeout(() => {
          g.sfx.clear();
          g.showClear(stars, stats, { timeSeconds });
        }, 350);
      } else {
        // At least one target still uncaptured.
        const remaining = TARGETS.length - mission.capturedCount();
        g.setStatus(t("edge_detection.remaining", { n: remaining }), "var(--warn)");
      }
    }

    g.setHud([
      `mode:     teleop + image processing`,
      `pose:     ${formatPose(robot, { pxPerM: PX_PER_M })}`,
      `targets:  ${mission.capturedCount()} / ${TARGETS.length} captured`,
      `cmd_vel:  v=${v.toFixed(2)} m/s  w=${w.toFixed(2)} rad/s`,
      `pipeline: ${lastPipelineMs.toFixed(1)} ms / frame   image: ${IMG_W}×${IMG_H}`,
    ]);
  }

  // ====================================================================
  // Draw
  // ====================================================================
  function draw() {
    const c = g.ctx;
    clearBackground(c);

    // Left: top-down map (world, targets, goal, trail, ghost, robot, …).
    mission.drawTopDown(c, elapsed);

    // ------ Right pane: camera + canny ------
    drawRightPanel(c);

    drawHint(c, t("edge_detection.hint"));
  }

  function drawRightPanel(c: CanvasRenderingContext2D) {
    const x0 = MAP_W + 20;
    c.save();
    mission.drawRightPanelFrame(c);
    c.fillStyle = stageColor("#075f93");
    c.font = "700 12px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText("CAMERA", x0, 22);
    c.fillStyle = stageColor("#586a82");
    c.font = "9px ui-monospace, monospace";
    c.fillText(`${IMG_W}×${IMG_H} bgr8`, x0 + 80, 22);

    // Input camera image.
    c.drawImage(mission.camCanvas, x0, 32);
    c.strokeStyle = theme.fgDim;
    c.strokeRect(x0 - 1, 31, IMG_W + 2, IMG_H + 2);

    // Reticles stay inside the camera frame as targets enter or leave view.
    c.save();
    c.beginPath();
    c.rect(x0, 32, IMG_W, IMG_H);
    c.clip();
    // Targets in view get a lock-on reticle and a score-progress bar.
    for (const seen of targetSeen) {
      const t = TARGETS[seen.idx];
      const cx = x0 + seen.xi;
      const cy = 32 + seen.yi;
      const rr = Math.max(8, seen.r * 1.4);
      // Ring (color = target color, thickness = score).
      c.strokeStyle = t.color;
      c.lineWidth = 1 + seen.score * 2.5;
      c.globalAlpha = 0.75;
      c.beginPath();
      c.arc(cx, cy, rr, 0, Math.PI * 2);
      c.stroke();
      // Score bar (under the ring).
      c.globalAlpha = 1;
      c.fillStyle = stageColor("rgba(0,0,0,0.5)");
      c.fillRect(cx - rr, cy + rr + 2, rr * 2, 4);
      c.fillStyle = t.color;
      c.fillRect(cx - rr, cy + rr + 2, rr * 2 * seen.score, 4);
      // Label.
      c.font = "700 9px ui-monospace, monospace";
      c.textAlign = "center";
      const labelWidth = c.measureText(t.label).width + 6;
      const labelX = Math.max(x0 + labelWidth / 2, Math.min(x0 + IMG_W - labelWidth / 2, cx));
      const labelY = Math.max(32, Math.min(32 + IMG_H - 13, cy - rr - 13));
      c.fillStyle = "#172b4d";
      c.fillRect(labelX - labelWidth / 2, labelY, labelWidth, 13);
      c.fillStyle = t.color;
      c.fillText(t.label, labelX, labelY + 10);
    }

    c.restore();
    // Progress counter overlaid on the camera image.
    const capN = mission.capturedCount();
    c.fillStyle = withA(theme.scrim, 0.94);
    c.fillRect(x0 + 6, 32 + IMG_H - 22, 100, 16);
    c.fillStyle = stageColor(capN === TARGETS.length ? COLORS.OK : "#925b00");
    c.font = "700 11px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText(`SCANNED ${capN} / ${TARGETS.length}`, x0 + 10, 32 + IMG_H - 10);

    // DETECTED label.
    c.fillStyle = stageColor("#075f93");
    c.font = "700 12px ui-monospace, monospace";
    c.fillText("DETECTED (canny)", x0, 32 + IMG_H + 26);

    // canny mask
    drawEdgeMask(c, x0, 32 + IMG_H + 36, detected, IMG_W, IMG_H);
    c.strokeStyle = theme.fgDim;
    c.strokeRect(x0 - 1, 32 + IMG_H + 35, IMG_W + 2, IMG_H + 2);

    // Mirror the reticles onto the canny mask too.
    for (const seen of targetSeen) {
      const t = TARGETS[seen.idx];
      const cx = x0 + seen.xi;
      const cy = 32 + IMG_H + 36 + seen.yi;
      const rr = Math.max(8, seen.r * 1.4);
      c.strokeStyle = t.color;
      c.lineWidth = 1.2;
      c.globalAlpha = 0.6;
      c.beginPath();
      c.arc(cx, cy, rr, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }

    // cmd_vel readout.
    const yCmd = 32 + (IMG_H + 36) * 2 + 10;
    c.textAlign = "left";
    c.fillStyle = stageColor("#425570");
    c.font = "11px ui-monospace, monospace";
    c.fillText(`cmd_vel:`, x0, yCmd);
    c.fillStyle = stageColor("#172b4d");
    c.fillText(`v=${lastV.toFixed(2)}`, x0 + 60, yCmd);
    c.fillText(`w=${lastW.toFixed(2)}`, x0 + 130, yCmd);
    c.fillStyle = stageColor("#586a82");
    c.font = "10px ui-monospace, monospace";
    c.fillText(`pipeline ${lastPipelineMs.toFixed(1)} ms`, x0, yCmd + 18);
    c.restore();
  }

  function drawEdgeMask(
    c: CanvasRenderingContext2D,
    dx: number,
    dy: number,
    mask: Uint8Array,
    w: number,
    h: number,
  ) {
    const id = c.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const j = i * 4;
      const v = mask[i] > 0 ? 1 : 0;
      id.data[j] = v ? 125 : 8;
      id.data[j + 1] = v ? 211 : 10;
      id.data[j + 2] = v ? 252 : 18;
      id.data[j + 3] = 255;
    }
    c.putImageData(id, dx, dy);
  }

  return {
    id: "edge_detection",
    name: "Edge Detection",
    lesson: "Image Processing Mission",
    lessonCmd: "ros2 topic echo /image_raw",
    ros2: {
      title: tx(
        "Camera + Teleop — 走行しながら画像処理を観察する",
        "Camera + Teleop — observe Image Processing while driving",
      ),
      summary:
        "Image Processingで学んだGaussianBlurとCannyを、走行中の疑似カメラ画像に適用するステージです。WASD・矢印キー・ゲームパッドで遠隔操作しながら、" +
        "/image_raw相当の疑似カメラ画像にGaussianBlurとCannyを適用し続けます。" +
        "床のライン・色付きターゲット・壁を見る視点、距離、角度を変えることで、" +
        "エッジ画像がどう変化するかを直感的に理解できます。" +
        "ぼかしと閾値を調整して5色すべての輪郭を十分に検出し、GOALへ到達するとクリアです。",
      msgTypes: ["sensor_msgs/msg/Image", "geometry_msgs/msg/Twist", "std_msgs/msg/String"],
      cli: ["ros2 topic hz /image_raw", "ros2 topic echo /cmd_vel", "ros2 topic info /image_raw"],
      state: {
        nodes: ["/teleop", "/robot_node", "/camera", "/edge_observer"],
        topics: [
          {
            name: TOPIC_CMD,
            type: "geometry_msgs/msg/Twist",
            pub: ["/teleop"],
            sub: ["/robot_node"],
          },
          {
            name: TOPIC_IMG,
            type: "sensor_msgs/msg/Image",
            pub: ["/camera"],
            sub: ["/edge_observer"],
          },
          { name: "/scan_target", type: "std_msgs/msg/String", pub: ["/edge_observer"] },
        ],
      },
      python: `import cv2
from cv_bridge import CvBridge
bridge = CvBridge()

# /image_raw を subscribe しつつ /cmd_vel は teleop_twist_keyboard などから出す。
# このノードは「Canny の出力を画面表示する」だけのオブザーバ。
def image_cb(self, msg):
    img  = bridge.imgmsg_to_cv2(msg, "bgr8")
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), sigmaX=1.0)
    edges = cv2.Canny(blur, 50, 120)
    cv2.imshow("edges", edges)
    cv2.waitKey(1)`,
      realWorld: tx(
        "実機では、Controllerで遠隔操作しながら、RVizで/image_rawとCannyの出力を確認できます。色・模様・距離によってエッジの見え方が変わることを理解するのは、画像認識を利用した自律走行の基礎になります。",
        "On a real robot: teleop with a controller while watching /image_raw and the Canny output in rviz. Building intuition for how edges shift with color, texture, and distance is essential groundwork before autonomous driving.",
      ),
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
  order: 14,
  diagram: `
<svg viewBox="0 0 420 120" role="img" aria-label="robot with camera FoV pointing at colored targets">
  <!-- background scene -->
  <rect x="6" y="6" width="408" height="108" rx="8" fill="rgba(var(--scrim-rgb), 0.5)" stroke="light-dark(#b8c8dc, #627895)"/>
  <!-- camera FoV (frustum) -->
  <polygon points="62,60 414,18 414,102" fill="light-dark(rgba(7, 95, 147,0.08), rgba(125, 211, 252, 0.08))" stroke="light-dark(#075f93, #7dd3fc)" stroke-width="1" stroke-dasharray="3 2"/>
  <!-- colored targets inside -->
  <circle cx="170" cy="50" r="9" fill="light-dark(#be2949, #fda4af)"/>
  <circle cx="170" cy="50" r="13" fill="none" stroke="light-dark(#087764, #5eead4)" stroke-width="1.2" opacity="0.85" stroke-dasharray="2 1"/>
  <circle cx="240" cy="78" r="9" fill="light-dark(#087764, #5eead4)"/>
  <circle cx="240" cy="78" r="13" fill="none" stroke="light-dark(#087764, #5eead4)" stroke-width="1.2" opacity="0.85" stroke-dasharray="2 1"/>
  <circle cx="310" cy="42" r="9" fill="light-dark(#6d42b5, #c4b5fd)"/>
  <circle cx="310" cy="42" r="13" fill="none" stroke="light-dark(#087764, #5eead4)" stroke-width="1.2" opacity="0.85" stroke-dasharray="2 1"/>
  <circle cx="350" cy="80" r="9" fill="light-dark(#925b00, #fbbf24)"/>
  <circle cx="380" cy="56" r="9" fill="light-dark(#167346, #86efac)"/>
  <!-- robot with camera lens -->
  <rect x="32" y="48" width="30" height="24" rx="3" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#075f93, #7dd3fc)" stroke-width="2"/>
  <circle cx="40" cy="58" r="2" fill="light-dark(#075f93, #7dd3fc)"/>
  <circle cx="54" cy="58" r="2" fill="light-dark(#075f93, #7dd3fc)"/>
  <rect x="59" y="56" width="6" height="10" fill="light-dark(#075f93, #7dd3fc)"/>
  <text x="48" y="92" text-anchor="middle" fill="light-dark(#075f93, #7dd3fc)" font-family="ui-monospace, monospace" font-size="9">robot</text>
  <text x="48" y="104" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="8">+ camera</text>
  <!-- annotation -->
  <text x="408" y="115" text-anchor="end" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="9">teleop + canny capture</text>
</svg>
`,
  lessonModal: {
    title: {
      ja: "カメラミッション — 走行しながら5つの対象の輪郭を捉える",
      en: "Camera mission — capture five target contours while driving",
    },
    learn: {
      ja: "走行しながら、グレースケール画像をblur → cannyの順で処理し、5つのターゲットの輪郭を捉えます。Cannyは明るさの変化を抽出する処理で、色を分類しません。この教材では既知の対象位置付近に輪郭が出ているかで捕捉を判定します。",
      en: "Drive while processing grayscale images with blur → canny, and capture five target contours. Canny extracts brightness changes rather than colour classes. This lesson checks for edges near known target positions to judge capture.",
    },
    goal: {
      ja: "5つすべてのターゲットの輪郭を捕捉し、GOALに到達しましょう。",
      en: "Capture all 5 color targets with canny edges and reach GOAL.",
    },
    first: {
      ja: "WASD / 矢印キーで走行し、ブロックの数値欄でblurのsigmaとcannyのlow / highを調整しましょう。ゲームパッドではYでDRIVE / TUNEを切り替えます。",
      en: "Drive with WASD / arrows and edit blur sigma and canny low / high in the block fields. On a gamepad, Y switches between DRIVE and TUNE.",
    },
  },
  strings: {
    ja: {
      hint: "各ターゲットをカメラに収め、輪郭を捕捉 → すべて集めてGOALへ",
      palette_hint: "WASD / 矢印キーで走行。右パネルにblur → cannyの結果をリアルタイム表示",
      remaining: "残り{n}個 — 各ターゲットの輪郭を捉えてください",
      run_msg: "遠隔操作中 — WASD / 矢印キー / ゲームパッドでGOALを目指してください",
      run_msg2: "遠隔操作中 — GOALを目指してください",
      stop: "停止",
      tip: "各ターゲットの輪郭を捕捉 → すべて集めたらGOALへ",
    },
    en: {
      hint: "Frame each color target in the camera and let canny detect its edges → capture all → GOAL",
      palette_hint: "Drive with WASD/arrows. The right panel shows the live blur → canny edge map",
      remaining: "{n} target(s) left — capture with canny edges",
      run_msg: "Teleop active — drive with WASD/arrows/pad to GOAL",
      run_msg2: "Teleop active — head for GOAL",
      stop: "Stopped",
      tip: "Capture each target's contour → capture all → GOAL",
    },
  },
  build: makeCameraMission,
});
