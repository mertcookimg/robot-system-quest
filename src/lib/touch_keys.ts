// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// The virtual controls use the same keyboard route as physical input. Keep
// the origin on our own events without depending on the browser's isTrusted.
const virtual = new WeakMap<KeyboardEvent, { cancelled: boolean }>();

export function dispatchTouchKey(key: string, down: boolean, cancelled = false): void {
  const event = new KeyboardEvent(down ? "keydown" : "keyup", { key, bubbles: true });
  virtual.set(event, { cancelled });
  window.dispatchEvent(event);
}

export function isCancelledTouchKey(event: KeyboardEvent): boolean {
  return virtual.get(event)?.cancelled ?? false;
}

/** Releasing one device must not release a key still held on the other. */
export function createHeldKeys() {
  const keyboard = new Set<string>();
  const touch = new Set<string>();
  return {
    update(event: KeyboardEvent, key: string) {
      const keys = virtual.has(event) ? touch : keyboard;
      if (event.type === "keydown") keys.add(key);
      else keys.delete(key);
    },
    has(key: string) {
      return keyboard.has(key) || touch.has(key);
    },
    clear() {
      keyboard.clear();
      touch.clear();
    },
  };
}
