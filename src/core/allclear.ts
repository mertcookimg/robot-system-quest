// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// "All stages cleared" screen. Shows total stars and lets the player loop
// back to stage 1.

import { sfx } from "./audio";
import { ui } from "./dom";
import { spawnConfetti } from "./ambient";
import { loadProgress, totalStars } from "./progress";
import { t, getLang, onLangChange } from "../i18n";
import type { Stage } from "../types";
import { setDialogVisible, restoreDialogFocus } from "./modal_visibility";
import { renderCommunityShare } from "./community_share";

let previousFocus: HTMLElement | null = null;
let focusedControl: HTMLElement | null = null;

function controls(): HTMLElement[] {
  return [
    ui.allclearRestart,
    ...ui.allclearScreen.querySelectorAll<HTMLElement>("[data-community-control]"),
  ].filter((control) => !control.matches(":disabled") && !control.closest("[hidden]"));
}

function applyFocus(): void {
  for (const control of controls())
    control.classList.toggle("gp-focus", control === focusedControl);
}

function renderCommunityResult(): void {
  const host = document.getElementById("allclear-community");
  if (!host) return;
  const active = document.activeElement as HTMLElement | null;
  const activeControl =
    active && host.contains(active) ? active.dataset.communityControl : undefined;
  renderCommunityShare(host, { mode: "allclear" });
  if (activeControl) {
    focusedControl =
      controls().find((control) => control.dataset.communityControl === activeControl) ??
      host.querySelector<HTMLElement>(".community-share-link");
    applyFocus();
    focusedControl?.focus({ preventScroll: true });
  }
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
  applyFocus();
  focusedControl.focus({ preventScroll: true });
  focusedControl.scrollIntoView?.({ block: "nearest" });
  sfx.click();
}

export function confirmFocus(): void {
  const available = controls();
  const active = document.activeElement as HTMLElement | null;
  const target =
    active && available.includes(active) ? active : (focusedControl ?? ui.allclearRestart);
  target.click();
}

export function isOpen(): boolean {
  return ui.allclearScreen.classList.contains("show");
}

export function show(stages: readonly Stage[]): void {
  if (!isOpen()) previousFocus = document.activeElement as HTMLElement | null;
  const p = loadProgress();
  const max = stages.length * 3;
  ui.allclearStars.innerHTML = stages
    .map((s) => {
      const ss = p[s.id]?.stars ?? 0;
      return `<div class="stage-result">
        <h4>${s.name}</h4>
        <div class="ss">${[0, 1, 2].map((i) => `<span class="${i < ss ? "on" : ""}">★</span>`).join("")}</div>
      </div>`;
    })
    .join("");
  ui.allclearStars.scrollTop = 0;
  const total = totalStars(stages.map((s) => s.id));
  const starsLabel = getLang() === "ja" ? "スター" : "stars";
  ui.allclearStats.innerHTML =
    `<b>${total} / ${max}</b> ${starsLabel}` +
    (total === max ? "  ・ " + t("ui.toast.perfect") : "");
  renderCommunityResult();
  ui.allclearScreen.classList.add("show");
  setDialogVisible(ui.allclearScreen, true);
  focusedControl = ui.allclearRestart;
  applyFocus();
  ui.allclearRestart.focus({ preventScroll: true });
  sfx.victory();
  spawnConfetti(220);
}

export function hide(): void {
  ui.allclearScreen.classList.remove("show");
  setDialogVisible(ui.allclearScreen, false);
  focusedControl = null;
  applyFocus();
  restoreDialogFocus(previousFocus);
  previousFocus = null;
}

export function setupAllClear(onRestart: () => void): void {
  onLangChange(() => {
    if (isOpen()) renderCommunityResult();
  });
  ui.allclearScreen.setAttribute("role", "dialog");
  ui.allclearScreen.setAttribute("aria-modal", "true");
  ui.allclearScreen.setAttribute("aria-labelledby", "allclear-title");
  setDialogVisible(ui.allclearScreen, isOpen());
  ui.allclearScreen.addEventListener("focusin", (event) => {
    if (!isOpen()) return;
    const target = event.target as HTMLElement;
    if (!controls().includes(target)) return;
    focusedControl = target;
    applyFocus();
  });
  ui.allclearScreen.addEventListener("keydown", (event) => {
    if (isOpen() && event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      stepFocus(event.shiftKey ? -1 : 1);
      return;
    }
    if (
      !isOpen() ||
      !["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const results = ui.allclearStars;
    const amount = event.key.startsWith("Page") ? Math.max(40, results.clientHeight * 0.8) : 40;
    if (event.key === "Home") results.scrollTop = 0;
    else if (event.key === "End") results.scrollTop = results.scrollHeight;
    else results.scrollTop += event.key.endsWith("Up") ? -amount : amount;
  });
  ui.allclearRestart.addEventListener("click", () => {
    if (!isOpen()) return;
    sfx.click();
    hide();
    onRestart();
  });
}
