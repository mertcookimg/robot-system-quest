// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Digital directions for the standard gamepad layout. Menu navigation uses
 * a 0.4 dead zone. Driving has a separate, slightly more sensitive threshold. */
export function padDirections(pad: Gamepad, deadZone = 0.4, axes = pad.axes) {
  const x = axes[0] ?? 0;
  const y = axes[1] ?? 0;
  return {
    up: !!pad.buttons[12]?.pressed || y < -deadZone,
    down: !!pad.buttons[13]?.pressed || y > deadZone,
    left: !!pad.buttons[14]?.pressed || x < -deadZone,
    right: !!pad.buttons[15]?.pressed || x > deadZone,
  };
}

/** A Gamepad can be a live browser object. Copy the pressed flags before
 * dispatch so a callback that changes screens cannot replay a held button. */
export function sampleButtons(pad: Gamepad, previous: readonly boolean[]) {
  const held = pad.buttons.map((button) => button.pressed);
  const edge = (index: number): boolean => !!held[index] && !previous[index];
  return { held, edge };
}

export const PAD_DIRECTIONS = ["up", "down", "left", "right"] as const;
type Direction = (typeof PAD_DIRECTIONS)[number];

interface RepeatTiming {
  delayMs: number;
  intervalMs: number;
  fastAfter: number;
  fastIntervalMs: number;
}

/** Each editor owns its own button edges and directional repeat timers.
 * A consumed direction stays silent until release, even after a long delay. */
export function makePanelInput(timing: RepeatTiming) {
  let previous: boolean[] = [];
  const repeats = new Map<Direction, { last: number; count: number }>();

  // Return the press number when a step is due. 1 is the original press.
  function step(key: Direction, held: boolean, now: number): number {
    if (!held) {
      repeats.delete(key);
      return 0;
    }
    const state = repeats.get(key);
    if (!state) {
      repeats.set(key, { last: now, count: 1 });
      return 1;
    }
    if (state.count === 0) return 0;
    const interval = state.count >= timing.fastAfter ? timing.fastIntervalMs : timing.intervalMs;
    const wait = state.count === 1 ? timing.delayMs : interval;
    if (now - state.last < wait) return 0;
    state.last = now;
    return ++state.count;
  }

  function pause() {
    for (const state of repeats.values()) state.count = 0;
  }

  return {
    pause,
    consume(pad: Gamepad | null) {
      previous = pad?.buttons.map((button) => button.pressed) ?? [];
      repeats.clear();
      if (!pad) return;
      const held = padDirections(pad);
      for (const key of PAD_DIRECTIONS) {
        if (held[key]) repeats.set(key, { last: 0, count: 0 });
      }
    },
    consumeConfirm() {
      previous[0] = true;
    },
    poll(pad: Gamepad, now = performance.now()) {
      const buttons = sampleButtons(pad, previous);
      previous = buttons.held;
      const held = padDirections(pad);
      const steps = {
        up: step("up", held.up, now),
        down: step("down", held.down, now),
        left: step("left", held.left, now),
        right: step("right", held.right, now),
      };
      return { ...buttons, steps };
    },
  };
}
