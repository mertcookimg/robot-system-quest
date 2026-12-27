// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// DOM shortcuts are case-sensitive. The simulation normalizes held keys.
function arrow(key: string, symbol: string) {
  return { key, symbol, held: key.toLowerCase() };
}

export const JOINT_KEYS = [
  { x: 195, plus: arrow("ArrowLeft", "←"), minus: arrow("ArrowRight", "→") },
  { x: 605, plus: arrow("ArrowUp", "↑"), minus: arrow("ArrowDown", "↓") },
] as const;

export function jointDirection(keys: ReadonlySet<string>, joint: (typeof JOINT_KEYS)[number]) {
  return Number(keys.has(joint.plus.held)) - Number(keys.has(joint.minus.held));
}

export function jointKeyAt(x: number, y: number) {
  if (y < 101 || y > 169) return;
  for (const joint of JOINT_KEYS) {
    if (Math.abs(x - (joint.x - 75)) <= 69) return joint.plus.key;
    if (Math.abs(x - (joint.x + 75)) <= 69) return joint.minus.key;
  }
}
