// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { isStageInteractionBlocked } from "./input_guard";

// Stage-local button edges must not replay a press already handled by a dialog.
// Keep the mask until release, including across stage initialization and Retry.
const consumed = new Map<number, { id: string; buttons: Set<number> }>();

/** Gamepads are optional. A browser may expose the API but deny access,
 * so keep the simulation and keyboard controls available in either case. */
export function readRawGamepads(): (Gamepad | null)[] {
  try {
    return navigator.getGamepads?.() ?? [];
  } catch {
    return [];
  }
}

export function primaryGamepad(pads = readRawGamepads()): Gamepad | null {
  for (const pad of pads) if (pad && pad.connected !== false) return pad;
  return null;
}

function clearReleasedButtons(pads: (Gamepad | null)[]): void {
  for (const [index, entry] of consumed) {
    const pad = pads.find((candidate) => candidate?.index === index);
    if (!pad || !pad.connected || pad.id !== entry.id) {
      consumed.delete(index);
      continue;
    }
    for (const button of entry.buttons) {
      const state = pad.buttons[button];
      if (!state || (!state.pressed && state.value === 0)) entry.buttons.delete(button);
    }
    if (entry.buttons.size === 0) consumed.delete(index);
  }
}

/** Called by the shell whenever UI or another window owns stage input. */
export function consumeStageGamepadButtons(pads = readRawGamepads()): void {
  clearReleasedButtons(pads);
  for (const pad of pads) {
    if (!pad?.connected) continue;
    const buttons = consumed.get(pad.index)?.buttons ?? new Set<number>();
    pad.buttons.forEach((button, index) => {
      if (button.pressed || button.value > 0) buttons.add(index);
    });
    if (buttons.size) consumed.set(pad.index, { id: pad.id, buttons });
  }
}

/** Keep controller metadata while UI captures input and consume held UI buttons. */
export function readStageGamepads(): (Gamepad | null)[] {
  const blocked = isStageInteractionBlocked();
  const pads = readRawGamepads();
  clearReleasedButtons(pads);
  return pads.map((pad) => {
    if (!pad) return null;
    const entry = consumed.get(pad.index);
    if (!blocked && !entry) return pad;
    return {
      ...pad,
      id: pad.id,
      index: pad.index,
      connected: pad.connected,
      mapping: pad.mapping,
      timestamp: pad.timestamp,
      axes: blocked ? pad.axes.map(() => 0) : pad.axes,
      vibrationActuator: pad.vibrationActuator,
      buttons: pad.buttons.map((button, index) =>
        blocked || entry?.buttons.has(index)
          ? { pressed: false, touched: false, value: 0 }
          : button,
      ),
    };
  });
}
