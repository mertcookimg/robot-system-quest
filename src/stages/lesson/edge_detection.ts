// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { theme, withA } from "../../core/theme";

import { stageColor } from "../../lib/stage_colors";

// edge_detection: brightness edges after the grayscale/smoothing lesson.
// A manually driven camera mission with optional fixed-frame comparisons.
//
// The teleop + pseudo-camera plumbing (map, walls, camera capture,
// projection, physics, top-down rendering) lives in lib/camera_mission —
// this file keeps only what is specific to the canny capture gameplay.
import { type Stage, type GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { drawHint, COLORS, clearBackground } from "../../lib/draw";
import { rosAngularFromCanvas } from "../../lib/control_math";
import { toGray, gaussianBlur, cannyEdges } from "../../lib/imgproc";
import { mountEdgeControls, type EdgeSettings } from "../../lib/edge_controls";
import { isOverlayPadActive } from "../../lib/overlaypad";
import { isStageInteractionBlocked, isTypingTarget } from "../../lib/input_guard";
import "../../styles/33-edge-controls.css";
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
import { t, tx, onLangChange } from "../../i18n";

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

export function makeCameraMission(): Stage {
  let g!: GameContext;
  const mission = createCameraMission({
    targets: TARGETS,
    linePath: LINE_PATH,
    gamepadControls: "panel",
  });
  const { robot, particles, captured } = mission;
  const settings: EdgeSettings = { sigma: 1, low: 35, high: 90 };
  let frozen = false;
  let waitingForDriveRelease = false;
  let frameId = 0;
  let isRunning = false;
  let elapsed = 0;
  let pubAcc = 0;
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
  let controls: ReturnType<typeof mountEdgeControls> | null = null;
  let canvasWrap: HTMLElement | null = null;
  let canvasDisplay = "";
  let offLanguage = () => {};

  function refreshStatus() {
    if (cleared) return;
    g.setStatus(
      frozen
        ? tx("同じ画像で設定を比較中", "Comparing settings on the same frame")
        : t(isRunning ? "edge_detection.run_msg2" : "edge_detection.tip"),
      "",
    );
  }

  function captureFrame() {
    camRgba = mission.captureCamera();
    frameId++;
  }

  function reset() {
    mission.reset();
    elapsed = pubAcc = 0;
    cleared = isRunning = frozen = false;
    waitingForDriveRelease = false;
    lastV = lastW = 0;
    targetSeen.length = 0;
    if (canvasWrap) canvasWrap.style.display = canvasDisplay;
    g.ghost.startRecording();
    g.setStatus(t("edge_detection.tip"), "");
    captureFrame();
    runImagePipeline(false);
    controls?.refresh();
  }

  function toggleFreeze() {
    frozen = !frozen;
    waitingForDriveRelease = true;
    lastV = lastW = 0;
    // Capture at the current pose before pausing; projection and image stay aligned.
    captureFrame();
    if (canvasWrap) canvasWrap.style.display = frozen ? "none" : canvasDisplay;
    runImagePipeline(false);
    controls?.refresh();
    refreshStatus();
  }

  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    if (editorEl) editorEl.style.display = "none";
    canvasWrap = g.canvas.closest<HTMLElement>(".canvas-wrap");
    canvasDisplay = canvasWrap?.style.display ?? "";
    mission.enter(ctx);
    controls = mountEdgeControls({
      settings,
      frozen: () => frozen,
      onFreeze: toggleFreeze,
      onChange: () => runImagePipeline(false),
      canvas: g.canvas,
      width: IMG_W,
      height: IMG_H,
    });
    reset();
    offLanguage = onLangChange(refreshStatus);
  }

  function dispose() {
    offLanguage();
    controls?.dispose();
    controls = null;
    if (canvasWrap) canvasWrap.style.display = canvasDisplay;
    mission.leave();
  }

  // ====================================================================
  // Update each frame: capture → image processing → manual cmd_vel → physics.
  // ====================================================================
  function runImagePipeline(allowCapture = true) {
    const t0 = performance.now();
    const gray = gaussianBlur(toGray(camRgba, IMG_W, IMG_H), IMG_W, IMG_H, settings.sigma);
    detected = cannyEdges(gray, IMG_W, IMG_H, settings.low, settings.high);
    lastPipelineMs = performance.now() - t0;
    updateTargetCapture(allowCapture && !frozen);
    if (frozen) controls?.drawPreview(gray, detected);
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

  function updateTargetCapture(allowCapture: boolean) {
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
      if (allowCapture && score >= CAPTURE_THRESHOLD) {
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
    const drive = mission.readDrive();
    if (drive.v === 0 && drive.w === 0) waitingForDriveRelease = false;
    const inputBlocked =
      frozen ||
      waitingForDriveRelease ||
      isOverlayPadActive() ||
      isStageInteractionBlocked() ||
      isTypingTarget(document.activeElement);
    const { v, w } = inputBlocked ? { v: 0, w: 0 } : drive;
    lastV = v;
    lastW = w;

    // Only count as "running" when moving — idle doesn't advance the timer.
    if (!isRunning && (v !== 0 || w !== 0)) {
      isRunning = true;
      g.setStatus(t("edge_detection.run_msg2"), "var(--accent)");
    }
    if (isRunning && !frozen && !isOverlayPadActive()) elapsed += dt;
    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    // Pausing preserves the camera noise too; setting changes recompute on demand.
    if (!frozen) {
      captureFrame();
      runImagePipeline();
    }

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
        `sensor_msgs/msg/Image ${IMG_W}x${IMG_H} rgba8 frame:${frameId} frozen:${frozen} sigma:${settings.sigma} low:${settings.low} high:${settings.high} (pipeline ${lastPipelineMs.toFixed(1)}ms)`,
      );
    }

    // Physics + collision.
    if (mission.stepPhysics(v, w, dt)) {
      lastV = 0;
      lastW = 0;
    }

    // Goal: enter the GOAL zone with all targets captured.
    if (!frozen && mission.goalReached()) {
      if (mission.allCaptured()) {
        isRunning = false;
        cleared = true;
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
      `mode:     ${frozen ? "fixed-frame comparison" : "teleop + image processing"}`,
      `settings: sigma=${settings.sigma.toFixed(1)} low=${settings.low} high=${settings.high}`,
      `time:     ${elapsed.toFixed(2)} s`,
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
    c.fillText(tx("カメラ画像", "CAMERA IMAGE"), x0, 22);
    c.fillStyle = stageColor("#586a82");
    c.font = "9px ui-monospace, monospace";
    c.fillText(`${IMG_W}×${IMG_H}`, x0 + 80, 22);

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
    c.fillText(tx("明るさの境目（エッジ）", "BRIGHTNESS EDGES"), x0, 32 + IMG_H + 26);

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
      title: tx("明るさの変化からエッジを取り出す", "Extract edges from brightness changes"),
      summary:
        "L15で学んだグレースケール化・ガウシアン平滑化に続けて、明るさの変化が大きい場所をエッジとして取り出します。" +
        "簡略版Canny（キャニー法）の検出基準をプリセットで比較し、必要ならlowとhighを個別に調整できます。" +
        "画像を固定している間は走行・新たな対象の捕捉・計時を止め、同じノイズを含む画像で比較します。" +
        "標準設定のまま走行も可能です。5対象の輪郭を捕捉してGOALへ到達するとクリアです。",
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
    rgb = bridge.imgmsg_to_cv2(msg, "rgb8")  # RGB: Red, Green, Blue
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), sigmaX=1.0)
    edges = cv2.Canny(blur, 35, 90)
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
      ja: "エッジ検出 — 明るさの境目を比べる",
      en: "Edge detection — compare boundaries in brightness",
    },
    learn: {
      ja: "L15では、画像を明るさの値に変え、ざらつきを減らしました。次は、近くの画素どうしで明るさが大きく変わる場所（エッジ）を取り出します。物の外周に加えて、模様や影の境目も現れます。色そのものを見分ける処理ではありません。",
      en: "In L15, you converted images to brightness values and reduced speckles. Now extract edges: places where brightness changes sharply between nearby pixels. Patterns and shadows can appear as well as object outlines. This does not classify colours.",
    },
    goal: {
      ja: "5つすべてのターゲットの輪郭を捕捉し、GOALに到達しましょう。",
      en: "Capture the contours of all five targets and reach GOAL.",
    },
    first: {
      ja: "標準の設定で、そのまま走行できます。調整したいときは「画像を固定して比べる」で検出基準を切り替え、次になめらかさだけを変えましょう。「走行に戻る」で再開し、WASD / 矢印キー・画面の方向ボタンで移動します。ゲームパッドはAで設定、Bで走行操作に戻ります。",
      en: "You can drive with Standard settings immediately. To compare adjustments, choose Freeze image to compare, change the detection preset, then vary only smoothing. Choose Back to driving and use WASD/arrows or the on-screen directional controls. On a gamepad, A opens settings and B returns to driving controls.",
    },
    details: {
      ja: "Canny（キャニー法）は明るさの変化からエッジを検出する手法です。high以上の反応を強いエッジとし、low以上・high未満の候補は強いエッジにつながる部分を残します。閾値は画素の明るさ自体ではなく、Sobelフィルタで求めた明るさの勾配の大きさに対する基準です。この教材は対象位置を既知として輪郭付近の反応で捕捉を判定し、未知の物体を認識するものではありません。簡略版では、非最大値抑制（NMS：Non-Maximum Suppression）による細線化を省き、弱いエッジの連結も画像の2回の走査に限定しています。",
      en: "Canny detects edges from brightness changes. Responses at or above high are strong edges; candidates from low up to high are kept where they connect to strong edges. These thresholds apply to Sobel gradient magnitudes, not pixel brightness itself. Target positions are known, and capture checks nearby edge responses; this does not recognise unknown objects. The simplified implementation omits Non-Maximum Suppression (NMS) thinning and limits weak-edge linking to two image sweeps.",
    },
  },
  strings: {
    ja: {
      hint: "各ターゲットをカメラに収め、輪郭を捕捉 → すべて集めてGOALへ",
      remaining: "残り{n}個 — 各ターゲットの輪郭を捉えてください",
      run_msg: "遠隔操作中 — WASD / 矢印キー / ゲームパッドでGOALを目指してください",
      run_msg2: "遠隔操作中 — GOALを目指してください",
      stop: "停止",
      tip: "明るさの変化からエッジを取り出す。標準で走行・画像を固定して比較できます。",
    },
    en: {
      hint: "Frame each target and capture its boundary → collect all five → GOAL",
      remaining: "{n} target(s) left — bring their boundaries into view",
      run_msg: "Teleop active — drive with WASD/arrows/pad to GOAL",
      run_msg2: "Teleop active — head for GOAL",
      stop: "Stopped",
      tip: "Extract brightness edges. Drive with Standard settings, or freeze the image to compare.",
    },
  },
  build: makeCameraMission,
});
