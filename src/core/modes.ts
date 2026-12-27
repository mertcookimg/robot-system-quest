// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// GAME / LESSON tab + the stage-pill selector beneath them.

import { sfx } from "./audio";
import { ui } from "./dom";
import { loadProgress, type Progress } from "./progress";
import { StorageKeys, loadString, saveString } from "./storage";
import { getStageCode, modeIds, supportsLocalMultiplayer, type Mode } from "./stage_def";
import { stageDisplayLesson, stageDisplayName, starsMarkup } from "./stage_labels";
import { mountCardDemos } from "./card_demo_loader";
import { getLang, onLangChange, tx } from "../i18n";
import { getLessonLearning, lessonGroupLabel } from "../learning/lessons";
import type { Stage } from "../types";

export type { Mode };

const initialSaved = loadString(StorageKeys.mode);
let currentMode: Mode = initialSaved === "lesson" ? "lesson" : "game";

export function getMode(): Mode {
  return currentMode;
}

interface Deps {
  stages: readonly Stage[];
  getCurrentStageId: () => string;
}

let deps: Deps | null = null;
let disposeStageDemos: (() => void) | undefined;
const LESSON_CATEGORY_LABELS: Readonly<Record<string, readonly [string, string]>> = {
  communication: ["通信・設定", "Communication"],
  motion: ["移動・制御", "Motion"],
  spatial: ["位置・地図", "Pose & Maps"],
  behavior: ["経路・行動", "Path & Action"],
  vision: ["画像", "Vision"],
  action: ["アーム", "Arm"],
  learning: ["学習・予測", "Learning"],
};
/** Switch the visible tab + stage selector without loading a stage. */
export function setModeView(m: Mode, progress?: Progress): void {
  if (currentMode === m) return;
  currentMode = m;
  saveString(StorageKeys.mode, m);
  ui.modeTabs.querySelectorAll<HTMLButtonElement>(".mode-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === m);
  });
  renderSelector(progress);
}

function appendHeading(content: DocumentFragment, count: number): void {
  const heading = document.createElement("div");
  heading.className = "stage-menu-heading";
  heading.innerHTML = `
    <span class="stage-menu-kicker">${currentMode === "game" ? "GAME MISSIONS" : "ROS 2 LESSONS"}</span>
    <strong>
      <span class="i18n-ja">${currentMode === "game" ? "ゲームを選択" : "学びたいことから選ぶ"}</span>
      <span class="i18n-en">${currentMode === "game" ? "Select a game" : "Choose what to learn"}</span>
    </strong>
    <span class="stage-menu-count">${tx(`${count}教材`, `${count} STAGES`)}</span>
    <button class="stage-menu-close" type="button" aria-label="${tx("教材一覧を閉じる", "Close stage menu")}">×</button>
  `;
  content.append(heading);

  if (currentMode === "lesson") {
    const note = document.createElement("p");
    note.className = "stage-route-note";
    note.textContent = tx(
      "初めてならL1から番号順に。目的が決まっている場合は、どの教材からでも始められます。",
      "New here? Follow the numbered order from L1. You can also start with any topic that interests you.",
    );
    content.append(note);
  }
}

function createStageButton(stage: Stage, active: boolean, stars: number): HTMLButtonElement {
  const { id } = stage;
  const multiplayer = supportsLocalMultiplayer(id);
  const displayName = stageDisplayName(stage);
  const displayLesson = stageDisplayLesson(stage);
  const learning = currentMode === "lesson" ? getLessonLearning(id, getLang()) : undefined;
  const pill = document.createElement("button");
  pill.type = "button";
  pill.dataset.stageId = id;
  pill.className = "stage-pill" + (active ? " active" : "");
  pill.innerHTML = `
      <span class="stage-card-preview" aria-hidden="true">
        <canvas class="card-demo" width="1" height="1" data-stage-demo="${id}"></canvas>
      </span>
      <span class="stage-pill-meta">
        <span class="num">${getStageCode(id)}</span>
        <span class="ministar" role="img" aria-label="${tx(`獲得した星：${stars}/3`, `Stars earned: ${stars}/3`)}">${starsMarkup(stars)}</span>
      </span>
      <span class="info">
        ${learning ? '<span class="stage-card-category"></span>' : ""}
        <span class="name"></span>
        <span class="lesson"></span>
        ${multiplayer ? `<span class="multiplayer-badge">${tx("2P 対戦", "LOCAL 2P")}</span>` : ""}
      </span>
    `;
  if (learning) {
    const category = pill.querySelector<HTMLElement>(".stage-card-category")!;
    category.textContent =
      LESSON_CATEGORY_LABELS[learning.group]?.[getLang() === "ja" ? 0 : 1] ??
      lessonGroupLabel(learning.group, getLang());
  }
  pill.querySelector<HTMLElement>(".name")!.textContent = learning?.purpose ?? displayName;
  pill.querySelector<HTMLElement>(".lesson")!.textContent = learning ? displayName : displayLesson;
  if (multiplayer) {
    const controls = tx(
      "キーボードまたはゲームパッドで2人対戦",
      "Local 2-player battle with keyboard or gamepads",
    );
    pill.querySelector<HTMLElement>(".multiplayer-badge")!.title = controls;
    pill.setAttribute("aria-label", `${displayName} — ${controls}`);
  }

  pill.addEventListener("mouseenter", () => sfx.hover());
  return pill;
}

/** Selecting another stage in the same mode only changes the highlight.
 * Keep the preview canvases and native focus until the list itself changes. */
export function refreshActiveStage(): void {
  if (!deps) return;
  const id = deps.getCurrentStageId();
  for (const button of ui.stageSelector.querySelectorAll<HTMLButtonElement>(".stage-pill")) {
    button.classList.toggle("active", button.dataset.stageId === id);
  }
}

export function startSelectorDemos(): void {
  disposeStageDemos ??= mountCardDemos(ui.stageSelector);
}

export function stopSelectorDemos(): void {
  disposeStageDemos?.();
  disposeStageDemos = undefined;
}

export function renderSelector(progress = loadProgress()): void {
  if (!deps) return;
  const focused = document.activeElement as HTMLElement | null;
  const restoreId = focused?.closest("#stage-selector") ? focused.dataset.stageId : undefined;
  const ids = modeIds(currentMode);
  const stagesById = new Map(deps.stages.map((stage) => [stage.id, stage]));
  const activeId = deps.getCurrentStageId();
  const content = document.createDocumentFragment();
  appendHeading(content, ids.length);
  let restore: HTMLButtonElement | null = focused?.matches(".stage-menu-close")
    ? content.querySelector(".stage-menu-close")
    : null;
  for (const id of ids) {
    const stage = stagesById.get(id);
    if (!stage) continue;
    const pill = createStageButton(stage, id === activeId, progress[id]?.stars ?? 0);
    if (restoreId === id) restore = pill;
    content.append(pill);
  }

  stopSelectorDemos();
  ui.stageSelector.replaceChildren(content);
  if (document.body.classList.contains("stage-menu-open")) {
    startSelectorDemos();
    restore?.focus({ preventScroll: true });
  }
}

export function setupModes(d: Deps): void {
  deps = d;
  onLangChange(() => renderSelector());
  ui.modeTabs.querySelectorAll<HTMLButtonElement>(".mode-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === currentMode);
  });
  renderSelector();
}
