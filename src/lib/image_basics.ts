// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { gaussianBlur, toGray } from "./imgproc";

/** A fixed input keeps changes in the filter separate from changes in the scene. */
export function createImageBasicsModel(color: Uint8ClampedArray, width: number, height: number) {
  const source = new Uint8ClampedArray(color);
  const gray = toGray(source, width, height);
  let seed = 2026;
  const noisy = Uint8ClampedArray.from(gray, (value) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return value + (seed / 4294967296 - 0.5) * 76;
  });
  return {
    color: source,
    gray,
    noisy,
    smooth(strength: number) {
      const sigma = Number.isFinite(strength) ? Math.max(0, Math.min(3, strength)) : 0;
      return gaussianBlur(noisy, width, height, sigma);
    },
  };
}
