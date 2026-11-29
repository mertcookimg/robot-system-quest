// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Help modal: triggered by toggle button, "?" key, or pad B/Esc to close.

import { sfx } from "./audio";
import { ui } from "./dom";
import { releaseStageInputs } from "./input_reset";
import { onLangChange, t, tx } from "../i18n";
import { setDialogVisible } from "./modal_visibility";
import { currentLearningHint, focusLearningSupport } from "../learning/support";

let previousFocus: HTMLElement | null = null;

export function isOpen(): boolean {
  return ui.helpModal.classList.contains("show");
}

export function open(): void {
  if (!isOpen()) previousFocus = document.activeElement as HTMLElement | null;
  releaseStageInputs();
  ui.helpModal.classList.add("show");
  setDialogVisible(ui.helpModal, true);
  const learning = document.getElementById("help-learning");
  if (learning) learning.hidden = ui.lessonBrief.hidden;
  const hint = document.getElementById("help-learning-hint");
  if (hint) hint.textContent = currentLearningHint();
  (learning && !learning.hidden
    ? document.getElementById("help-learning-open")!
    : ui.helpClose
  ).focus({ preventScroll: true });
  const card = ui.helpModal.querySelector<HTMLElement>(".help-card");
  if (card) card.scrollTop = 0;
}

export function helpControls(): HTMLElement[] {
  return Array.from(ui.helpModal.querySelectorAll<HTMLElement>("button")).filter(
    (el) => !el.closest("[hidden]"),
  );
}

export function close(): void {
  const wasOpen = isOpen();
  ui.helpModal.classList.remove("show");
  setDialogVisible(ui.helpModal, false);
  if (wasOpen) {
    const target =
      previousFocus?.isConnected &&
      !previousFocus.matches(":disabled") &&
      !previousFocus.closest("[hidden], [inert]")
        ? previousFocus
        : ui.helpToggle;
    target.focus({ preventScroll: true });
  }
  previousFocus = null;
}

export function setupHelp(): void {
  ui.helpModal.setAttribute("role", "dialog");
  ui.helpModal.setAttribute("aria-modal", "true");
  const title = ui.helpModal.querySelector("h2");
  const learning = document.createElement("section");
  learning.id = "help-learning";
  learning.className = "lesson-help-entry";
  learning.hidden = true;
  const hint = document.createElement("p");
  hint.id = "help-learning-hint";
  const button = document.createElement("button");
  button.id = "help-learning-open";
  button.type = "button";
  button.addEventListener("click", () => {
    close();
    focusLearningSupport();
  });
  learning.append(hint, button);
  title?.after(learning);
  if (title) {
    title.id = "help-title";
    ui.helpModal.setAttribute("aria-labelledby", title.id);
  }
  const renderLanguage = (): void => {
    if (title) title.textContent = t("ui.help.title");
    ui.helpClose.textContent = t("ui.help.close");
    button.textContent = tx(
      "このLessonの説明・用語・確認へ",
      "Open lesson help, terms and self-check",
    );
    if (isOpen()) hint.textContent = currentLearningHint();
  };
  renderLanguage();
  onLangChange(renderLanguage);
  setDialogVisible(ui.helpModal, isOpen());
  ui.helpModal.addEventListener("keydown", (event) => {
    if (!isOpen()) return;
    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      const controls = helpControls();
      const index = controls.indexOf(document.activeElement as HTMLElement);
      controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
    }
  });
  ui.helpToggle.addEventListener("click", () => {
    open();
    sfx.click();
  });
  ui.helpClose.addEventListener("click", () => {
    close();
    sfx.click();
  });
  ui.helpModal.addEventListener("click", (e) => {
    if (e.target === ui.helpModal) close();
  });
}
