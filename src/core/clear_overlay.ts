// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Stage clear overlay: results, Restart/Next, and optional community sharing.
// Keyboard and gamepad traversal follow the same visible controls.

import { sfx } from "./audio";
import { ui, shake } from "./dom";
import { spawnConfetti } from "./ambient";
import { saveTime, getTopTimes } from "./rankings";
import { saveProgress, loadProgress } from "./progress";
import { saveCurrentAsBest, getCurrentRecordingLength } from "./ghost";
import { toast } from "./toast";
import { getLang, onLangChange, t, tx } from "../i18n";
import { getLessonLearning } from "../learning/lessons";
import * as allclear from "./allclear";
import type { ClearOptions, Stage } from "../types";
import { cancelStageTimeout, setStageTimeout, type StageTimeout } from "./stage_timers";
import { trackStageComplete } from "./analytics";
import { getStageModes } from "./stage_def";
import { setDialogVisible } from "./modal_visibility";
import { renderCommunityShare } from "./community_share";

type Focus = "restart" | "next";
export type ClearOverlayCloseReason = "dismiss" | "restart" | "next" | "allclear";
let focusedControl: HTMLElement | null = null;
let allclearTimeout: StageTimeout | null = null;
let pendingShowTimeout: StageTimeout | null = null;
let focusBeforeOpen: HTMLElement | null = null;
let completionSlot: Comment | null = null;
/** True when the open result just completed every stage for the first time. */
let nextShowsAllClear = false;
let nextLesson: { currentId: string; nextId: string; number: number } | null = null;
let communityMode: "game" | "lesson" | null = null;

function renderCommunityResult(): void {
  const host = document.getElementById("clear-community");
  if (!host || !communityMode) return;
  const active = document.activeElement as HTMLElement | null;
  const activeControl =
    active && host.contains(active) ? active.dataset.communityControl : undefined;
  renderCommunityShare(host, { mode: communityMode });
  if (activeControl) {
    focusedControl =
      controls().find((control) => control.dataset.communityControl === activeControl) ??
      host.querySelector<HTMLElement>(".community-share-link");
    applyFocus(true);
  }
}

function controls(): HTMLElement[] {
  return [
    ui.restartBtn,
    ui.nextBtn,
    ...ui.clearOverlay.querySelectorAll<HTMLElement>("[data-community-control]"),
  ].filter((control) => !control.matches(":disabled") && !control.closest("[hidden]"));
}

function cancelAllClearTransition(): void {
  if (allclearTimeout === null) return;
  cancelStageTimeout(allclearTimeout);
  allclearTimeout = null;
}

function renderNextLesson(): void {
  document.getElementById("clear-next-lesson")?.remove();
  ui.nextBtn.removeAttribute("aria-describedby");
  if (!nextLesson) return;
  const learning = getLessonLearning(nextLesson.currentId, getLang());
  const target = getLessonLearning(nextLesson.nextId, getLang());
  if (!target || learning?.next?.id !== nextLesson.nextId) return;
  const note = document.createElement("div");
  note.id = "clear-next-lesson";
  note.className = "clear-next-lesson";
  const title = document.createElement("strong");
  title.textContent = `${tx("次に学ぶ", "Learn next")}: L${nextLesson.number} ${target.purpose}`;
  const reason = document.createElement("p");
  reason.textContent = learning.next.reason;
  note.append(title, reason);
  ui.clearStats.append(note);
  ui.nextBtn.setAttribute("aria-describedby", note.id);
}

export function isOpen(): boolean {
  return ui.clearOverlay.classList.contains("show");
}

function applyFocus(moveFocus = false): void {
  for (const control of controls())
    control.classList.toggle("gp-focus", control === focusedControl);
  if (moveFocus) focusedControl?.focus({ preventScroll: true });
}

export function setFocus(target: Focus): void {
  const control = target === "restart" ? ui.restartBtn : ui.nextBtn;
  const changed = focusedControl !== control;
  focusedControl = control;
  applyFocus(true);
  if (changed) sfx.click();
}

export function stepFocus(direction: -1 | 1): void {
  const available = controls();
  const active = document.activeElement as HTMLElement | null;
  const activeIndex = active ? available.indexOf(active) : -1;
  const index = activeIndex >= 0 ? activeIndex : available.indexOf(focusedControl!);
  const next =
    index < 0
      ? direction > 0
        ? 0
        : available.length - 1
      : (index + direction + available.length) % available.length;
  focusedControl = available[next];
  applyFocus(true);
  focusedControl.scrollIntoView?.({ block: "nearest" });
  sfx.click();
}

export function confirmFocus(): void {
  sfx.click();
  const available = controls();
  const active = document.activeElement as HTMLElement | null;
  const target = active && available.includes(active) ? active : (focusedControl ?? ui.nextBtn);
  target.click();
}

export function clearOverlayFocus(): void {
  for (const control of controls()) control.classList.remove("gp-focus");
  focusedControl = null;
}

