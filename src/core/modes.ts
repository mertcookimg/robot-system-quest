// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// GAME / LESSON tab + the stage-pill selector beneath them.
//
// `gameIds` and `lessonIds` are derived from the registered stage manifests
// (see core/stage_def.ts) — each defineStage() call contributes a stage to
// its mode and an `order` decides display position. Adding a new stage
// requires *no edits to this file*.

import { sfx } from "./audio";
import { ui } from "./dom";
import { loadProgress } from "./progress";
import { StorageKeys, loadString, saveString } from "./storage";
import { getStageModes, getStages } from "./stage_def";
import { stageDisplayLesson, stageDisplayName } from "./stage_labels";
import * as stageMenu from "./stage_menu";
import { setupCardDemos } from "../guide/card_demos";
import { getLang, onLangChange, tx } from "../i18n";
import { getLessonLearning, lessonGroupLabel } from "../learning/lessons";
import type { Stage } from "../types";

export type Mode = "game" | "lesson";

function deriveIds(mode: Mode): readonly string[] {
  // getStages() returns stages already sorted by mode then order, so we
  // just filter to the requested mode and read off the ids.
  const modes = getStageModes();
  return getStages()
    .filter((s) => modes.get(s.id) === mode)
    .map((s) => s.id);
}

let _gameIds: readonly string[] | null = null;
let _lessonIds: readonly string[] | null = null;

export function getGameIds(): readonly string[] {
  if (!_gameIds) _gameIds = deriveIds("game");
  return _gameIds;
}
export function getLessonIds(): readonly string[] {
  if (!_lessonIds) _lessonIds = deriveIds("lesson");
  return _lessonIds;
}

const initialSaved = loadString(StorageKeys.mode);
let currentMode: Mode = initialSaved === "lesson" ? "lesson" : "game";

export function getMode(): Mode {
  return currentMode;
}

export function modeIds(m: Mode): readonly string[] {
  return m === "game" ? getGameIds() : getLessonIds();
}

function hasStars(stageId: string): boolean {
  return (loadProgress()[stageId]?.stars ?? 0) > 0;
}

/** True once the player has cleared at least one stage of the mode. */
export function hasClearedStageIn(m: Mode): boolean {
  return modeIds(m).some(hasStars);
}

/**
 * Resume the current stage if it is uncleared, otherwise the first uncleared
 * stage in the mode. When all are cleared, keep the current stage if possible.
 */
export function resumeStageId(m: Mode, currentId: string): string {
  const ids = modeIds(m);
  const inMode = ids.includes(currentId);
  if (inMode && !hasStars(currentId)) return currentId;
  return ids.find((id) => !hasStars(id)) ?? (inMode ? currentId : ids[0]);
}

export function isGameStage(stageId: string): boolean {
  return getGameIds().includes(stageId);
}

export function isLessonStage(stageId: string): boolean {
  return getLessonIds().includes(stageId);
}

interface Deps {
  stages: readonly Stage[];
  getCurrentStageId: () => string;
  loadStage: (id: string) => void;
}

let deps: Deps | null = null;
let disposeStageDemos: () => void = () => {};
const LOCAL_2P_GAMES = new Set([
  "racing",
  "robo_soccer",
  "tag_chase",
  "sumo_battle",
  "robo_tennis",
]);
const STAGE_PREVIEW_ICONS: Readonly<Record<string, string>> = {
  delivery: "📦",
  follower: "◎",
  lidar_explorer: "⌁",
  patrol: "◈",
  racing: "⚑",
  robo_soccer: "⚽",
  treasure_map: "◆",
  tag_chase: "◉",
  sumo_battle: "土",
  battery_rush: "▰",
  robo_kitchen: "☷",
  swarm_rescue: "⋈",
  robo_baseball: "⚾",
  robo_tennis: "🎾",
  pubsub_builder: "⇄",
  service_builder: "↔",
  tf_puzzle: "⌗",
  feedforward_controller: "△",
  feedforward_mission: "┄",
  feedback_controller: "△",
  feedback_mission: "⌖",
  lidar_avoidance: "⌁",
  param_tuner: "☷",
  mapping_mission: "▦",
  localization_mission: "⁙",
  navigation: "⚑",
  image_processing: "▧",
  edge_detection: "◫",
  object_detection: "▣",
  joint_teleop: "⌇",
  ik_reach: "✣",
  pick_place: "♢",
  action_builder: "▷",
  behavior_tree: "⑂",
};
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
export function setModeView(m: Mode): void {
  currentMode = m;
  saveString(StorageKeys.mode, m);
  ui.modeTabs.querySelectorAll<HTMLButtonElement>(".mode-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === m);
  });
  renderSelector();
}

/** Switch tab and, if needed, hop to that mode's first stage. */
export function setMode(m: Mode): void {
  setModeView(m);
  if (!deps) return;
  const ids = modeIds(m);
  if (!ids.includes(deps.getCurrentStageId())) deps.loadStage(ids[0]);
}

