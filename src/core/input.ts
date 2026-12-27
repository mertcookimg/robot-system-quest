// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Input merge layer: keyboard + gamepad both write into separate sets, and
// the public `keys` set is their union. The split prevents one device from
// "releasing" a key that the other still holds (e.g. keyboard W held while a
// gamepad poll arrives that doesn't see the dpad pressed).

import { createHeldKeys } from "../lib/touch_keys";

const sources = createHeldKeys();
const kbKeys = new Set<string>();
const padKeys = new Set<string>();
const merged = new Set<string>();

export function getKeys(): ReadonlySet<string> {
  return merged;
}

/** Navigation and driving both need to know whether another device still
 * owns a released key. Clear this state together with the drive keys. */
export function updateKeySource(event: KeyboardEvent, key: string): boolean {
  sources.update(event, key);
  return sources.has(key);
}

export function setKbKey(key: string, held: boolean): void {
  if (held) kbKeys.add(key);
  else kbKeys.delete(key);
}

export function setPadKey(key: string, held: boolean): void {
  if (held) padKeys.add(key);
  else padKeys.delete(key);
}

export function clearKb(): void {
  sources.clear();
  kbKeys.clear();
}

export function clearPad(): void {
  padKeys.clear();
}

export function clearAll(): void {
  clearKb();
  clearPad();
}

/** Recompute the public `keys` view. Must be called once per frame. */
export function syncKeys(): void {
  merged.clear();
  kbKeys.forEach((k) => merged.add(k));
  padKeys.forEach((k) => merged.add(k));
}