export function close(reason: ClearOverlayCloseReason = "dismiss"): void {
  if (pendingShowTimeout !== null) {
    cancelStageTimeout(pendingShowTimeout);
    pendingShowTimeout = null;
  }
  const wasOpen = isOpen();
  const restoreFocus = focusBeforeOpen;
  focusBeforeOpen = null;
  if (allclearTimeout !== null) {
    cancelStageTimeout(allclearTimeout);
    allclearTimeout = null;
  }
  ui.clearOverlay.classList.remove("show");
  setDialogVisible(ui.clearOverlay, false);
  completionSlot?.replaceWith(ui.clearOverlay);
  completionSlot = null;
  clearOverlayFocus();
  if (!wasOpen) return;
  // A stage may re-enable its completed results before focus returns to it.
  ui.clearOverlay.dispatchEvent(
    new window.CustomEvent("clear-overlay-close", { detail: { reason } }),
  );
  if (
    reason === "dismiss" &&
    restoreFocus?.isConnected &&
    !restoreFocus.matches(":disabled") &&
    !restoreFocus.closest("[inert], [hidden]")
  ) {
    restoreFocus.focus({ preventScroll: true });
  }
}

interface ShowDeps {
  current: Stage;
  stages: readonly Stage[];
  onRenderSelector: () => void;
}

export function show(
  stars: number,
  statsHtml: string,
  deps: ShowDeps,
  options: ClearOptions = {},
): void {
  if (pendingShowTimeout !== null) {
    cancelStageTimeout(pendingShowTimeout);
    pendingShowTimeout = null;
  }
  // A delayed result must not take input away from a higher, still-visible
  // dialog. Keep its completed score until that UI closes, without saving it
  // repeatedly. Stage changes, resets and close() cancel this pending result.
  if (
    !ui.mochiPanel.hidden ||
    document.querySelector(
      "#intro-screen.show, #lesson-modal.show, #help-modal.show, " +
        "#allclear-screen.show, body.stage-menu-open",
    )
  ) {
    const resultOptions = { ...options };
    pendingShowTimeout = setStageTimeout(() => {
      pendingShowTimeout = null;
      show(stars, statsHtml, deps, resultOptions);
    }, 100);
    return;
  }
  const record = options.record ?? true;
  if (allclearTimeout !== null) {
    cancelStageTimeout(allclearTimeout);
    allclearTimeout = null;
  }
  if (!isOpen()) {
    const active = document.activeElement;
    focusBeforeOpen = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  trackStageComplete(deps.current.id, stars);

  // A result's display wording, language and formatting must not change its record.
  const time = options.timeSeconds ?? 0;
  const hasTime = Number.isFinite(time) && time > 0;

  // Render stars
  ui.stars.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const span = document.createElement("span");
    span.className = i < stars ? "star on" : "star";
    span.textContent = "★";
    span.style.animationDelay = `${i * 0.18}s`;
    ui.stars.appendChild(span);
  }

  // Persist time / best ghost. Unrecorded results (local 2P matches) must not
  // overwrite the single-player best time or replace the best ghost.
  const { isBest } = record && hasTime ? saveTime(deps.current.id, time) : { isBest: false };
  if (isBest && getCurrentRecordingLength() > 0) {
    saveCurrentAsBest(deps.current.id);
  }

  // Build the stats panel. The single-player leaderboard is unrelated to an
  // unrecorded match, so it is only shown for recorded results.
  const top = record ? getTopTimes(deps.current.id, 5) : [];
  let html = statsHtml;
  if (isBest) {
    html = `<div class="new-record">★ ${t("ui.toast.newrecord")} ★</div>` + html;
  }
  if (top.length > 0) {
    html += `<div class="rankings">
      <h4>BEST TIMES</h4>
      ${top
        .map(
          (tt, i) => `
        <div class="row ${Math.abs(tt - time) < 0.001 ? "current" : ""}">
          <span class="rk">#${i + 1}</span>
          <span>${tt.toFixed(2)} s</span>
        </div>`,
        )
        .join("")}
    </div>`;
  }
  ui.clearStats.innerHTML = html;
  ui.clearStats.scrollTop = 0;
  // Results can be taller than the game canvas, especially with rankings or
  // mobile layouts. Escape its clipping/transform without disturbing a lab's
  // existing body-level completion lifecycle.
  if (ui.clearOverlay.parentElement !== document.body) {
    completionSlot = document.createComment("clear-overlay-slot");
    ui.clearOverlay.before(completionSlot);
    document.body.append(ui.clearOverlay);
  }
  setDialogVisible(ui.clearOverlay, true);
  ui.clearOverlay.classList.add("show");

  // Star progress
  const isEveryStageCleared = () => {
    const progress = loadProgress();
    return deps.stages.every((stage) => (progress[stage.id]?.stars ?? 0) > 0);
  };
  const wasAllDone = isEveryStageCleared();
  const prevStars = loadProgress()[deps.current.id]?.stars ?? 0;
  const isNewStarBest = record && stars > prevStars;
  if (record) saveProgress(deps.current.id, stars);
  // Celebrate only the clear that completes the set for the first time.
  // Replaying any stage after 100% must still lead to the next stage.
  const completedAllNow = record && !wasAllDone && isEveryStageCleared();
  nextShowsAllClear = completedAllNow;
  const modes = getStageModes();
  const mode = modes.get(deps.current.id);
  communityMode = mode === "lesson" ? "lesson" : "game";
  renderCommunityResult();
  const modeStages = deps.stages.filter((stage) => modes.get(stage.id) === mode);
  const isModeEnd = mode !== undefined && modeStages.at(-1)?.id === deps.current.id;
  const currentIndex = modeStages.findIndex((stage) => stage.id === deps.current.id);
  const next = modeStages[currentIndex + 1];
  nextLesson =
    mode === "lesson" && !completedAllNow && next
      ? { currentId: deps.current.id, nextId: next.id, number: currentIndex + 2 }
      : null;
  renderNextLesson();
  const [nextJa, nextEn] = completedAllNow
    ? ["全クリアを見る", "View all clear"]
    : isModeEnd
      ? mode === "lesson"
        ? ["レッスン一覧へ", "Lesson list"]
        : ["ゲーム一覧へ", "Game list"]
      : ["次へ →", "Next →"];
  ui.nextBtn.innerHTML = `<span class="i18n-ja">${nextJa}</span><span class="i18n-en">${nextEn}</span>`;
  focusedControl = ui.nextBtn;
  applyFocus(true);
  shake();
  deps.onRenderSelector();
  spawnConfetti(stars === 3 ? 90 : 50);

  if (isNewStarBest) {
    toast(
      stars === 3 ? t("ui.toast.perfect") : t("ui.toast.starsupd"),
      `${deps.current.name}: ${stars}★`,
    );
  } else if (isBest) {
    toast(t("ui.toast.newrecord"), `${time.toFixed(2)}s`);
  }

  // If this clear completed every stage, transition to the all-clear screen.
  if (completedAllNow) {
    allclearTimeout = setStageTimeout(() => {
      allclearTimeout = null;
      if (!isOpen()) return;
      close("allclear");
      allclear.show(deps.stages);
      ui.allclearRestart.focus({ preventScroll: true });
    }, 2400);
  }
}

