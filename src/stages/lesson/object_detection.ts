// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { cameraStars } from "../../lib/lesson_stars";
import { updateText } from "../../lib/update_text";
import { stageColor } from "../../lib/stage_colors";
import { theme } from "../../core/theme";

import { type Stage, type GameContext } from "../../types";

import { defineStage } from "../../core/stage_def";
import { lessonFlow } from "../../learning/lesson_flow";
import { drawHint, COLORS, clearBackground } from "../../lib/draw";
import { rosAngularFromCanvas } from "../../lib/control_math";
import {
  setupBlockProgram,
  stepBlockParameter,
  type BlockProgramHandle,
} from "../../lib/block_program";
import {
  createCameraMission,
  type CameraTarget,
  PX_PER_M,
  MAP_W,
  IMG_W,
  IMG_H,
  HORIZON_Y,
  FOCAL_LEN,
} from "../../lib/camera_mission";
import { formatPose } from "../../lib/hud";
import { t, tx, onLangChange } from "../../i18n";

const TOPIC_CMD = "/cmd_vel";
const TOPIC_DETECTION_IMG = "/obj_detection/image";
const TOPIC_DETECTION_OBJ = "/obj_detection/objects";

const OBJECTS: CameraTarget[] = [
  { x: 200, y: 230, r: 14, color: "#fb7185", label: "ball" },
  { x: 320, y: 240, r: 14, color: "#5eead4", label: "bottle" },
  { x: 410, y: 180, r: 16, color: "#c4b5fd", label: "person" },
  { x: 130, y: 410, r: 14, color: "#fbbf24", label: "cone" },
  { x: 280, y: 100, r: 12, color: "#86efac", label: "box" },
];

const MODELS = ["det_n", "det_s", "det_m", "det_l", "det_x"];
const MODEL_CONF_MUL = [0.55, 0.7, 0.82, 0.92, 1.0]; // larger model → higher base confidence
const MODEL_MS_BASE = [3, 8, 22, 48, 85]; // ms / frame (pseudo)
// A reproducible distractor lets a learner compare the filter on one frame.
const FALSE_BOX: Detection = {
  cls: "chair",
  conf: 0.48,
  bbox: { x: 42, y: HORIZON_Y + 15, w: 34, h: 28 },
  isReal: false,
  color: "#94a3b8",
};

type Block =
  | { kind: "obj"; model: number } // 0..4
  | { kind: "confidence_filter"; threshold: number };

function defaultBlock(kind: Block["kind"]): Block {
  if (kind === "obj") return { kind, model: 0 };
  return { kind: "confidence_filter", threshold: 0.5 };
}

interface Detection {
  cls: string;
  conf: number;
  bbox: { x: number; y: number; w: number; h: number };
  isReal: boolean;
  objIdx?: number;
  color?: string;
}

