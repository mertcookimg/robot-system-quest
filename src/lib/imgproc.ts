// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Pure-JS image processing utilities, shared by image_processing and
// edge_detection. OpenCV-style API: toGray / gaussianBlur / cannyEdges /
// dilate1 / f1Score.

/** Interactive lessons use small images; cap the kernel work per frame. */
export const GAUSSIAN_SIGMA_MAX = 5;

export function toGray(rgba: Uint8ClampedArray, _w: number, _h: number): Uint8ClampedArray {
  const g = new Uint8ClampedArray(rgba.length / 4);
  writeGray(rgba, g);
  return g;
}

function writeGray(rgba: Uint8ClampedArray, g: Uint8ClampedArray) {
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    g[j] = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) | 0;
  }
}

function boundedSigma(sigma: number): number {
  if (!Number.isFinite(sigma)) throw new RangeError("Gaussian sigma must be finite");
  return sigma <= 0.05 ? 0 : Math.min(GAUSSIAN_SIGMA_MAX, sigma);
}

const kernelRadius = (sigma: number) => Math.max(1, Math.ceil(sigma * 2.5));

function gaussianKernel1D(sigma: number): Float32Array {
  const r = kernelRadius(sigma);
  const k = new Float32Array(r * 2 + 1);
  const s2 = 2 * sigma * sigma;
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / s2);
    k[i + r] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}

export function gaussianBlur(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  sigma: number,
): Uint8ClampedArray {
  sigma = boundedSigma(sigma);
  if (!sigma) return new Uint8ClampedArray(src);
  const out = new Uint8ClampedArray(w * h);
  createBlur(w, h)(src, out, sigma);
  return out;
}

function createBlur(w: number, h: number) {
  const tmp = new Float32Array(w * h);
  const row = new Float32Array(Math.max(w, h) + 2 * kernelRadius(GAUSSIAN_SIGMA_MAX));
  let lastSigma = 0;
  let kernel: Float32Array;
  return (src: Uint8ClampedArray, out: Uint8ClampedArray, sigma: number) => {
    if (sigma !== lastSigma) {
      kernel = gaussianKernel1D(sigma);
      lastSigma = sigma;
    }
    blurRowsTransposed(src, tmp, w, h, kernel, row);
    blurRowsTransposed(tmp, out, h, w, kernel, row);
  };
}

// Pad each row once to avoid clamping every sample. Transposing the output
// makes the second pass read contiguous rows and restores the original layout.
function blurRowsTransposed(
  src: Uint8ClampedArray | Float32Array,
  out: Uint8ClampedArray | Float32Array,
  w: number,
  h: number,
  k: Float32Array,
  row: Float32Array,
) {
  const r = (k.length - 1) >> 1;
  for (let y = 0; y < h; y++) {
    const offset = y * w;
    for (let i = 0; i < r; i++) {
      row[i] = src[offset];
      row[r + w + i] = src[offset + w - 1];
    }
    for (let x = 0; x < w; x++) row[r + x] = src[offset + x];
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let i = 0; i < k.length; i++) sum += row[x + i] * k[i];
      out[x * h + y] = sum;
    }
  }
}

// Simplified Canny: Sobel + double threshold + light hysteresis (no NMS).
export function cannyEdges(
  gray: Uint8ClampedArray,
  w: number,
  h: number,
  low: number,
  high: number,
): Uint8Array {
  const out = new Uint8Array(w * h);
  writeEdges(gray, w, h, low, high, out);
  return out;
}

function writeEdges(
  gray: Uint8ClampedArray,
  w: number,
  h: number,
  low: number,
  high: number,
  out: Uint8Array,
) {
  // Border gradients are zero and never promoted by hysteresis.
  out.fill(high <= 0 ? 2 : 0);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = gray[i - w - 1],
        b = gray[i - w],
        c = gray[i - w + 1];
      const d = gray[i - 1],
        e = gray[i + 1];
      const f = gray[i + w - 1],
        gg = gray[i + w],
        hh = gray[i + w + 1];
      const gx = -a + c - 2 * d + 2 * e - f + hh;
      const gy = -a - 2 * b - c + f + 2 * gg + hh;
      // 8-bit Sobel components fit in ±1020. Keep Float32 rounding at
      // threshold boundaries without materializing a magnitude image.
      const magnitude = Math.fround(Math.sqrt(gx * gx + gy * gy));
      out[i] = magnitude >= high ? 2 : magnitude >= low ? 1 : 0;
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (out[i] !== 1) continue;
        if (
          out[i - w - 1] === 2 ||
          out[i - w] === 2 ||
          out[i - w + 1] === 2 ||
          out[i - 1] === 2 ||
          out[i + 1] === 2 ||
          out[i + w - 1] === 2 ||
          out[i + w] === 2 ||
          out[i + w + 1] === 2
        )
          out[i] = 2;
      }
    }
  }
  for (let i = 0; i < w * h; i++) out[i] = out[i] === 2 ? 255 : 0;
}

/** One fixed-size camera stream. Results are overwritten by the next run. */
export function createEdgePipeline(w: number, h: number) {
  const gray = new Uint8ClampedArray(w * h);
  const detected = new Uint8Array(w * h);
  const result = { gray, detected };
  const blur = createBlur(w, h);
  return {
    run(rgba: Uint8ClampedArray, sigma: number, low: number, high: number) {
      if (rgba.length !== w * h * 4) throw new RangeError("Unexpected RGBA frame size");
      sigma = boundedSigma(sigma);
      writeGray(rgba, gray);
      if (sigma) blur(gray, gray, sigma);
      writeEdges(gray, w, h, low, high, detected);
      return result;
    },
  };
}

export function dilate1(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i]) {
        out[i] = 255;
        continue;
      }
      const yu = Math.max(0, y - 1),
        yd = Math.min(h - 1, y + 1);
      const xl = Math.max(0, x - 1),
        xr = Math.min(w - 1, x + 1);
      if (mask[yu * w + x] || mask[yd * w + x] || mask[y * w + xl] || mask[y * w + xr])
        out[i] = 255;
    }
  }
  return out;
}

/**
 * Edge F1 score with a 1-pixel (4-neighbour) matching tolerance.
 *
 *   precision = |detected ∩ dilate(truth)| / |detected|
 *   recall    = |truth ∩ dilate(detected)| / |truth|
 *
 * Every detected pixel counts toward precision and every truth pixel toward
 * recall, so an edge found one pixel away from the target still matches.
 */
export function f1Score(detected: Uint8Array, truth: Uint8Array, w: number, h: number): number {
  if (detected.length === 0 || truth.length === 0) return 0;
  const dDil = dilate1(detected, w, h);
  const tDil = dilate1(truth, w, h);
  let detectedCount = 0,
    detectedMatched = 0,
    truthCount = 0,
    truthMatched = 0;
  for (let i = 0; i < detected.length; i++) {
    if (detected[i] > 0) {
      detectedCount++;
      if (tDil[i] > 0) detectedMatched++;
    }
    if (truth[i] > 0) {
      truthCount++;
      if (dDil[i] > 0) truthMatched++;
    }
  }
  if (detectedCount === 0 || truthCount === 0) return 0;
  const precision = detectedMatched / detectedCount;
  const recall = truthMatched / truthCount;
  return precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
}
