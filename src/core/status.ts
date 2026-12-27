// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { ui } from "./dom";
import { updateText } from "../lib/update_text";

export function setStatus(text: string, color = ""): void {
  updateText(ui.status, text);
  if (ui.status.style.color !== color) ui.status.style.color = color;
}

export function setHud(lines: string[]): void {
  updateText(ui.info, lines.join("\n"));
}

export function setStatusForGamepad(text: string): void {
  setStatus(text);
}
