// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { lessonFlow } from "../../learning/lesson_flow";
import { labFinishLabel, vlaStars } from "../../lib/lab_stars";
import { setLessonProgress } from "../../lib/lesson_progress";
import { theme, themeColor, withA } from "../../core/theme";

import { stageColor } from "../../lib/stage_colors";
import type { GameContext, Stage } from "../../types";
import { defineStage } from "../../core/stage_def";
import { mountLabCompletion, mountLabWorkbench, revealLabScene } from "../../lib/lab_completion";
import { onLangChange, tx } from "../../i18n";
import { clearBackground, drawRobotBody } from "../../lib/draw";
import { registerOverlayPad, unregisterOverlayPad } from "../../lib/overlaypad";
import { isStageInteractionBlocked } from "../../lib/input_guard";
import {
  VLA_WIDTH,
  VLA_HEIGHT,
  VLA_SCENES,
  renderVlaImage,
  predictVla,
  stepVla,
  type VlaScene,
  type VlaInstruction,
  type VlaAction,
} from "../../lib/vla_model";
import "../../styles/29-vla-lab.css";

type Prediction = ReturnType<typeof predictVla>;
type RunRecord = {
  layout: number;
  instruction: VlaInstruction;
  initialImage: number[];
  firstAction: VlaAction;
  arrived: VlaInstruction | null;
  success: boolean;
  steps: number;
};
const copyScene = (s: VlaScene): VlaScene => ({
  robot: { ...s.robot },
  red: { ...s.red },
  blue: { ...s.blue },
});
const samePoint = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  a.x === b.x && a.y === b.y;
const sameImage = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const instructionName = (instruction: VlaInstruction) =>
  instruction === "red" ? tx("赤い箱へ", "Go to red") : tx("青い箱へ", "Go to blue");
const colorName = (instruction: VlaInstruction | null) =>
  instruction === "red"
    ? tx("赤い箱", "Red box")
    : instruction === "blue"
      ? tx("青い箱", "Blue box")
      : tx("未到達", "Neither box");
const moves = {
  up: { ja: "↑ 上へ", en: "↑ Up" },
  right: { ja: "→ 右へ", en: "→ Right" },
  down: { ja: "↓ 下へ", en: "↓ Down" },
  left: { ja: "← 左へ", en: "← Left" },
  stop: { ja: "■ 止まる", en: "■ Stop" },
};
const actionName = (action: VlaAction) => tx(moves[action].ja, moves[action].en);
const STEP_SECONDS = 0.32;
const MAX_STEPS = 20;
const TOPIC_INSTRUCTION = "/vla/instruction";
const TOPIC_SCENE = "/vla/scene";
const TOPIC_IMAGE = "/vla/image";
const TOPIC_COMMAND = "/vla/command";
const TOPIC_ACTION = "/vla/action";

