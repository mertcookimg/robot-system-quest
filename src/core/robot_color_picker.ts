// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onLangChange, tx } from "../i18n";
import { drawRobotBody } from "../lib/draw";
import { ui } from "./dom";
import { releaseStageInputs } from "./input_reset";
import {
  DEFAULT_ROBOT_COLOR,
  getRobotColor,
  restoreRobotColor,
  setRobotColor,
} from "./robot_color";
import { StorageKeys } from "./storage";

const colors = [
  [DEFAULT_ROBOT_COLOR, "白（初期色）", "Cream (default)"],
  ["#f7a6b5", "さくら", "Pink"],
  ["#f6ca75", "たんぽぽ", "Yellow"],
  ["#92d9bc", "ミント", "Mint"],
  ["#94c6ed", "そら", "Sky"],
  ["#bfafe5", "ライラック", "Lilac"],
];

function makePalette(group: HTMLElement, apply: (color: string) => void) {
  const swatches = group.querySelector(".mochi-swatches")!;
  const custom = group.querySelector<HTMLInputElement>('input[type="color"]')!;
  const preview = group.querySelector("canvas")!.getContext("2d");

  const choices = colors.map(([value, ja, en]) => {
    const input = document.createElement("input");
    input.type = "radio";
    // Home and the header each need their own native radio group.
    input.name = group.id === "mochi-colors" ? "mochi-color" : "mochi-stage-color";
    input.value = value;
    input.style.setProperty("--paint", value);
    input.addEventListener("change", () => apply(value));
    swatches.append(input);
    return { input, ja, en };
  });
  custom.addEventListener("input", () => apply(custom.value));

  function translate(): void {
    for (const { input, ja, en } of choices) {
      input.title = tx(ja, en);
      input.setAttribute("aria-label", input.title);
    }
    custom.title = tx("好きな色を選ぶ", "Choose a custom color");
    custom.setAttribute("aria-label", custom.title);
  }
  translate();
  onLangChange(translate);

  return function refresh(color: string): void {
    const selected = choices.findIndex(({ input }) => input.value === color);
    choices.forEach(({ input }, i) => {
      input.checked = i === selected;
      input.tabIndex = i === Math.max(0, selected) ? 0 : -1;
    });
    if (custom.value !== color) custom.value = color;
    group.classList.toggle("custom-selected", selected < 0);
    group.style.setProperty("--paint", color);
    if (preview) {
      preview.clearRect(0, 0, 64, 64);
      preview.save();
      preview.translate(32, 32);
      preview.scale(2, 2);
      drawRobotBody(preview, 0, 0, color);
      preview.restore();
    }
  };
}

export function setupRobotColorPicker(refreshIntro?: () => void): void {
  const header = document.getElementById("mochi-picker")!;
  const home = document.getElementById("mochi-colors")!;
  const { mochiToggle: toggle, mochiPanel: panel } = ui;
  const palettes = [makePalette(home, apply), makePalette(header, apply)];

  function refresh(): void {
    for (const render of palettes) render(getRobotColor());
    refreshIntro?.();
  }
  function apply(color: string): void {
    setRobotColor(color);
    refresh();
  }
  function restore(): void {
    restoreRobotColor();
    refresh();
  }
  restore();
  window.addEventListener("storage", (event) => {
    if (event.key === StorageKeys.robotColor || event.key === null) restore();
  });

  function translate(): void {
    toggle.title = tx("MOCHIの色を変える", "Change MOCHI color");
    toggle.setAttribute("aria-label", toggle.title);
  }
  translate();
  onLangChange(translate);

  function setOpen(open: boolean): void {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      releaseStageInputs();
      panel.querySelector<HTMLInputElement>('input[tabindex="0"]')?.focus({ preventScroll: true });
    }
  }
  toggle.addEventListener("click", () => {
    setOpen(panel.hidden);
    if (panel.hidden) toggle.focus({ preventScroll: true });
  });
  function closeOutside(event: Event): void {
    if (!panel.hidden && !header.contains(event.target as Node)) setOpen(false);
  }
  document.addEventListener("click", closeOutside);
  document.addEventListener("focusin", closeOutside);
}