export function makeObjectDetection(): Stage {
  let g!: GameContext;
  const mission = createCameraMission({ targets: OBJECTS });
  const { robot, particles, captured } = mission;
  let program: Block[] = [];
  let isRunning = false;
  let elapsed = 0;
  let driveTime = 0;
  let pubAcc = 0;
  let runCount = 0;
  let cleared = false;

  let detections: Detection[] = [];
  const cleanTargets = new Set<number>();
  let compared = false;
  let stationaryFalse = false;
  // Inference uses the pose before the physics step. Only the last of several
  // steps in a display frame needs a raster image behind its detections.
  const framePose = { ...robot };
  let cameraDirty = true;

  function queueCameraFrame() {
    Object.assign(framePose, robot);
    cameraDirty = true;
  }

  function resetEvidence() {
    cleanTargets.clear();
    compared = stationaryFalse = false;
    queueCameraFrame();
  }
  let lastV = 0,
    lastW = 0;
  let lastModel = 0;
  let lastThreshold = 0.5;
  let lastSimMs = 0;

  let editorEl: HTMLElement | null = null;
  let statusBadgeEl: HTMLElement | null = null;
  let bp: BlockProgramHandle | null = null;
  let readoutEl: HTMLElement | null = null;
  let displayedRows: Detection[] | null = null;
  let viewEl: HTMLElement | null = null;
  let offReadoutLanguage = () => {};

  function setStatusBadge(text: string, kind: "" | "running" | "success" | "error") {
    if (!statusBadgeEl) return;
    statusBadgeEl.textContent = text;
    statusBadgeEl.classList.remove("running", "success", "error");
    if (kind) statusBadgeEl.classList.add(kind);
  }

  function reset() {
    mission.reset();
    elapsed = driveTime = 0;
    resetEvidence();
    pubAcc = 0;
    cleared = false;
    isRunning = false;
    lastV = lastW = 0;
    const modelBlock = [...program].reverse().find((block) => block.kind === "obj");
    const filterBlock = [...program].reverse().find((block) => block.kind === "confidence_filter");
    lastModel =
      modelBlock?.kind === "obj" ? Math.max(0, Math.min(4, Math.round(modelBlock.model))) : 0;
    lastThreshold =
      filterBlock?.kind === "confidence_filter"
        ? Math.max(0, Math.min(1, filterBlock.threshold))
        : 0;
    lastSimMs = 0;
    detections = [];
    g.ghost.startRecording();
    setStatusBadge("idle", "");
    g.setStatus(t("object_detection.tip"), "");
    refreshProgramUI();
    refreshReadout();
  }

  function detectionMessage() {
    return {
      objects: detections.map((d) => ({
        class: d.cls,
        conf: Number(d.conf.toFixed(2)),
        bbox: [d.bbox.x, d.bbox.y, d.bbox.w, d.bbox.h].map(Math.round),
      })),
    };
  }

  function setupReadout() {
    const canvasWrap = g.canvas.closest<HTMLElement>(".canvas-wrap");
    if (!canvasWrap?.parentNode) return;
    const view = document.createElement("div");
    view.className = "object-detection-view";
    canvasWrap.before(view);
    view.appendChild(canvasWrap);
    viewEl = view;
    const panel = document.createElement("section");
    panel.className = "object-detection-readout";
    panel.setAttribute("aria-labelledby", "object-detection-readout-title");
    panel.innerHTML = `
      <h3 id="object-detection-readout-title"></h3>
      <dl class="object-detection-metrics">
        <div class="object-detection-filter">
          <dt data-label="threshold"></dt>
          <dd>
            <button type="button" data-step="-1">−</button>
            <span data-value="threshold"></span>
            <button type="button" data-step="1">＋</button>
          </dd>
        </div>
        ${["model", "captured", "latency", "linear", "angular", "clean", "comparison"]
          .map((key) => `<div><dt data-label="${key}"></dt><dd data-value="${key}"></dd></div>`)
          .join("")}
      </dl>
      <p class="object-detection-list-label"></p>
      <ul class="object-detection-list"></ul>
      <details class="object-detection-json">
        <summary></summary>
        <pre></pre>
      </details>
    `;
    view.appendChild(panel);
    readoutEl = panel;
    const decrease = panel.querySelector<HTMLButtonElement>('[data-step="-1"]')!;
    const increase = panel.querySelector<HTMLButtonElement>('[data-step="1"]')!;
    function adjustThreshold(direction: -1 | 1) {
      // As in runPipeline, the last filter supplies the effective threshold.
      const filters = document.querySelectorAll<HTMLInputElement>(
        '#be-program input[id$="-threshold"]',
      );
      const input = filters[filters.length - 1];
      if (input) stepBlockParameter(input, direction);
    }
    decrease.onclick = () => adjustThreshold(-1);
    increase.onclick = () => adjustThreshold(1);
    const localize = () => {
      panel.querySelector("h3")!.textContent = tx("検出結果", "Detection results");
      decrease.setAttribute("aria-label", tx("thresholdを下げる", "Lower threshold"));
      increase.setAttribute("aria-label", tx("thresholdを上げる", "Raise threshold"));
      const labels: Record<string, string> = {
        model: tx("モデル", "Model"),
        threshold: tx("threshold（閾値）", "Confidence threshold"),
        captured: tx("見つけた物体", "Objects found"),
        latency: tx("処理時間（疑似）", "Latency (simulated)"),
        linear: tx("前進速度", "Linear speed"),
        angular: tx("回転速度", "Angular speed"),
        clean: tx("誤検出なしで捕捉", "Clean captures"),
        comparison: tx("停止中の比較", "Filter comparison"),
      };
      panel.querySelectorAll<HTMLElement>("[data-label]").forEach((label) => {
        label.textContent = labels[label.dataset.label!];
      });
      panel.querySelector(".object-detection-list-label")!.textContent = tx(
        "画像の番号 / クラス / 信頼度",
        "Image number / class / confidence",
      );
      panel.querySelector("summary")!.textContent = tx("検出JSONを見る", "View detection JSON");
      displayedRows = null;
      refreshReadout();
    };
    localize();
    offReadoutLanguage = onLangChange(localize);
  }

  function refreshReadout(message?: ReturnType<typeof detectionMessage>) {
    if (!readoutEl) return;
    const filter = readoutEl.querySelector<HTMLElement>(".object-detection-filter")!;
    const hasFilter = program.some((block) => block.kind === "confidence_filter");
    if (filter.hidden === hasFilter) filter.hidden = !hasFilter;
    const values: Record<string, string> = {
      model: MODELS[lastModel],
      threshold: lastThreshold.toFixed(2),
      clean: `${cleanTargets.size} / ${OBJECTS.length}`,
      comparison: compared ? "OK" : tx("未完了", "Pending"),
      captured: `${mission.capturedCount()} / ${OBJECTS.length}`,
      latency: `${lastSimMs.toFixed(1)} ms`,
      linear: `${lastV.toFixed(2)} m/s`,
      angular: `${rosAngularFromCanvas(lastW).toFixed(2)} rad/s`,
    };
    readoutEl.querySelectorAll<HTMLElement>("[data-value]").forEach((element) => {
      updateText(element, values[element.dataset.value!]);
    });
    const pre = readoutEl.querySelector("pre")!;
    updateText(pre, JSON.stringify(message ?? detectionMessage(), null, 2));

    // Bounding-box motion changes the JSON but not necessarily the visible list.
    const previous = displayedRows;
    if (
      previous &&
      previous.length === detections.length &&
      detections.every(
        (d, i) =>
          d.cls === previous[i].cls &&
          d.conf === previous[i].conf &&
          d.isReal === previous[i].isReal,
      )
    )
      return;
    displayedRows = detections;
    const list = readoutEl.querySelector("ul")!;
    list.replaceChildren();
    if (!detections.length) {
      const empty = document.createElement("li");
      empty.className = "object-detection-empty";
      empty.textContent = tx("検出なし", "No detections");
      list.appendChild(empty);
    }
    detections.forEach((d, index) => {
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = `${index + 1} ${d.cls}`;
      const confidence = document.createElement("strong");
      confidence.textContent = d.conf.toFixed(2);
      if (!d.isReal) name.append(tx("（誤検出）", " (false)"));
      row.append(name, confidence);
      list.appendChild(row);
    });
  }

  // -- Pseudo object inference.
  // Build bbox from ground-truth pose, derive confidence from distance,
  // angle, and model size. Only the filter changes at a fixed pose and model.
  function runYLInference(model: number): { dets: Detection[]; ms: number } {
    const dets: Detection[] = [];
    const modelMul = MODEL_CONF_MUL[model];

    // real detections
    for (let i = 0; i < OBJECTS.length; i++) {
      const obj = OBJECTS[i];
      const proj = mission.projectToCamera(obj.x, obj.y);
      if (!proj) continue;
      const projR = (obj.r * FOCAL_LEN) / proj.depth;
      if (projR < 4) continue;
      // bbox: tight rectangle around the circle plus a small margin.
      const bw = projR * 2.2;
      const bh = projR * 2.2;
      // confidence: distance (closer = higher) × centerness × model bonus.
      const distFactor = Math.min(1, 220 / proj.depth);
      const angFactor = Math.max(0, 1 - Math.abs(proj.lateral / Math.max(40, proj.depth)) * 0.8);
      const baseConf = 0.55 + 0.3 * distFactor + 0.15 * angFactor;
      const conf = Number(Math.max(0.05, Math.min(0.99, baseConf * modelMul)).toFixed(2));
      dets.push({
        cls: obj.label,
        conf,
        bbox: { x: proj.xi - bw / 2, y: proj.yi - bh / 2, w: bw, h: bh },
        isReal: true,
        objIdx: i,
        color: obj.color,
      });
    }

    dets.push(FALSE_BOX);
    return { dets, ms: MODEL_MS_BASE[model] };
  }

  function runPipeline(stopped: boolean) {
    let model = 0;
    let threshold = 1.0;
    let hasYL = false;
    let hasFilter = false;
    for (const b of program) {
      if (b.kind === "obj") {
        model = Math.max(0, Math.min(4, Math.round(b.model)));
        hasYL = true;
      } else if (b.kind === "confidence_filter") {
        threshold = Math.max(0, Math.min(1, b.threshold));
        hasFilter = true;
      }
    }
    const moved =
      robot.x !== framePose.x || robot.y !== framePose.y || robot.theta !== framePose.theta;
    if (!stopped || !hasYL || moved || model !== lastModel) stationaryFalse = false;
    if (moved) queueCameraFrame();
    lastModel = model;
    lastThreshold = hasFilter ? threshold : 0;

    if (!hasYL) {
      detections = [];
      lastSimMs = 0;
      return;
    }

    const { dets, ms } = runYLInference(model);
    lastSimMs = ms;
    detections = hasFilter ? dets.filter((d) => d.conf >= threshold) : dets;

    // A clean frame may upgrade previously captured objects. The comparison
    // only counts if a real target remains after raising the threshold.
    const clean = !detections.some((d) => !d.isReal);
    if (stopped && hasFilter && detections.some((d) => d.isReal)) {
      if (!clean) stationaryFalse = true;
      else if (stationaryFalse) compared = true;
    }
    for (const d of detections) {
      if (clean && d.objIdx !== undefined) cleanTargets.add(d.objIdx);
      if (d.isReal && d.objIdx !== undefined && !captured[d.objIdx]) {
        captured[d.objIdx] = true;
        const obj = OBJECTS[d.objIdx];
        particles.burst(obj.x, obj.y, obj.color, 18, 180);
        g.sfx.pickup();
        g.shake(0.15);
      }
    }
  }

  // ── Init / Dispose / Program UI
  function init(ctx: GameContext) {
    g = ctx;
    editorEl = document.getElementById("block-editor");
    statusBadgeEl = document.getElementById("be-status");
    if (editorEl) editorEl.style.display = "";
    mission.enter(ctx);
    setupReadout();

    if (program.length === 0 && runCount === 0) {
      // Default: small model + slightly low threshold → FPs slip through
      // and some reals fall under threshold → tuning is required.
      program = [
        { kind: "obj", model: 0 },
        { kind: "confidence_filter", threshold: 0.45 },
      ];
    }

    bp = setupBlockProgram<Block>({
      program,
      paletteHint: t("object_detection.palette_hint"),
      operationHint: () => {
        if (!program.some((b) => b.kind === "obj"))
          return tx(
            "detectを追加すると検出が始まります。",
            "Add detect to start detecting objects.",
          );
        if (!program.some((b) => b.kind === "confidence_filter"))
          return tx(
            "confidence_filterを追加すると、残す枠を絞れます。",
            "Add confidence_filter to choose which boxes to keep.",
          );
        return tx(
          "modelで検出器を選択。thresholdの＋ / −で残す枠を調整。変更はすぐ反映され、RUNで最初からやり直せます。",
          "Choose a detector with model. Use threshold + / − to filter boxes. Changes apply immediately. RUN restarts.",
        );
      },
      blockKinds: [
        {
          kind: "obj",
          label: "detect",
          args: "model 0=n..4=x",
          defaults: () => defaultBlock("obj"),
          params: (b) =>
            b.kind === "obj"
              ? [{ key: "model", value: b.model, step: 1, min: 0, max: 4, unit: "0..4" }]
              : [],
        },
        {
          kind: "confidence_filter",
          label: "confidence_filter",
          args: "threshold 0..1",
          defaults: () => defaultBlock("confidence_filter"),
          params: (b) =>
            b.kind === "confidence_filter"
              ? [{ key: "threshold", value: b.threshold, step: 0.05, min: 0, max: 1, unit: "0..1" }]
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
  }

  function dispose() {
    if (editorEl) editorEl.style.display = "none";
    bp?.dispose();
    bp = null;
    mission.leave();
    offReadoutLanguage();
    if (viewEl) {
      const canvasWrap = viewEl.querySelector(".canvas-wrap");
      if (canvasWrap) viewEl.before(canvasWrap);
      viewEl.remove();
    }
    viewEl = null;
    readoutEl = null;
  }

  function refreshProgramUI() {
    bp?.refresh();
  }

  function onRun() {
    runCount++;
    mission.resetRun();
    elapsed = driveTime = 0;
    resetEvidence();
    pubAcc = 0;
    cleared = false;
    isRunning = true;
    captured.fill(false);
    detections = [];
    lastSimMs = 0;
    lastV = lastW = 0;
    g.ghost.startRecording();
    setStatusBadge("running", "running");
    g.setStatus(t("object_detection.run_msg"), "var(--accent)");
    refreshProgramUI();
    refreshReadout();
  }

  function onStop() {
    if (!isRunning) return;
    isRunning = false;
    lastV = 0;
    lastW = 0;
    setStatusBadge("stopped", "");
    g.setStatus(t("object_detection.stop"), "var(--warn)");
    refreshProgramUI();
    refreshReadout();
  }

  // ── Update
  function update(dt: number) {
    particles.update(dt);
    if (cleared) return;
    mission.decayBump(dt);
    mission.pollTuneToggle();

    const { v, w } = mission.readDrive();
    lastV = v;
    lastW = w;

    if (!isRunning && (v !== 0 || w !== 0)) {
      isRunning = true;
      setStatusBadge("running", "running");
      g.setStatus(t("object_detection.run_msg2"), "var(--accent)");
    }
    if (isRunning) elapsed += dt;
    if (v !== 0 || w !== 0) driveTime += dt;
    g.ghost.recordPose(elapsed, robot.x, robot.y, robot.theta);

    runPipeline(v === 0 && w === 0);

    pubAcc += dt;
    if (pubAcc > 0.1) {
      pubAcc = 0;
      g.publish(
        TOPIC_CMD,
        `geometry_msgs/msg/Twist linear.x:${v.toFixed(2)} angular.z:${rosAngularFromCanvas(w).toFixed(2)}`,
      );
      g.publish(
        TOPIC_DETECTION_IMG,
        `sensor_msgs/msg/Image ${IMG_W}x${IMG_H} bgr8 + N=${detections.length} bboxes`,
      );
      // The readable result panel and pseudo ROS message share the same values.
      const message = detectionMessage();
      g.publish(TOPIC_DETECTION_OBJ, `std_msgs/msg/String  ${JSON.stringify(message)}`);
      refreshReadout(message);
    }

    // Physics + collision.
    if (mission.stepPhysics(v, w, dt)) {
      lastV = 0;
      lastW = 0;
    }

    // Goal check.
    if (mission.goalReached()) {
      if (mission.allCaptured()) {
        isRunning = false;
        cleared = true;
        setStatusBadge("success", "success");
        g.shake(0.4);
        particles.burst(robot.x, robot.y, COLORS.OK, 36);
        const stars = cameraStars(
          "object_detection",
          driveTime,
          compared,
          cleanTargets.size === OBJECTS.length,
        );
        refreshReadout();
        const stats =
          `Time   <b>${elapsed.toFixed(2)} s</b><br>` +
          `Drive <b>${driveTime.toFixed(2)} s</b><br>` +
          `objects <b>${mission.capturedCount()} / ${OBJECTS.length}</b><br>` +
          `Clean <b>${cleanTargets.size} / ${OBJECTS.length}</b> · Comparison <b>${compared ? "OK" : "—"}</b><br>` +
          `model  <b>${MODELS[lastModel]}</b><br>` +
          `threshold <b>${lastThreshold.toFixed(2)}</b>`;
        const timeSeconds = elapsed;
        g.setTimeout(() => {
          g.sfx.clear();
          g.showClear(stars, stats, { timeSeconds });
        }, 350);
      } else {
        const remaining = OBJECTS.length - mission.capturedCount();
        g.setStatus(t("object_detection.remaining", { n: remaining }), "var(--warn)");
      }
    }

    g.setHud([
      `mode:    teleop + simulated detector`,
      `pose:    ${formatPose(robot, { pxPerM: PX_PER_M })}`,
      `model:   ${MODELS[lastModel]}  threshold:${lastThreshold.toFixed(2)}`,
      `objects: ${mission.capturedCount()} / ${OBJECTS.length} captured  (det:${detections.length})`,
      `drive: ${driveTime.toFixed(2)} s  clean: ${cleanTargets.size}/${OBJECTS.length}  compare: ${compared ? "OK" : "—"}`,
    ]);
  }

  // ── Draw
  function draw() {
    if (cameraDirty) {
      mission.captureCamera(framePose);
      cameraDirty = false;
    }
    const c = g.ctx;
    clearBackground(c);

    // Left: top-down map (world, objects, goal, trail, ghost, robot, …).
    mission.drawTopDown(c, elapsed, driveTime);

    // ------ Right pane: camera + detections ------
    drawRightPanel(c);

    drawHint(c, detectionHint());
  }

  function detectionHint(): string {
    if (!program.some((block) => block.kind === "obj"))
      return tx(
        "detectを追加してカメラの映像から対象を探そう。",
        "Add detect to find targets in the camera image.",
      );
    const hasFilter = program.some((block) => block.kind === "confidence_filter");
    const falseBox = detections.some((d) => !d.isReal);
    const target =
      detections.find((d) => d.isReal && d.conf > FALSE_BOX.conf) ??
      detections.find((d) => d.isReal);
    if (mission.allCaptured() && cleanTargets.size === OBJECTS.length && (compared || !falseBox))
      return compared
        ? tx(
            "全対象を誤検出なしで捕捉。GOALに進もう。",
            "All targets captured without false boxes. Drive to GOAL.",
          )
        : tx(
            "全対象を捕捉。比較するならGOALの前に停止し、thresholdを下げて誤検出 chair も映そう。",
            "All captured. To compare before GOAL, stop and lower threshold to include the false chair.",
          );
    if (!compared && hasFilter && stationaryFalse) {
      if (!target)
        return tx(
          "対象の枠も消えました。停止したままthresholdを少し下げよう。",
          "The target disappeared too. Stay still and lower threshold slightly.",
        );
      if (falseBox && target.conf <= FALSE_BOX.conf)
        return tx(
          "対象のスコアが誤検出以下です。近づくかmodelを上げてから再び停止しよう。",
          "The target scores no higher than the false chair. Move closer or increase model, then stop.",
        );
      if (falseBox)
        return tx(
          `停止中 · ${target.cls} ${target.conf.toFixed(2)} と誤検出 chair。thresholdだけを上げ、対象を残そう。`,
          `Stopped · ${target.cls} ${target.conf.toFixed(2)} and false chair. Raise only threshold and keep the target.`,
        );
    }
    if (mission.tuneMode)
      return tx(
        "🎮 設定を調整中。Yで走行に戻ります。",
        "🎮 Tuning settings. Press Y to drive again.",
      );
    if (!compared && hasFilter && target && falseBox)
      return tx(
        "対象と誤検出 chair が映っています。キーやスティックを離して停止しよう。",
        "Target and false chair in view. Release the controls to stop.",
      );
    if (!compared && hasFilter && target && !falseBox)
      return tx(
        "比較するには、停止してthresholdを下げ、誤検出 chair も映そう。",
        "To compare, stop and lower threshold until the false chair appears too.",
      );
    if (mission.allCaptured() && !compared)
      return tx("全対象を捕捉。GOALに進もう。", "All targets captured. Drive to GOAL.");
    if (!target && lastThreshold > Math.min(0.99, MODEL_CONF_MUL[lastModel]))
      return tx(
        "枠がありません。thresholdを下げるか、modelを変えてみよう。",
        "No boxes. Lower threshold or try a different model.",
      );
    if (compared) {
      const missing = OBJECTS.filter((_, i) => !cleanTargets.has(i)).map((obj) => obj.label);
      return tx(
        `比較完了 · 誤検出なしで捉えよう · 残り ${missing.join(" ")}`,
        `Compared · Capture without false boxes · Left ${missing.join(" ")}`,
      );
    }
    return t("object_detection.hint");
  }

  function drawRightPanel(c: CanvasRenderingContext2D) {
    const x0 = MAP_W + 20;
    c.save();
    mission.drawRightPanelFrame(c);

    c.fillStyle = stageColor("#075f93");
    c.font = "700 16px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText("CAMERA + DETECTOR", x0, 22);

    // INPUT camera image.
    c.drawImage(mission.camCanvas, x0, 32);
    c.strokeStyle = theme.fgDim;
    c.strokeRect(x0 - 1, 31, IMG_W + 2, IMG_H + 2);

    // Keep partially visible detections inside the image, away from the title.
    c.save();
    c.beginPath();
    c.rect(x0, 32, IMG_W, IMG_H);
    c.clip();
    // Draw bboxes on the camera image.
    for (const [index, d] of detections.entries()) {
      const col = d.color || "#075f93";
      c.save();
      c.strokeStyle = col;
      c.lineWidth = d.isReal ? 1.6 : 1;
      c.globalAlpha = d.isReal ? 0.95 : 0.7;
      c.setLineDash(d.isReal ? [] : [3, 2]);
      c.strokeRect(x0 + d.bbox.x, 32 + d.bbox.y, d.bbox.w, d.bbox.h);
      c.setLineDash([]);
      // Match each box to the unscaled HTML result, without tiny repeated text.
      const label = String(index + 1);
      c.font = "700 16px ui-monospace, monospace";
      const tw = c.measureText(label).width;
      const labelX = Math.max(x0, Math.min(x0 + IMG_W - tw - 8, x0 + d.bbox.x));
      const labelY = Math.max(32, Math.min(32 + IMG_H - 19, 32 + d.bbox.y - 19));
      c.globalAlpha = 1;
      c.fillStyle = col;
      c.fillRect(labelX, labelY, tw + 8, 19);
      c.fillStyle = COLORS.BG_DARK;
      c.globalAlpha = 1;
      c.textAlign = "left";
      c.fillText(label, labelX + 4, labelY + 16);
      c.restore();
    }

    c.restore();
    c.restore();
  }

  return {
    id: "object_detection",
    name: "Object Detection",
    lesson: "Object Detection",
    lessonCmd: "ros2 topic echo /obj_detection/objects",
    ros2: {
      title: tx("物体検出シミュレーション", "Simulated Object Detection"),
      summary:
        "L16のエッジ画像に続き、物体検出器が出力する種類・位置・信頼度スコアを読み取ります。実際のニューラルネットワークは実行せず、" +
        "既知の対象位置から囲み枠（Bounding Box）・種類（Class）・信頼度（Confidence）を生成します。" +
        "この模擬検出器では、modelを0から4へ上げるほど基準スコアと模擬処理時間が増える設定です。" +
        "実機での精度・信頼度・処理速度は、モデル、学習データ、入力画像、計算機によって変わります。" +
        "confidence_filterのthresholdを調整して全ターゲットを検出・捕捉し、GOALへ到達するとクリアです。誤検出の除去自体はクリア条件ではありません。" +
        "検出結果は/obj_detection/objectsへJSON（JavaScript Object Notation）形式で擬似的にpublishします。",
      msgTypes: ["sensor_msgs/msg/Image", "std_msgs/msg/String", "geometry_msgs/msg/Twist"],
      state: {
        nodes: ["/teleop", "/robot_node", "/object_detector"],
        topics: [
          {
            name: TOPIC_CMD,
            type: "geometry_msgs/msg/Twist",
            pub: ["/teleop"],
            sub: ["/robot_node"],
          },
          { name: TOPIC_DETECTION_IMG, type: "sensor_msgs/msg/Image", pub: ["/object_detector"] },
          { name: TOPIC_DETECTION_OBJ, type: "std_msgs/msg/String", pub: ["/object_detector"] },
        ],
      },
      cli: [
        "ros2 topic echo /obj_detection/objects",
        "ros2 topic hz /obj_detection/image",
        "ros2 topic info /obj_detection/objects",
      ],
      python: `# Real-robot integration sketch; this lesson simulates detector outputs without running this model.
from cv_bridge import CvBridge
import json
bridge = CvBridge()

class ObjectDetectorNode(Node):
    def __init__(self):
        super().__init__("object_detector")
        # 任意の物体検出モデルをロード (例)
        self.model = load_detector("det_n")
        self.conf = 0.5
        self.sub = self.create_subscription(Image, "/image_raw", self.cb, 10)
        self.pub_img = self.create_publisher(Image, "/obj_detection/image", 10)
        self.pub_obj = self.create_publisher(String, "/obj_detection/objects", 10)
    def cb(self, msg):
        img = bridge.imgmsg_to_cv2(msg, "bgr8")
        results = self.model(img, conf=self.conf)
        # bbox + class を JSON で publish
        objs = [{"class": cls, "conf": float(p)} for (cls, p, _bbox) in results]
        self.pub_obj.publish(String(data=json.dumps({"objects": objs})))`,
      realWorld: tx(
        "実機では、モデルの大きさ、推論速度、精度の間にトレードオフが生じることがありますが、大きいモデルが常に高精度になるとは限りません。この教材ではmodelが模擬処理時間と基準スコアを、thresholdが出力に残す検出を変えます。2つは別々に比べましょう。",
        "Real detectors can involve trade-offs among model size, inference speed and accuracy; a larger model is not guaranteed to be more accurate. In this lesson, model changes simulated latency and base scores, while threshold selects which detections remain. Compare these settings separately.",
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
  order: 15,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "模擬検出の出力を使い、採用するスコアの基準を比べます。",
        en: "Use simulated detection outputs to compare score thresholds.",
      },
      steps: [
        {
          icon: "image",
          title: {
            ja: "種類・枠・点数を見る",
            en: "Read the detections",
          },
          text: {
            ja: "既知の物体から作られた模擬検出を観察します。",
            en: "Inspect simulated outputs generated from known objects.",
          },
        },
        {
          icon: "settings",
          title: {
            ja: "残す点数を決める",
            en: "Set a score threshold",
          },
          text: {
            ja: "threshold以上の信頼度スコアを持つ枠を残します。",
            en: "Keep boxes with confidence scores at or above threshold.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "残る枠と見落としを比べる",
            en: "Compare what remains",
          },
          text: {
            ja: "高くすると誤検出も正しい検出も減る場合があります。",
            en: "A higher threshold may remove false and correct detections.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "検出結果の種類・位置・信頼度を読み解く",
      en: "Read classes, boxes, and confidence scores",
    },
    learn: {
      ja: "模擬検出器が出す種類・囲み枠・信頼度スコアを観察します。残す点数の下限（threshold）を変え、誤検出と見落としを比べます。実際の画像認識モデルを動かす教材ではありません。",
      en: "Inspect classes, bounding boxes, and confidence scores from a simulated detector. Change threshold to compare false detections and missed targets. This lesson does not run an image-recognition model.",
    },
    goal: {
      ja: "5種類すべての対象を検出・捕捉し、GOALへ到達しましょう。誤検出をすべて消すことはクリア条件ではありません。",
      en: "Detect and capture all five target classes, then reach GOAL. Removing every false detection is not required for completion.",
    },
    first: {
      ja: "用意された設定のまま、画面の移動パッドやWASD／矢印キーで対象へ近づきます。停止中に対象と誤検出の両方を映し、thresholdだけを上げて対象の枠を残しましょう。RUNで最初からやり直せます。",
      en: "Use the on-screen driving pad or WASD/arrows to approach a target with the supplied settings. Stop with a target and a false box in view. Raise only threshold until the false box disappears and the target remains. RUN restarts the task.",
    },
    details: {
      ja: "既知の物体位置から種類（クラス）・信頼度・囲み枠（Bounding Box）と誤検出を生成します。confidence_filterは閾値以上のスコアを残します。信頼度は、常に正解の確率を表すものではありません。この模擬検出器ではmodelを上げると基準スコアと模擬処理時間が増えますが、実際の大きいモデルが常に高精度とは限りません。ゲームパッドはYでDRIVEとTUNEを切り替えます。RUNは開始位置からのやり直しに使います。",
      en: "Known object positions generate classes, confidence scores, bounding boxes, and false detections. confidence_filter keeps scores at or above the threshold; confidence is not necessarily a probability of being correct. Increasing model raises base scores and simulated processing time here, but larger real models are not always more accurate. On a gamepad, Y switches between DRIVE and TUNE. RUN restarts from the initial position.",
    },
  },
  strings: {
    ja: {
      hint: "← → / A Dで対象を正面に。↑ / Wで接近し、枠が出たら停止。🎮 Yで設定。",
      palette_hint: "detect（model）→ confidence_filter（threshold）で物体を検出",
      remaining: "残り{n}個のClassを検出してください",
      run_msg: "遠隔操作中 — 検出器ですべてのClassを見つけてGOALへ",
      run_msg2: "遠隔操作中 — 検出器で物体を捉えてください",
      stop: "停止",
      tip: "物体検出器ですべてのClassを検出 → すべて検出したらGOALへ",
    },
    en: {
      hint: "Turn with ← → / A D. Drive with ↑ / W and stop when a target appears. 🎮 Y to tune.",
      palette_hint: "detect(model) → confidence_filter(threshold) detection pipeline",
      remaining: "{n} class(es) remaining",
      run_msg: "Teleop active — find all classes with the detector and reach GOAL",
      run_msg2: "Teleop active — capture objects with the detector",
      stop: "Stopped",
      tip: "Detect each class with the object detector → capture all → GOAL",
    },
  },
  build: makeObjectDetection,
});
