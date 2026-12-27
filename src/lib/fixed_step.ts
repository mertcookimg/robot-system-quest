// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Keep fractional ticks between render frames. Reset this clock on each retry. */
export function fixedStep(tick: (seconds: number) => void, hz = 60) {
  if (!Number.isFinite(hz) || hz <= 0) throw new RangeError("Invalid simulation frequency");
  let pending = 0;
  return {
    update(dt: number) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      pending += dt * hz;
      // A nominal 30 Hz frame can otherwise fall just short of two ticks.
      while (pending >= 1 - 1e-9) {
        pending -= 1;
        tick(1 / hz);
      }
    },
    reset() {
      pending = 0;
    },
  };
}
