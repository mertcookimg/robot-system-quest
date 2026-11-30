// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import sample from "../assets/image-basics/still-life.rgb.json";

// Predecoded RGB keeps every experiment on exactly the same pixels, without
// browser image-loading races or a different source in non-DOM environments.
export const IMAGE_BASICS_WIDTH = sample.width;
export const IMAGE_BASICS_HEIGHT = sample.height;

export function createImageBasicsScene(): { cleanRgba: Uint8ClampedArray } {
  const rgb = atob(sample.rgb);
  const cleanRgba = new Uint8ClampedArray(sample.width * sample.height * 4);
  for (let i = 0; i < sample.width * sample.height; i++) {
    cleanRgba[i * 4] = rgb.charCodeAt(i * 3);
    cleanRgba[i * 4 + 1] = rgb.charCodeAt(i * 3 + 1);
    cleanRgba[i * 4 + 2] = rgb.charCodeAt(i * 3 + 2);
    cleanRgba[i * 4 + 3] = 255;
  }
  return { cleanRgba };
}
