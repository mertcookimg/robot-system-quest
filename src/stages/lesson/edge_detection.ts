// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { cameraStars } from "../../lib/lesson_stars";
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
import { lessonFlow } from "../../learning/lesson_flow";
import { drawHint, COLORS, clearBackground } from "../../lib/draw";
import { rosAngularFromCanvas } from "../../lib/control_math";
import { createEdgePipeline } from "../../lib/imgproc";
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
  let compared = false;
  let waitingForDriveRelease = false;
  let frameId = 0;
  let isRunning = false;
  let elapsed = 0;
  let driveTime = 0;
  let pubAcc = 0;
  let cleared = false;

  const pipeline = createEdgePipeline(IMG_W, IMG_H);
  const framePose = { ...robot };
  let camRgba: Uint8ClampedArray;
  let detected: Uint8Array;
  let imagePending = false;
  let scanPending = false;
  let maskImage: ImageData | undefined;
  let maskDirty = true;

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

  // A sensor sample uses the pose before physics. Materialize its pixels only
  // for a scorable target or the last sample that reaches the display.
  function queueFrame() {
    Object.assign(framePose, robot);
    imagePending = true;
    scanPending = true;
  }

  function ensureImage() {
    if (!imagePending) return;
    camRgba = mission.captureCamera(framePose);
    runImagePipeline();
    imagePending = false;
  }

  function previewFrame() {
    frameId++;
    queueFrame();
    ensureImage();
    updateTargetCapture(false);
  }

  function sampleFrame() {
    frameId++;
    if (framePose.x !== robot.x || framePose.y !== robot.y || framePose.theta !== robot.theta) {
      queueFrame();
    }
    if (scanPending) updateTargetCapture(true);
  }

  function reset() {
    mission.reset();
    elapsed = driveTime = pubAcc = 0;
    cleared = isRunning = frozen = compared = false;
    waitingForDriveRelease = false;
    lastV = lastW = 0;
    targetSeen.length = 0;
    if (canvasWrap) canvasWrap.style.display = canvasDisplay;
    g.ghost.startRecording();
    g.setStatus(t("edge_detection.tip"), "");
    previewFrame();
    controls?.refresh();
  }

  function toggleFreeze() {
    frozen = !frozen;
    waitingForDriveRelease = true;
    lastV = lastW = 0;
    // Capture at the current pose before pausing; projection and image stay aligned.
    if (canvasWrap) canvasWrap.style.display = frozen ? "none" : canvasDisplay;
    previewFrame();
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
      compared: () => compared,
      onFreeze: toggleFreeze,
      onChange: () => {
        const before = frozen && !compared ? detected.slice() : undefined;
        if (imagePending) ensureImage();
        else runImagePipeline();
        updateTargetCapture(false);
        if (before && detected.some((value, i) => value !== before[i])) {
          compared = true;
          g.setStatus(
            tx("固定画像での比較を確認しました", "Compared settings on the same frame"),
            "var(--ok)",
          );
        }
      },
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

  function runImagePipeline() {
    const t0 = performance.now();
    const result = pipeline.run(camRgba, settings.sigma, settings.low, settings.high);
    detected = result.detected;
    lastPipelineMs = performance.now() - t0;
    maskDirty = true;
    if (frozen) controls?.drawPreview(result.gray, detected);
  }

  // A circle painted on the floor is foreshortened in the image. Project the
  // actual contour and sample its interior with the same camera geometry.
  function captureScore(target: CameraTarget): number {
    let hits = 0;
    let noise = 0;
    let samples = 0;
    const count = 48;
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count;
      const dx = target.r * Math.cos(angle);
      const dy = target.r * Math.sin(angle);
      const rim = mission.projectToCamera(target.x + dx, target.y + dy);
      if (rim && hasEdge(rim.xi, rim.yi, 1)) hits++;
      for (const r of [0.25, 0.55]) {
        const inner = mission.projectToCamera(target.x + r * dx, target.y + r * dy);
        if (!inner) continue;
        samples++;
        if (hasEdge(inner.xi, inner.yi, 0)) noise++;
      }
    }
    const density = samples ? noise / samples : 1;
    return (hits / count) * Math.max(0, 1 - Math.max(0, density - 0.4) * 3);
  }

  function hasEdge(cx: number, cy: number, radius: number): boolean {
    const x = Math.round(cx);
    const y = Math.round(cy);
    for (let row = Math.max(0, y - radius); row <= Math.min(IMG_H - 1, y + radius); row++) {
      for (let col = Math.max(0, x - radius); col <= Math.min(IMG_W - 1, x + radius); col++) {
        if (detected[row * IMG_W + col]) return true;
      }
    }
    return false;
  }

  const CAPTURE_THRESHOLD = 0.4; // 40% ring match captures the target
  const MIN_PROJ_R = 5;

  function updateTargetCapture(allowCapture: boolean) {
    // A settings preview cannot score. Re-evaluate it on the next live tick,
    // even if the robot has not moved.
    scanPending = !allowCapture;
    targetSeen.length = 0;
    for (let i = 0; i < TARGETS.length; i++) {
      if (captured[i]) continue;
      const t = TARGETS[i];
      const proj = mission.projectToCamera(t.x, t.y);
      if (!proj) continue;
      const projR = (t.r * FOCAL_LEN) / proj.depth;
      // Skip targets too far away (projection too small).
      if (projR < MIN_PROJ_R) continue;
      ensureImage();
      const score = captureScore(t);
      targetSeen.push({ idx: i, xi: proj.xi, yi: proj.yi, r: projR, score });
      if (allowCapture && score >= CAPTURE_THRESHOLD) {
        captured[i] = true;
        scanPending = true; // Remove this reticle on the following tick.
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

    if (!isRunning && (v !== 0 || w !== 0)) {
      isRunning = true;
      g.setStatus(t("edge_detection.run_msg2"), "var(--accent)");
    }
    if (isRunning && !frozen && !isOverlayPadActive()) elapsed += dt;
    if (v !== 0 || w !== 0) driveTime += dt;
    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    if (!frozen) sampleFrame();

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
        const stars = cameraStars("edge_detection", driveTime, compared);
        const stats =
          `Time   <b>${elapsed.toFixed(2)} s</b><br>` +
          `Drive <b>${driveTime.toFixed(2)} s</b><br>` +
          `Comparison <b>${compared ? "OK" : "—"}</b><br>` +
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
      `drive:    ${driveTime.toFixed(2)} s  compare: ${compared ? "OK" : "—"}`,
      `pose:     ${formatPose(robot, { pxPerM: PX_PER_M })}`,
      `targets:  ${mission.capturedCount()} / ${TARGETS.length} captured`,
      `cmd_vel:  v=${v.toFixed(2)} m/s  w=${rosAngularFromCanvas(w).toFixed(2)} rad/s`,
      `pipeline: ${lastPipelineMs.toFixed(1)} ms / frame   image: ${IMG_W}×${IMG_H}`,
    ]);
  }

  // ====================================================================
  // Draw
  // ====================================================================
  function draw() {
    if (frozen && canvasWrap) return;
    ensureImage();
    const c = g.ctx;
    clearBackground(c);

    // Left: top-down map (world, targets, goal, trail, ghost, robot, …).
    mission.drawTopDown(c, elapsed, driveTime);

    // ------ Right pane: camera + canny ------
    drawRightPanel(c);

    drawHint(c, drivingHint());
  }

  function drivingHint(): string {
    if (mission.tuneMode)
      return tx(
        "🎮 Aで設定を選択。Bで設定を閉じて走行へ。",
        "🎮 A selects a setting. B exits settings to drive.",
      );
    if (document.activeElement?.matches("#edge-controls input[type=range]"))
      return tx("← →で調整。Escで走行に戻ります。", "Adjust with ← →. Press Esc to drive again.");
    if (waitingForDriveRelease)
      return tx(
        "移動キーやスティックをいったん離してから再開しよう。",
        "Release the drive controls once to resume.",
      );
    if (mission.allCaptured())
      return compared
        ? tx("全対象を捕捉。GOALに進もう。", "All targets captured. Drive to GOAL.")
        : tx(
            "全対象を捕捉。固定画像で比較するならGOALに進む前に。",
            "All targets captured. Compare a frozen frame before GOAL if you wish.",
          );
    const remaining = TARGETS.filter((_, i) => !captured[i]).map((target) => target.label);
    return (
      tx(
        `捕捉 ${mission.capturedCount()}/${TARGETS.length} · 残り ${remaining.join(" ")}`,
        `Captured ${mission.capturedCount()}/${TARGETS.length} · Left ${remaining.join(" ")}`,
      ) +
      " · " +
      t("edge_detection.hint")
    );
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
    drawEdgeMask(c, x0, 32 + IMG_H + 36);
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
    c.fillText(`w=${rosAngularFromCanvas(lastW).toFixed(2)}`, x0 + 130, yCmd);
    c.fillStyle = stageColor("#586a82");
    c.font = "10px ui-monospace, monospace";
    c.fillText(`pipeline ${lastPipelineMs.toFixed(1)} ms`, x0, yCmd + 18);
    c.restore();
  }

  function drawEdgeMask(c: CanvasRenderingContext2D, dx: number, dy: number) {
    maskImage ??= c.createImageData(IMG_W, IMG_H);
    if (maskDirty) {
      const { data } = maskImage;
      for (let i = 0; i < detected.length; i++) {
        const j = i * 4;
        data[j] = detected[i] ? 125 : 8;
        data[j + 1] = detected[i] ? 211 : 10;
        data[j + 2] = detected[i] ? 252 : 18;
        data[j + 3] = 255;
      }
      maskDirty = false;
    }
    c.putImageData(maskImage, dx, dy);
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
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "同じ画像で条件を変えると、取り出す明るさの境目を比べられます。",
        en: "Compare settings on the same image to see which brightness edges remain.",
      },
      steps: [
        {
          icon: "image",
          title: {
            ja: "明るさの画像にする",
            en: "Prepare brightness values",
          },
          text: {
            ja: "模擬カメラ画像を白黒にし、なめらかにします。",
            en: "Convert the simulated camera image to grayscale and smooth it.",
          },
        },
        {
          icon: "sense",
          title: {
            ja: "明るさの変化を調べる",
            en: "Find brightness changes",
          },
          text: {
            ja: "近くの画素で明るさが大きく変わる場所を探します。",
            en: "Find sharp brightness changes between nearby pixels.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "固定画像で比べる",
            en: "Compare a frozen frame",
          },
          text: {
            ja: "検出基準やなめらかさを1つずつ変えます。",
            en: "Change one detection or smoothing setting at a time.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "明るさの境目を取り出し、設定で比べる",
      en: "Extract edges and compare settings",
    },
    learn: {
      ja: "模擬カメラ画像の明るさが急に変わる場所を、エッジとして取り出します。画像を固定して設定を変え、物の輪郭だけでなく模様や影にも線が現れることを見ましょう。",
      en: "Extract sharp brightness changes from a simulated camera image. Freeze a frame and compare settings: edges can appear in patterns and shadows as well as object outlines.",
    },
    goal: {
      ja: "5つのターゲットすべての輪郭をカメラで捕捉し、GOALへ到達しましょう。固定画像の比較中は捕捉されません。",
      en: "Capture all five target contours while driving, then reach GOAL. Frozen-frame comparisons do not capture targets.",
    },
    first: {
      ja: "標準設定のまま、画面の移動パッドやWASD／矢印キーで対象へ近づきます。「画像を固定して比べる」で止め、まず検出基準だけを変えてみましょう。",
      en: "Drive toward a target with the on-screen pad or WASD/arrows using Standard settings. Select Freeze image to compare and change only the detection preset first.",
    },
    details: {
      ja: "Canny（キャニー法）は明るさの変化からエッジを検出する手法です。high以上の反応を強いエッジとし、low以上・high未満の候補は強いエッジにつながる部分を残します。閾値は画素の明るさ自体ではなく、Sobelフィルタで求めた明るさの勾配の大きさに対する基準です。この教材は対象位置を既知として輪郭付近の反応で捕捉を判定し、未知の物体を認識するものではありません。簡略版では、非最大値抑制（NMS：Non-Maximum Suppression）による細線化を省き、弱いエッジの連結も画像の2回の走査に限定しています。",
      en: "Canny detects edges from brightness changes. Responses at or above high are strong edges; candidates from low up to high are kept where they connect to strong edges. These thresholds apply to Sobel gradient magnitudes, not pixel brightness itself. Target positions are known, and capture checks nearby edge responses; this does not recognise unknown objects. The simplified implementation omits Non-Maximum Suppression (NMS) thinning and limits weak-edge linking to two image sweeps.",
    },
  },
  strings: {
    ja: {
      hint: "← → / A Dで対象を正面に。↑ / Wで接近。",
      remaining: "残り{n}個 — 各ターゲットの輪郭を捉えてください",
      run_msg: "遠隔操作中 — WASD / 矢印キー / ゲームパッドでGOALを目指してください",
      run_msg2: "すべての対象の輪郭を捉えてからGOALへ。",
      stop: "停止",
      tip: "明るさの変化からエッジを取り出す。標準で走行・画像を固定して比較できます。",
    },
    en: {
      hint: "Turn with ← → / A D. Approach with ↑ / W.",
      remaining: "{n} target(s) left — bring their boundaries into view",
      run_msg: "Teleop active — drive with WASD/arrows/pad to GOAL",
      run_msg2: "Capture each target’s outline, then drive to GOAL.",
      stop: "Stopped",
      tip: "Extract brightness edges. Drive with Standard settings, or freeze the image to compare.",
    },
  },
  build: makeCameraMission,
});
