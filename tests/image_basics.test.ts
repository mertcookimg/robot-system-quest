// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { createImageBasicsModel } from "../src/lib/image_basics.ts";

function grayscaleImage(width: number, height: number, sample: (x: number, y: number) => number) {
  const image = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      image.set([sample(x, y), sample(x, y), sample(x, y), 255], offset);
    }
  }
  return image;
}

test("the image introduction derives one grayscale value from each RGB pixel", () => {
  const color = new Uint8ClampedArray([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
  ]);
  const model = createImageBasicsModel(color, 4, 1);
  assert.deepEqual([...model.gray], [76, 149, 29, 255]);
  assert.deepEqual(model.color, color);
  color.fill(0);
  assert.equal(model.color[0], 255, "The displayed source must own its image data");
});

test("filter comparisons reuse the same noisy input and zero strength leaves it unchanged", () => {
  const color = grayscaleImage(32, 24, () => 128);
  const first = createImageBasicsModel(color, 32, 24);
  const repeated = createImageBasicsModel(color, 32, 24);
  const original = new Uint8ClampedArray(first.noisy);
  assert.deepEqual(first.noisy, repeated.noisy);
  assert.notDeepEqual(first.noisy, first.gray);
  assert.deepEqual(first.smooth(0), original);
  const weak = first.smooth(1);
  first.smooth(3);
  assert.deepEqual(first.smooth(1), weak, "Changing strength back must reproduce the result");
  assert.deepEqual(first.noisy, original, "Smoothing must not repeatedly blur its own output");
});

test("smoothing reduces noise on a flat region", () => {
  const width = 32;
  const height = 24;
  const model = createImageBasicsModel(
    grayscaleImage(width, height, () => 128),
    width,
    height,
  );
  const error = (image: Uint8ClampedArray) =>
    image.reduce((sum, value, index) => sum + (value - model.gray[index]) ** 2, 0) / image.length;
  assert.ok(error(model.smooth(1)) < error(model.noisy) / 3);
  assert.ok(error(model.smooth(3)) < error(model.smooth(1)));
});

test("strong smoothing also softens an image boundary", () => {
  const width = 64;
  const height = 32;
  const model = createImageBasicsModel(
    grayscaleImage(width, height, (x) => (x < width / 2 ? 64 : 192)),
    width,
    height,
  );
  const contrast = (image: Uint8ClampedArray) => {
    let sum = 0;
    for (let y = 4; y < height - 4; y++) {
      sum += image[y * width + width / 2] - image[y * width + width / 2 - 1];
    }
    return sum / (height - 8);
  };
  assert.ok(contrast(model.smooth(1)) < contrast(model.noisy));
  assert.ok(contrast(model.smooth(3)) < contrast(model.smooth(1)) / 2);
});
