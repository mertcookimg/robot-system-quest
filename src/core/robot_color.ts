// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { loadString, saveString, StorageKeys } from "./storage";

export const DEFAULT_ROBOT_COLOR = "#fef3e8";
const hexColor = /^#[0-9a-f]{6}$/i;
let color = DEFAULT_ROBOT_COLOR;

// Canvas draws read memory only, even when browser storage is unavailable.
export function getRobotColor(): string {
  return color;
}

export function restoreRobotColor(): void {
  const saved = loadString(StorageKeys.robotColor);
  color = saved && hexColor.test(saved) ? saved.toLowerCase() : DEFAULT_ROBOT_COLOR;
}

export function setRobotColor(value: string): void {
  if (!hexColor.test(value)) return;
  color = value.toLowerCase();
  saveString(StorageKeys.robotColor, color);
}

const darkDetails = {
  outline: "#2d2540",
  highlight: "#ffffff",
  marker: "#07517f",
  cheek: "#b13762",
  shade: "rgba(45,37,64,0.2)",
};
const lightDetails = {
  outline: "#f4f8ff",
  highlight: "#2d2540",
  marker: "#7dd3fc",
  cheek: "#f7a8c4",
  shade: "rgba(255,255,255,0.24)",
};

/** Keep the face and direction marker visible even if the user picks their colors. */
export function robotDetails(paint: string) {
  const rgb = parseInt(paint.slice(1), 16);
  const r = rgb >> 16;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  const dark = 0.213 * r * r + 0.715 * g * g + 0.072 * b * b < 128 * 128;
  return dark ? lightDetails : darkDetails;
}