export function renderSelector(): void {
  if (!deps) return;
  const focused = document.activeElement as HTMLElement | null;
  const restoreId = focused?.closest("#stage-selector") ? focused.dataset.stageId : undefined;
  const restoreClose = focused?.matches(".stage-menu-close");
  const progress = loadProgress();
  disposeStageDemos();
  ui.stageSelector.innerHTML = "";
  const ids = modeIds(currentMode);
  const prefix = currentMode === "game" ? "G" : "L";

  const heading = document.createElement("div");
  heading.className = "stage-menu-heading";
  heading.innerHTML = `
    <span class="stage-menu-kicker">${currentMode === "game" ? "GAME MISSIONS" : "ROS 2 LESSONS"}</span>
    <strong>
      <span class="i18n-ja">${currentMode === "game" ? "ゲームを選択" : "学びたいことから選ぶ"}</span>
      <span class="i18n-en">${currentMode === "game" ? "Select a game" : "Choose what to learn"}</span>
    </strong>
    <span class="stage-menu-count">${tx(`${ids.length}教材`, `${ids.length} STAGES`)}</span>
    <button class="stage-menu-close" type="button" aria-label="${tx("教材一覧を閉じる", "Close stage menu")}">×</button>
  `;
  heading.querySelector<HTMLButtonElement>(".stage-menu-close")?.addEventListener("click", () => {
    sfx.click();
    stageMenu.closeMenu();
  });
  ui.stageSelector.appendChild(heading);

  if (currentMode === "lesson") {
    const note = document.createElement("p");
    note.className = "stage-route-note";
    note.textContent = tx(
      "初めてならL1から番号順に。目的が決まっている場合は、どの教材からでも始められます。",
      "New here? Follow the numbered order from L1. You can also start with any topic that interests you.",
    );
    ui.stageSelector.append(note);
  }
  ids.forEach((id, localIdx) => {
    const s = deps!.stages.find((st) => st.id === id);
    if (!s) return;
    const stars = progress[s.id]?.stars ?? 0;
    const displayName = stageDisplayName(s);
    const displayLesson = stageDisplayLesson(s);
    const learning = currentMode === "lesson" ? getLessonLearning(id, getLang()) : undefined;
    const pill = document.createElement("button");
    pill.type = "button";
    pill.dataset.stageId = id;
    pill.className = "stage-pill" + (s.id === deps!.getCurrentStageId() ? " active" : "");
    pill.innerHTML = `
      <span class="stage-card-preview" aria-hidden="true">
        <canvas class="card-demo" width="320" height="104" data-stage-demo="${s.id}"></canvas>
        <span class="stage-card-icon">${STAGE_PREVIEW_ICONS[s.id] ?? "◆"}</span>
      </span>
      <span class="stage-pill-meta">
        <span class="num">${prefix}${localIdx + 1}</span>
        <span class="ministar" role="img" aria-label="${tx(`獲得した星：${stars}/3`, `Stars earned: ${stars}/3`)}">${[
          "★",
          "★",
          "★",
        ]
          .map((c, i) => `<span class="${i < stars ? "on" : ""}">${c}</span>`)
          .join("")}</span>
      </span>
      <span class="info">
        ${learning ? '<span class="stage-card-category"></span>' : ""}
        <span class="name"></span>
        <span class="lesson"></span>
        ${LOCAL_2P_GAMES.has(s.id) ? `<span class="multiplayer-badge">${tx("2P 対戦", "LOCAL 2P")}</span>` : ""}
      </span>
    `;
    if (learning) {
      const category = pill.querySelector<HTMLElement>(".stage-card-category")!;
      category.textContent =
        LESSON_CATEGORY_LABELS[learning.group]?.[getLang() === "ja" ? 0 : 1] ??
        lessonGroupLabel(learning.group, getLang());
    }
    pill.querySelector<HTMLElement>(".name")!.textContent = learning?.purpose ?? displayName;
    pill.querySelector<HTMLElement>(".lesson")!.textContent = learning
      ? displayName
      : displayLesson;
    if (LOCAL_2P_GAMES.has(s.id)) {
      const controls = tx(
        "キーボードまたはゲームパッドで2人対戦",
        "Local 2-player battle with keyboard or gamepads",
      );
      pill.querySelector<HTMLElement>(".multiplayer-badge")!.title = controls;
      pill.setAttribute("aria-label", `${displayName} — ${controls}`);
    }
    pill.addEventListener("click", () => {
      stageMenu.selectStage(s.id);
    });
    pill.addEventListener("mouseenter", () => sfx.hover());
    ui.stageSelector.appendChild(pill);
  });
  disposeStageDemos = setupCardDemos(ui.stageSelector);
  if (stageMenu.isOpen()) {
    const restore = restoreId
      ? [...ui.stageSelector.querySelectorAll<HTMLButtonElement>(".stage-pill")].find(
          (button) => button.dataset.stageId === restoreId,
        )
      : restoreClose
        ? ui.stageSelector.querySelector<HTMLButtonElement>(".stage-menu-close")
        : null;
    restore?.focus({ preventScroll: true });
  }
}

export function setupModes(d: Deps): void {
  deps = d;
  onLangChange(renderSelector);
  ui.modeTabs.querySelectorAll<HTMLButtonElement>(".mode-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === currentMode);
    btn.addEventListener("click", () => {
      sfx.click();
      // Tab click opens the stage popup with that mode pre-selected.
      // The current stage isn't replaced until the user picks a pill.
      const target = btn.dataset.mode as Mode;
      if (stageMenu.isOpen() && target === currentMode) stageMenu.closeMenu();
      else stageMenu.openMenu(target);
    });
    btn.addEventListener("mouseenter", () => sfx.hover());
  });
  renderSelector();
}