interface WireDeps {
  onRestart: () => void;
  onNext: () => void;
  showAllClear: () => void;
}

export function setupClearOverlay(deps: WireDeps): void {
  onLangChange(() => {
    if (!isOpen()) return;
    renderNextLesson();
    renderCommunityResult();
  });
  ui.clearOverlay.setAttribute("role", "dialog");
  ui.clearOverlay.setAttribute("aria-modal", "true");
  const title = ui.clearOverlay.querySelector<HTMLElement>(".card-title");
  if (title) {
    if (!title.id) title.id = "clear-overlay-title";
    ui.clearOverlay.setAttribute("aria-labelledby", title.id);
  }
  setDialogVisible(ui.clearOverlay, isOpen());
  ui.clearOverlay.addEventListener("focusin", (event) => {
    if (!isOpen()) return;
    const target = event.target as HTMLElement;
    if (!controls().includes(target)) return;
    focusedControl = target;
    applyFocus();
    if (target.closest("#clear-community")) cancelAllClearTransition();
  });
  for (const eventName of ["pointerdown", "click"] as const) {
    ui.clearOverlay.addEventListener(eventName, (event) => {
      if ((event.target as HTMLElement)?.closest("#clear-community")) cancelAllClearTransition();
    });
  }
  ui.clearOverlay.addEventListener("keydown", (event) => {
    if (!isOpen()) return;
    const scrollKeys = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"];
    if (scrollKeys.includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const amount = event.key.startsWith("Page")
        ? Math.max(40, ui.clearStats.clientHeight * 0.8)
        : 40;
      if (event.key === "Home") ui.clearStats.scrollTop = 0;
      else if (event.key === "End") ui.clearStats.scrollTop = ui.clearStats.scrollHeight;
      else ui.clearStats.scrollTop += event.key.endsWith("Up") ? -amount : amount;
      return;
    }
    if (event.key !== "Tab") return;
    event.preventDefault();
    event.stopPropagation();
    stepFocus(event.shiftKey ? -1 : 1);
  });
  ui.restartBtn.addEventListener("click", () => {
    sfx.click();
    close("restart");
    deps.onRestart();
  });
  ui.nextBtn.addEventListener("click", () => {
    sfx.click();
    const showAllClear = nextShowsAllClear;
    close("next");
    if (showAllClear) {
      deps.showAllClear();
      ui.allclearRestart.focus({ preventScroll: true });
      return;
    }
    deps.onNext();
  });
}
