// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import {
  cannyEdges,
  createEdgePipeline,
  f1Score,
  gaussianBlur,
  GAUSSIAN_SIGMA_MAX,
  toGray,
} from "../src/lib/imgproc.ts";

const W = 10;
const H = 10;
const EPS = 1e-9;

/** Mask with a vertical line at column x (rows 1..H-2). */
function verticalLine(x: number): Uint8Array {
  const mask = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) mask[y * W + x] = 255;
  return mask;
}

function union(...masks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(W * H);
  for (const mask of masks) for (let i = 0; i < out.length; i++) if (mask[i]) out[i] = 255;
  return out;
}

test("an exact edge scores a perfect F1", () => {
  assert.ok(Math.abs(f1Score(verticalLine(4), verticalLine(4), W, H) - 1) < EPS);
});

test("an edge found one pixel away from the target still matches", () => {
  assert.ok(Math.abs(f1Score(verticalLine(5), verticalLine(4), W, H) - 1) < EPS);
});

test("an edge two pixels away from the target does not match", () => {
  assert.equal(f1Score(verticalLine(6), verticalLine(4), W, H), 0);
});

test("detections far from the target lower precision", () => {
  // Half of the detected pixels are on the target and half are 4 px away:
  // precision = 0.5, recall = 1, F1 = 2/3.
  const detected = union(verticalLine(4), verticalLine(8));
  assert.ok(Math.abs(f1Score(detected, verticalLine(4), W, H) - 2 / 3) < EPS);
});

test("missing target edges lower recall", () => {
  // Only one of two target lines is found: precision = 1, recall = 0.5.
  const truth = union(verticalLine(2), verticalLine(7));
  assert.ok(Math.abs(f1Score(verticalLine(2), truth, W, H) - 2 / 3) < EPS);
});

test("empty detection or empty target scores zero", () => {
  const empty = new Uint8Array(W * H);
  assert.equal(f1Score(empty, verticalLine(4), W, H), 0);
  assert.equal(f1Score(verticalLine(4), empty, W, H), 0);
});

test("Gaussian blur bounds extreme sigma before allocating a kernel", () => {
  const source = new Uint8ClampedArray(W * H);
  source[55] = 255;
  const bounded = gaussianBlur(source, W, H, GAUSSIAN_SIGMA_MAX);
  assert.deepEqual(gaussianBlur(source, W, H, 1000), bounded);
  assert.deepEqual(gaussianBlur(source, W, H, Number.MAX_VALUE), bounded);
  assert.deepEqual(gaussianBlur(source, W, H, -1), source);
  assert.notEqual(gaussianBlur(source, W, H, 0), source);
});

test("Gaussian blur rejects non-finite sigma before constructing a kernel", () => {
  for (const sigma of [NaN, Infinity, -Infinity]) {
    assert.throws(() => gaussianBlur(new Uint8ClampedArray(W * H), W, H, sigma), RangeError);
  }
});

test("camera processing preserves the original pixel values on a non-square frame", () => {
  const rgba = Uint8ClampedArray.from({ length: 5 * 4 * 4 }, (_, i) => (i * 73) % 256);
  const { gray, detected } = createEdgePipeline(5, 4).run(rgba, 0.7, 95, 100);
  assert.deepEqual(
    [...gray],
    [
      92, 103, 128, 149, 161, 155, 131, 132, 123, 132, 153, 153, 157, 131, 137, 110, 134, 157, 161,
      179,
    ],
  );
  const expected = new Uint8Array(20);
  expected[6] = expected[13] = 255;
  assert.deepEqual(detected, expected);
});

test("a camera reuses buffers without retaining stale edges or sigma settings", () => {
  const w = 7,
    h = 12;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const camera = createEdgePipeline(w, h);
  const first = camera.run(rgba, 0, 0, 0);
  const { gray, detected } = first;
  assert.ok(detected.every((value) => value === 255));
  for (const sigma of [1, 1, 0, 0.05, 0.4, 5, 99, -1, 1]) {
    rgba.fill(0);
    rgba.fill(255, 4 * w * 3, 4 * w * 6);
    const next = camera.run(rgba, sigma, 35, 90);
    assert.equal(next, first);
    assert.equal(next.gray, gray);
    assert.equal(next.detected, detected);
    const reference = gaussianBlur(toGray(rgba, w, h), w, h, sigma);
    assert.deepEqual(next.gray, reference);
    assert.deepEqual(next.detected, cannyEdges(reference, w, h, 35, 90));
    rgba.fill(0);
    assert.ok(camera.run(rgba, sigma, 1, 1).detected.every((v) => v === 0));
  }
});

test("invalid camera settings or partial frames do not overwrite the last result", () => {
  const camera = createEdgePipeline(3, 3);
  const frame = new Uint8ClampedArray(36);
  const result = camera.run(frame, 1, 0, 0);
  const previous = structuredClone(result);
  assert.throws(() => camera.run(frame.fill(255), NaN, 20, 55), RangeError);
  assert.throws(() => camera.run(frame.subarray(4), 1, 20, 55), RangeError);
  assert.deepEqual(result, previous);
});

test("Sobel thresholds include equality after Float32 rounding", () => {
  const image = new Uint8ClampedArray(9);
  image[0] = 1; // The center pixel has gx = gy = -1.
  const rounded = Math.fround(Math.SQRT2);
  assert.equal(cannyEdges(image, 3, 3, 1, rounded)[4], 255);
  assert.equal(cannyEdges(image, 3, 3, 1, Math.SQRT2)[4], 0);
});