export function makeVlaLab(): Stage {
  let g: GameContext;
  let root: HTMLElement | undefined, dock: HTMLElement;
  let offLang = () => {};
  let restoreCompletion = () => {};
  let restoreWorkbench = () => {};
  let layout = 0;
  let instruction: VlaInstruction = "red";
  let scene = copyScene(VLA_SCENES[0]);
  let pixels = renderVlaImage(scene);
  let prediction: Prediction = predictVla(pixels, instruction);
  let running = false,
    paused = false,
    details = false,
    cleared = false;
  let completionActive = false;
  let elapsed = 0,
    steps = 0,
    clock = 0;
  let previousPosition = { ...scene.robot };
  let path = [{ ...scene.robot }];
  let firstAction: VlaAction = prediction.action;
  let initialImage = Array.from(pixels);
  let lastRun: RunRecord | undefined;
  let pair: [RunRecord, RunRecord] | undefined;
  const pairedLayouts = new Set<number>();
  const fixedInstructions = new Set<VlaInstruction>();
  const stars = () => vlaStars(pairedLayouts.size, fixedInstructions.size);
  let changed: "none" | "language" | "vision" | "both" = "none";
  let note: "ready" | "stopped" | "done" = "ready";

  const el = <T extends HTMLElement = HTMLElement>(key: string) =>
    root!.querySelector<T>(`[data-vla="${key}"]`)!;
  function button(action: string, label: string, primary = false): string {
    return `<button type="button" data-action="${action}" class="vla-button${primary ? " vla-primary" : ""}">${label}</button>`;
  }
  function focus(action: string): void {
    root
      ?.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`)
      ?.focus({ preventScroll: true });
  }
  function observe(record: boolean): void {
    if (record) {
      const { robot, red, blue } = scene;
      const positions = `robot=(${robot.x},${robot.y}) red=(${red.x},${red.y}) blue=(${blue.x},${blue.y})`;
      g.publish(TOPIC_SCENE, `data: ${JSON.stringify(positions)}`, {
        ja: `左上が (0,0)。ロボットは (${robot.x},${robot.y})、赤い箱は (${red.x},${red.y})、青い箱は (${blue.x},${blue.y}) です。`,
        en: `From the top left (0,0), robot (${robot.x},${robot.y}), red box (${red.x},${red.y}), blue box (${blue.x},${blue.y}).`,
      });
    }
    pixels = renderVlaImage(scene);
    if (record) {
      // Encode the model's normalized input as the same RGB bytes shown on the grid.
      const image = {
        height: VLA_HEIGHT,
        width: VLA_WIDTH,
        encoding: "rgb8",
        is_bigendian: 0,
        step: VLA_WIDTH * 3,
        data: Array.from(pixels, (value) => Math.round(value * 255)),
      };
      g.publish(TOPIC_IMAGE, JSON.stringify(image), {
        ja: `${steps ? `${steps}手目の後` : "開始時"}の画像。緑がロボット、赤と青が箱です。重なると黄色か水色になります。`,
        en: `Image ${steps ? `after step ${steps}` : "at the start"}. Green is the robot. Overlap with the red or blue box appears yellow or cyan.`,
        preview: { kind: "rgb8", width: image.width, data: image.data },
      });
    }
    prediction = predictVla(pixels, instruction);
  }
  function prepare(forRun = false): void {
    scene = copyScene(VLA_SCENES[layout]);
    previousPosition = { ...scene.robot };
    path = [{ ...scene.robot }];
    steps = 0;
    clock = 0;
    note = "ready";
    if (forRun) {
      g.publish(TOPIC_INSTRUCTION, `data: ${JSON.stringify(instruction)}`, {
        ja: `今回の指示は「${instruction === "red" ? "赤い箱へ" : "青い箱へ"}」です。`,
        en: `For this run, go to the ${instruction} box.`,
      });
    }
    observe(forRun);
    if (!lastRun) changed = "none";
    else {
      const imageChanged = !sameImage(lastRun.initialImage, Array.from(pixels));
      const languageChanged = lastRun.instruction !== instruction;
      changed =
        imageChanged && languageChanged
          ? "both"
          : imageChanged
            ? "vision"
            : languageChanged
              ? "language"
              : "none";
    }
  }
  function build(): void {
    if (root) {
      unregisterOverlayPad(root);
      root.remove();
    }
    dock = document.getElementById("stage-controls-dock") ?? g.overlay;
    dock.hidden = false;
    root = document.createElement("section");
    root.className = "vla-lab";
    root.setAttribute("aria-label", tx("VLAミニラボ", "VLA Mini Lab"));
    root.innerHTML = `
      <h3>${tx("同じロボット、ことばを変えると？", "Same robot. What if the instruction changes?")}</h3>
      <p class="vla-intro">${tx("画像と指示を一緒に受け取り、次の動きを決めます。一つずつ変えて、動きを比べましょう。", "The model uses the image and instruction together to choose the next move. Change one input at a time and compare.")}</p>
      <div class="vla-flow">
        <section class="vla-card"><h4><span>V</span> ${tx("見ている画像", "Image")}</h4><div data-vla="image" class="vla-pixels" role="img" aria-label="${tx("AIに入力する7×5のRGB画像", "The 7 by 5 RGB image input to the model")}"></div><p>${tx("AIにはこの35マスが見えます。緑はロボットの位置。", "The model sees these 35 cells. Green marks the robot.")}</p></section>
        <section class="vla-card"><h4><span>L</span> ${tx("ことばの指示", "Instruction")}</h4><div class="vla-instructions" role="group" aria-label="${tx("行き先の指示", "Destination instruction")}">${button("red", tx("赤い箱へ", "Go to red"))}${button("blue", tx("青い箱へ", "Go to blue"))}</div><p>${tx("同じ画像でも、指示を変えると？", "Same image, different instruction?")}</p></section>
        <section class="vla-card"><h4><span>A</span> ${tx("次の動き", "Next action")}</h4><strong data-vla="action" class="vla-action"></strong><p>${tx("画像＋指示からモデルが予測した操作です。", "This action is predicted from the image and instruction.")}</p></section>
      </div>
      <p data-vla="change" class="vla-change"></p>
      <p data-vla="status" class="vla-status" role="status" aria-live="polite"></p>
      <div class="vla-actions">${button("run", tx("動かす", "Run"), true)}${button("pause", tx("一時停止", "Pause"))}${button("stop", tx("中止", "Stop"))}${button("next-language", tx("指示だけ変える", "Change only the instruction"), true)}${button("next-vision", tx("配置だけ変える", "Change only the layout"), true)}${button("finish", tx("Lessonを完了", "Complete lesson"), true)}${button("replay", tx("同じ条件でもう一度", "Replay the same inputs"))}</div>
      <section data-vla="results" class="vla-results" hidden><h4>${tx("どう変わった？", "What changed?")}</h4><div data-vla="records" class="vla-records"></div><p data-vla="insight" class="vla-insight"></p></section>
      <div class="vla-checks" aria-label="${tx("比べたこと", "Comparisons tried")}"><span data-vla="language-check"></span><span data-vla="vision-check"></span></div>
      <p class="vla-scope">${tx("事前学習済みの小型モデルです。「赤い箱へ」「青い箱へ」の2つの指示に対応します。", "A small pretrained model for two instructions: Go to red and Go to blue.")}</p>
      <div class="vla-utilities">${button("details", tx("詳しく見る", "More details"))}${button("reset", tx("最初から", "Start over"))}</div>
      <section data-vla="details" id="vla-details" class="vla-details" hidden>
        <h4>${tx("画像と言葉の役割を分けて確かめる", "Check the roles of images and instructions")}</h4>
        <p>${tx("毎回、ロボットは中央の同じ位置から始めます。「指示だけ変える」では開始画像を同じにし、「配置だけ変える」では指示を同じにします。両方を変えた結果は、どちらの効果か分からないため比較の達成には数えません。", "Every run starts from the same center position. Change only the instruction keeps the initial image fixed; Change only the layout keeps the instruction fixed. Changing both cannot isolate either effect and does not count toward these comparisons.")}</p>
        <div class="vla-actions">${button("layout", tx("別の配置を試す", "Try another layout"))}</div>
        <p>${tx("Vには7×5のRGB画素を入力します。赤い成分は赤箱、青い成分は青箱、緑の成分はロボットです。同じマスでは色が重なります。左の大きな盤面は人が見る表示で、Vの簡略画像が実際の入力です。", "V contains 7 by 5 RGB pixels: red for the red box, blue for the blue box, and green for the robot. Colors combine when they overlap. The large board is for people; the simplified V image is the actual model input.")}</p>
        <p>${tx("モデルには画素と2種類の指示コードだけを渡し、箱の座標や正解経路は渡しません。合成したお手本操作から事前に模倣学習した重みを使い、実行中は学習しません。成功は指定した箱の位置への実到達で判定します。", "The model receives only pixels and one of two instruction codes, not object coordinates or a correct route. Its frozen weights were trained by imitation of synthetic demonstrations. Execution does not train it. Success requires actually reaching the requested box.")}</p>
        <p>${tx("VLAは画像・言葉から動作を出す構成、模倣学習・強化学習は動作を学ぶ方法です。このLessonは限定された教材モデルで、OpenVLAそのものや自由な文章を理解する汎用モデルではありません。", "VLA describes image-and-language inputs with action outputs; imitation and reinforcement learning are ways to learn actions. This is a restricted teaching model, not OpenVLA or a general language-understanding model.")}</p>
        <p>${tx("Tab / Enterで操作。ゲームパッドはAで設定へ。Rで最初からやり直します。Lessonを離れると実験の記録は消えます。", "Use Tab / Enter. Gamepad A opens controls. R starts over. Experiment records are cleared when leaving the lesson.")}</p>
      </section>`;
    for (let i = 0; i < VLA_WIDTH * VLA_HEIGHT; i++) {
      const pixel = document.createElement("span");
      pixel.setAttribute("aria-hidden", "true");
      el("image").append(pixel);
    }
    root.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>(
        "button[data-action]",
      );
      if (target && !target.disabled) act(target.dataset.action!);
    });
    dock.replaceChildren(root);
    registerOverlayPad(root, false);
    renderResults();
    refresh();
  }
  // Keep offering one change at a time, even after Finish first becomes available.
  function nextComparison() {
    if (cleared || running || note !== "done" || stars() === 3) return;
    if (
      !pairedLayouts.has(layout) ||
      (fixedInstructions.size < 2 && fixedInstructions.has(instruction))
    )
      return "next-language";
    return "next-vision";
  }
  function nextStep(): string {
    if (cleared) return tx("Lesson完了", "Lesson complete");
    if (paused) return tx("「再開」で続きを見よう。", "Select Resume to continue.");
    if (running)
      return tx("どの箱に向かうか見てみよう。", "Watch which box the robot moves toward.");
    if (stars() === 3)
      return tx("「Lessonを完了」で★3です。", "Select Complete lesson to earn ★3.");
    if (note === "done")
      return nextComparison() === "next-language"
        ? tx(
            "「指示だけ変える」を押して、もう一度動かそう。",
            "Select Change only the instruction, then Run.",
          )
        : tx(
            "「配置だけ変える」を押して、もう一度動かそう。",
            "Select Change only the layout, then Run.",
          );
    if (lastRun && changed === "both")
      return tx(
        `「${instructionName(lastRun.instruction)}」に戻して、配置だけ変えてみよう。`,
        `Select “${instructionName(lastRun.instruction)}” to change only the layout.`,
      );
    return tx(
      `「${instructionName(instruction)}」のまま「動かす」を押そう。`,
      `Select Run with “${instructionName(instruction)}”.`,
    );
  }
  function refresh(): void {
    const languageCompared = pairedLayouts.size > 0;
    const visionCompared = fixedInstructions.size > 0;
    if (!root) return;
    root.inert = completionActive;
    const layouts = `${pairedLayouts.size}/${VLA_SCENES.length}`;
    const colors = `${fixedInstructions.size}/2`;
    const step = nextStep();
    setLessonProgress(
      [
        tx(`赤と青を比較 ${layouts}配置`, `Red vs blue ${layouts} layouts`),
        tx(`配置だけ変更 ${colors}色`, `Layout only ${colors} colors`),
      ],
      step,
    );
    Array.from(el("image").children).forEach((cell, i) => {
      (cell as HTMLElement).style.backgroundColor =
        `rgb(${Math.round(pixels[i * 3] * 255)}, ${Math.round(pixels[i * 3 + 1] * 255)}, ${Math.round(pixels[i * 3 + 2] * 255)})`;
    });
    el("action").textContent = actionName(prediction.action);
    el("action").dataset.action = prediction.action;
    for (const command of ["red", "blue"] as const) {
      const b = root.querySelector<HTMLButtonElement>(`button[data-action="${command}"]`)!;
      b.setAttribute("aria-pressed", String(instruction === command));
      b.disabled = running || cleared;
    }
    const changeText =
      changed === "language"
        ? tx(
            "変えたもの：指示だけ ／ 開始画像は同じ",
            "Changed: instruction only / Same starting image",
          )
        : changed === "vision"
          ? tx("変えたもの：配置だけ ／ 指示は同じ", "Changed: layout only / Same instruction")
          : changed === "both"
            ? tx("画像と指示の両方を変更しています。", "Both the image and instruction changed.")
            : "";
    el("change").textContent = changeText;
    el("change").hidden = !changeText;
    let status = cleared
      ? tx(
          "Lesson完了。結果を見返すか、「最初から」で再開できます。",
          "Lesson complete. Review the results or choose Start over.",
        )
      : paused
        ? tx(
            "一時停止中。画像と次の動きを見てみましょう。",
            "Paused. Inspect the image and next action.",
          )
        : running
          ? tx(
              `${instructionName(instruction)}：画像を見直しながら移動中`,
              `${instructionName(instruction)}: moving and observing again`,
            )
          : note === "stopped"
            ? tx(
                "中止しました。「動かす」で同じ開始位置から試せます。",
                "Stopped. Run again from the same starting position.",
              )
            : note === "done"
              ? languageCompared && visionCompared
                ? tx(
                    `赤・青の連続比較 ${layouts}配置。配置だけを変更した指示は${[...fixedInstructions].map(colorName).join("・")}です。`,
                    `Red and blue compared on ${layouts} layouts. Layout-only comparisons for ${[...fixedInstructions].map(colorName).join(" and ")}.`,
                  )
                : step
              : tx(
                  `「${instructionName(instruction)}」で動かしてみましょう。`,
                  `Try running with “${instructionName(instruction)}”.`,
                );
    if (el("status").textContent !== status) el("status").textContent = status;
    const visibility: Record<string, boolean> = {
      run: !cleared && !running && note !== "done",
      replay: !cleared && !running && note === "done",
      pause: running,
      stop: running,
      "next-language": nextComparison() === "next-language",
      "next-vision": nextComparison() === "next-vision",
      finish: !cleared && !running && languageCompared && visionCompared,
      reset: !running,
    };
    for (const [action, show] of Object.entries(visibility))
      root.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`)!.hidden = !show;
    if (visibility.finish)
      root.querySelector<HTMLButtonElement>('button[data-action="finish"]')!.textContent =
        labFinishLabel(stars());
    root.querySelector<HTMLButtonElement>('button[data-action="pause"]')!.textContent = paused
      ? tx("再開", "Resume")
      : tx("一時停止", "Pause");
    root.querySelector<HTMLButtonElement>('button[data-action="layout"]')!.disabled =
      running || cleared;
    el("details").hidden = !details;
    root
      .querySelector('button[data-action="details"]')!
      .setAttribute("aria-expanded", String(details));
    root
      .querySelector('button[data-action="details"]')!
      .setAttribute("aria-controls", "vla-details");
    el("results").hidden = !lastRun || running || note !== "done";
    el("language-check").textContent =
      `${languageCompared ? "✓" : "○"} ${tx("指示だけ変更", "Instruction only")}`;
    el("vision-check").textContent =
      `${visionCompared ? "✓" : "○"} ${tx("配置だけ変更", "Layout only")}`;
    g.setStatus(status);
    g.setHud([
      "Vision + Language → Action",
      instructionName(instruction),
      `${tx("次の動き", "Next action")}: ${actionName(prediction.action)}`,
      `${tx("操作回数", "Moves")}: ${steps}`,
    ]);
  }
  function renderResults(): void {
    if (!root) return;
    el("records").replaceChildren();
    if (!lastRun) return;
    const records = pair ?? [lastRun];
    records.forEach((record, i) => {
      const item = document.createElement("article");
      const title = pair
        ? i
          ? tx("今回", "Now")
          : tx("前回", "Before")
        : tx("今回の結果", "Result");
      item.innerHTML = `<h4>${title} · ${instructionName(record.instruction)}</h4><p>${tx("最初の動き", "First move")}: <strong>${actionName(record.firstAction)}</strong></p><p>${tx("到達", "Reached")}: <strong>${colorName(record.arrived)}</strong> ${record.success ? "✓" : ""}</p>`;
      const snapshot = document.createElement("div");
      snapshot.className = "vla-pixels vla-record-image";
      snapshot.setAttribute("role", "img");
      snapshot.setAttribute(
        "aria-label",
        tx("この走行の開始時に入力した画像", "Image input at the start of this run"),
      );
      for (let pixel = 0; pixel < VLA_WIDTH * VLA_HEIGHT; pixel++) {
        const cell = document.createElement("span");
        cell.style.backgroundColor = `rgb(${record.initialImage[pixel * 3] * 255}, ${record.initialImage[pixel * 3 + 1] * 255}, ${record.initialImage[pixel * 3 + 2] * 255})`;
        snapshot.append(cell);
      }
      const caption = document.createElement("p");
      caption.className = "vla-record-caption";
      caption.textContent = tx("開始時の画像", "Starting image");
      item.append(snapshot, caption);
      el("records").append(item);
    });
    if (pair) {
      const [a, b] = pair;
      el("insight").textContent =
        sameImage(a.initialImage, b.initialImage) && a.instruction !== b.instruction
          ? tx(
              "画像が同じでも、指示を変えると選ぶ対象が変わります。上の2回の結果を比べましょう。",
              "The instruction selects the target even when the image stays the same. Compare the two results above.",
            )
          : a.instruction === b.instruction && !sameImage(a.initialImage, b.initialImage)
            ? tx(
                "指示が同じでも、箱の位置が変わると進む方向が変わります。画像も行動を決める入力です。",
                "The same instruction can require a different direction when the boxes move. The image also determines the action.",
              )
            : sameImage(a.initialImage, b.initialImage) && a.instruction === b.instruction
              ? tx(
                  "同じ画像・同じ指示で、もう一度試した結果です。",
                  "This repeats the same image and the same instruction.",
                )
              : tx(
                  "今回は画像と指示を一緒に変えたので、どちらの効果かは分けられません。",
                  "Both inputs changed, so their effects cannot be separated in this comparison.",
                );
    } else
      el("insight").textContent = tx(
        "指示に合った箱へ到達したかを確認しましょう。",
        "Check whether it reached the requested box.",
      );
    if (!lastRun.success)
      el("insight").textContent += tx(
        " 今回は指定の箱へ到達しませんでした。この結果もそのまま比べます。",
        " This run did not reach the requested box. The result is kept as observed.",
      );
  }
  function completeRun(): void {
    running = false;
    paused = false;
    note = "done";
    const arrived = samePoint(scene.robot, scene.red)
      ? "red"
      : samePoint(scene.robot, scene.blue)
        ? "blue"
        : null;
    const record: RunRecord = {
      layout,
      instruction,
      initialImage: [...initialImage],
      firstAction,
      arrived,
      success: samePoint(scene.robot, scene[instruction]),
      steps,
    };
    pair = lastRun ? [lastRun, record] : undefined;
    if (lastRun) {
      if (
        sameImage(lastRun.initialImage, record.initialImage) &&
        lastRun.instruction !== record.instruction
      )
        pairedLayouts.add(layout);
      if (
        !sameImage(lastRun.initialImage, record.initialImage) &&
        lastRun.instruction === record.instruction
      )
        fixedInstructions.add(record.instruction);
    }
    lastRun = record;
    renderResults();
    refresh();
    if (!isStageInteractionBlocked()) focus(nextComparison() ?? "finish");
  }
  function onCompletionClose(event: Event): void {
    if (!cleared) return;
    completionActive = false;
    refresh();
    const reason = (event as CustomEvent<{ reason: string }>).detail.reason;
    if (reason === "dismiss" || reason === "next") focus("reset");
  }
  function act(action: string): void {
    if (completionActive || (cleared && !["details", "reset"].includes(action))) return;
    if (action === "details") {
      details = !details;
      refresh();
      return;
    }
    if (action === "pause" && running) {
      paused = !paused;
      refresh();
      return;
    }
    if (action === "stop" && running) {
      running = false;
      paused = false;
      note = "stopped";
      refresh();
      focus("run");
      return;
    }
    if (running) return;
    if (action === "red" || action === "blue") {
      instruction = action;
      prepare();
    } else if (action === "layout" || action === "next-vision") {
      layout = (layout + 1) % VLA_SCENES.length;
      prepare();
    } else if (action === "next-language") {
      instruction = instruction === "red" ? "blue" : "red";
      prepare();
    } else if (action === "run" || action === "replay") {
      prepare(true);
      initialImage = Array.from(pixels);
      firstAction = prediction.action;
      running = true;
      paused = false;
      clock = 0;
    } else if (action === "reset") {
      (g.resetStage ?? reset)();
      focus("run");
      return;
    } else if (action === "finish" && pairedLayouts.size && fixedInstructions.size) {
      cleared = true;
      completionActive = true;
      details = false;
      g.awardStars(
        stars(),
        tx(
          "画像と指示を一つずつ変えて、動きの違いを確かめました。",
          "Changed image and instruction one at a time and compared the resulting actions.",
        ),
        0,
      );
    }
    refresh();
    if ((action === "run" || action === "replay") && !isStageInteractionBlocked()) {
      revealLabScene(g.canvas);
      focus("pause");
    }
    if (action === "next-language" || action === "next-vision") focus("run");
  }
  function reset(): void {
    layout = 0;
    instruction = "red";
    running = false;
    paused = false;
    details = false;
    cleared = false;
    completionActive = false;
    elapsed = 0;
    lastRun = undefined;
    pair = undefined;
    pairedLayouts.clear();
    fixedInstructions.clear();
    prepare();
    build();
  }
  function pauseOnBlur(): void {
    if (running) {
      paused = true;
      refresh();
    }
  }
  function visibility(): void {
    if (document.hidden) pauseOnBlur();
  }
  function update(dt: number): void {
    if (cleared) return;
    if (!paused) elapsed += dt;
    if (!running || paused) return;
    clock += Math.min(dt, 0.1);
    if (clock < STEP_SECONDS) return;
    clock -= STEP_SECONDS;
    const action = prediction.action;
    g.publish(TOPIC_COMMAND, `data: ${JSON.stringify(action)}`, {
      ja: `画像と指示から、モデルが${steps + 1}手目に「${moves[action].ja}」を選びました。`,
      en: `From the image and instruction, the model chose ${moves[action].en} for step ${steps + 1}.`,
    });
    previousPosition = { ...scene.robot };
    const transition = stepVla(scene, action, instruction);
    scene = transition.scene;
    steps++;
    path.push({ ...scene.robot });
    observe(true);
    const completed = transition.atTarget || action === "stop" || steps >= MAX_STEPS;
    const target = transition.atTarget;
    g.publish(
      TOPIC_ACTION,
      `data: ${JSON.stringify(`instruction=${instruction} action=${action} step=${steps} at_target=${target} completed=${completed} layout=${layout + 1} first_action=${firstAction}`)}`,
      {
        ja: `配置${layout + 1}・${instruction === "red" ? "赤" : "青"}い箱へ。初手は${moves[firstAction].ja}。${steps}手目は${moves[action].ja}。${target ? "目標に到達" : completed ? "未到達で終了" : "移動中"}。`,
        en: `Layout ${layout + 1} · Go to ${instruction}. First move ${moves[firstAction].en}. Step ${steps} · ${moves[action].en}. ${target ? "Reached target" : completed ? "Ended short of target" : "Moving"}.`,
      },
    );
    if (completed) completeRun();
    else refresh();
  }
  function canvasText(value: string, x: number, y: number, size = 22, color = "#172b4d"): void {
    const c = g.ctx;
    c.fillStyle = stageColor(color);
    c.font = `600 ${size}px system-ui, sans-serif`;
    c.textAlign = "center";
    c.fillText(value, x, y);
  }
  function draw(): void {
    const c = g.ctx;
    clearBackground(c);
    canvasText(
      instructionName(instruction),
      400,
      45,
      30,
      instruction === "red" ? "#b4233e" : "#075f93",
    );
    const cell = 64,
      left = 176,
      top = 83;
    for (let row = 0; row < VLA_HEIGHT; row++)
      for (let col = 0; col < VLA_WIDTH; col++) {
        c.fillStyle = stageColor("#e8eff7");
        c.fillRect(left + col * cell + 1, top + row * cell + 1, cell - 2, cell - 2);
        c.strokeStyle = themeColor("#8194ae", "#3b506d");
        c.lineWidth = 1;
        c.strokeRect(left + col * cell + 1, top + row * cell + 1, cell - 2, cell - 2);
      }
    for (const color of ["red", "blue"] as const) {
      const p = scene[color],
        x = left + (p.x + 0.5) * cell,
        y = top + (p.y + 0.5) * cell;
      c.fillStyle = stageColor(color === "red" ? "#b93745" : "#285bc7");
      c.fillRect(x - 22, y - 22, 44, 44);
      c.strokeStyle = stageColor(color === instruction ? "#172b4d" : "#60718f");
      c.lineWidth = color === instruction ? 3 : 1;
      c.strokeRect(x - 24, y - 24, 48, 48);
      canvasText(color === "red" ? "R" : "B", x, y + 8, 25, "#fff");
    }
    c.strokeStyle = stageColor("#075f93");
    c.lineWidth = 3;
    c.beginPath();
    path.forEach((p, i) => {
      const x = left + (p.x + 0.5) * cell,
        y = top + (p.y + 0.5) * cell;
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    c.stroke();
    // Render the same discrete position encoded in V, including while paused.
    // An animation lag here would make the robot disagree with its input image.
    const rx = scene.robot.x;
    const ry = scene.robot.y;
    const dx = scene.robot.x - previousPosition.x,
      dy = scene.robot.y - previousPosition.y;
    c.save();
    c.translate(left + (rx + 0.5) * cell, top + (ry + 0.5) * cell);
    c.rotate(dx || dy ? Math.atan2(dy, dx) : 0);
    c.scale(1.8, 1.8);
    drawRobotBody(c, 0, elapsed);
    c.restore();
    canvasText(
      `${tx("画像", "Image")} + ${tx("指示", "Instruction")} → ${actionName(prediction.action)}`,
      400,
      449,
      25,
    );
    canvasText(
      tx(
        "下の V・L・A で、入力と動きを見比べよう",
        "Compare the inputs and action in V · L · A below",
      ),
      400,
      482,
      18,
      "#425570",
    );
    if (paused) {
      c.fillStyle = withA(theme.scrim, 0.8);
      c.fillRect(250, 206, 300, 65);
      canvasText(tx("一時停止中", "Paused"), 400, 249, 28);
    }
  }
  return {
    id: "vla_lab",
    name: "VLA Mini Lab",
    lesson: "Vision + Language → Action",
    lessonCmd: `ros2 topic echo ${TOPIC_ACTION}`,
    get ros2() {
      return {
        title: tx("VLAミニラボ", "VLA Mini Lab"),
        summary: tx(
          "画像と赤・青の指示から、学習済みモデルが次の1手を選びます。ロボットが動くとカメラが新しい配置を画像にし、次の判断に使います。評価用ノードは実行した動作と到達判定を記録します。",
          "A pretrained policy uses an image and a red or blue instruction to choose one move. The camera turns the updated scene into the next image. The evaluator logs the move and checks whether the robot reached its target.",
        ),
        msgTypes: ["std_msgs/msg/String", "sensor_msgs/msg/Image"],
        cli: [
          `ros2 topic echo ${TOPIC_ACTION}`,
          `ros2 topic echo ${TOPIC_INSTRUCTION}`,
          `ros2 topic echo ${TOPIC_IMAGE}`,
          `ros2 topic echo ${TOPIC_COMMAND}`,
          `ros2 topic echo ${TOPIC_SCENE}`,
          "ros2 topic list -t",
          `ros2 topic info ${TOPIC_ACTION}`,
          `ros2 topic type ${TOPIC_ACTION}`,
          "ros2 node list",
          "ros2 node info /vla_policy",
          "ros2 interface show sensor_msgs/msg/Image",
          "ros2 interface show std_msgs/msg/String",
        ],
        realWorld: tx(
          "ブラウザ内で処理の役割をROS 2のノードとTopicに見立てています。モデルに渡すのは7×5の画像と指示です。マスの座標は画像の生成と到達判定に使います。/vla/commandは動く前の指令、/vla/actionは動いた後の記録です。",
          "This browser simulation represents each role as a ROS 2 node. The policy receives a 7×5 image and an instruction. Grid coordinates are used for rendering and evaluation. Compare the command before each move on /vla/command with the outcome logged on /vla/action.",
        ),
        state: {
          nodes: [
            "/instruction_input",
            "/vla_camera",
            "/vla_policy",
            "/robot_simulator",
            "/vla_evaluator",
          ],
          topics: [
            {
              name: TOPIC_INSTRUCTION,
              type: "std_msgs/msg/String",
              pub: ["/instruction_input"],
              sub: ["/vla_policy", "/vla_evaluator"],
            },
            {
              name: TOPIC_IMAGE,
              type: "sensor_msgs/msg/Image",
              pub: ["/vla_camera"],
              sub: ["/vla_policy"],
            },
            {
              name: TOPIC_COMMAND,
              type: "std_msgs/msg/String",
              pub: ["/vla_policy"],
              sub: ["/robot_simulator", "/vla_evaluator"],
            },
            {
              name: TOPIC_SCENE,
              type: "std_msgs/msg/String",
              pub: ["/robot_simulator"],
              sub: ["/vla_camera", "/vla_evaluator"],
            },
            { name: TOPIC_ACTION, type: "std_msgs/msg/String", pub: ["/vla_evaluator"] },
          ],
          services: [],
        },
      };
    },
    init(ctx) {
      g = ctx;
      restoreWorkbench = mountLabWorkbench(g.canvas);
      reset();
      restoreCompletion = mountLabCompletion(onCompletionClose);
      offLang = onLangChange(build);
      window.addEventListener("blur", pauseOnBlur);
      document.addEventListener("visibilitychange", visibility);
    },
    update,
    draw,
    reset,
    dispose() {
      setLessonProgress([], "");
      offLang();
      restoreCompletion();
      restoreWorkbench();
      window.removeEventListener("blur", pauseOnBlur);
      document.removeEventListener("visibilitychange", visibility);
      if (root) {
        unregisterOverlayPad(root);
        root.remove();
        root = undefined;
      }
      if (dock) dock.hidden = true;
    },
  };
}

export default defineStage({
  mode: "lesson",
  order: 23,
  build: makeVlaLab,
  lessonModal: {
    title: {
      ja: "VLA：画像と指示で動きを選ぶ",
      en: "VLA: images and instructions guide actions",
    },
    learn: {
      ja: "学習済みモデルが、画像と「赤い箱へ／青い箱へ」の指示から次の動きを選びます。画像と指示を一つずつ変え、どちらが動きにどう効くか観察しましょう。",
      en: "A pretrained model uses an image and Go to red or Go to blue to choose its next move. Change one input at a time to see how each affects its actions.",
    },
    goal: {
      ja: "「指示だけ変える」と「配置だけ変える」の両方で動きを比べ、「Lessonを完了」を押します。",
      en: "Compare runs with Change only the instruction and Change only the layout, then select Complete lesson.",
    },
    first: {
      ja: "「動かす」を押し、赤い箱への指示で動きを見ます。終わったら「指示だけ変える」を押し、同じ配置で比べましょう。",
      en: "Select Run and watch the response to Go to red. Then select Change only the instruction to compare using the same layout.",
    },
    details: {
      ja: "VLAはVision-Language-Actionの略で、画像・言語・動作を結び付ける考え方です。この教材では簡略化した画像と2種類の指示コードを使い、合成したお手本で事前学習したモデルが動作を選びます。実行中に学習し直すことはなく、一般の写真や自由に書いた文章を理解するモデルではありません。",
      en: "VLA stands for Vision-Language-Action, connecting images, language and actions. This lesson uses simplified images and two instruction codes with a model pretrained on synthetic demonstrations. Running it does not retrain it, and it does not understand arbitrary photographs or free-form text.",
    },
  },
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "画像と指示を組み合わせて、次の動きを選びます。",
        en: "Images and instructions work together to guide the next move.",
      },
      steps: [
        {
          icon: "image",
          title: {
            ja: "画像＋指示を入力",
            en: "Image and instruction",
          },
          text: {
            ja: "箱の配置と、赤／青どちらへ向かうかを渡します。",
            en: "Provide the box layout and a red or blue target instruction.",
          },
        },
        {
          icon: "learn",
          title: {
            ja: "学習済みモデルへ",
            en: "Use a pretrained model",
          },
          text: {
            ja: "学習済みのモデルが、次の動きを選びます。",
            en: "A pretrained model selects the next action.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "動きの違いを見る",
            en: "Compare the actions",
          },
          text: {
            ja: "入力を一つだけ変え、動きを見比べます。",
            en: "Change only one input and compare the resulting actions.",
          },
        },
      ],
    }),
});
