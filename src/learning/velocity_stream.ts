// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Slow enough to follow a single command in L1, L2 and the Guide.
// The game applies the command immediately. Transit is a visual cue only.
export const COMMAND_PERIOD = 0.5;
export const COMMAND_TRANSIT = 0.38;

export function commandProgress(age: number): number | undefined {
  return age >= 0 && age < COMMAND_TRANSIT ? age / COMMAND_TRANSIT : undefined;
}

// Ease the dot in and out near the ports without changing the message clock.
export function packetOpacity(progress: number): number {
  const t = Math.max(0, Math.min(1, 4 * progress, 4 * (1 - progress)));
  return 0.8 * t * t * (3 - 2 * t);
}
