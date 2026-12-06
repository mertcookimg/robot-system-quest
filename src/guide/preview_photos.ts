// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import {
  createImageBasicsScene,
  IMAGE_BASICS_WIDTH,
  IMAGE_BASICS_HEIGHT,
} from "../lib/image_basics_scene";
import { createImageBasicsModel } from "../lib/image_basics";

function grayRgba(gray: Uint8ClampedArray | Uint8Array): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(gray.length * 4);
  for (let i = 0; i < gray.length; i++) {
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = gray[i];
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

/** The caller caches all four canvases after the deferred module finishes loading. */
export function createPreviewPhotos(): HTMLCanvasElement[] {
  const scene = createImageBasicsScene();
  const model = createImageBasicsModel(scene.cleanRgba, IMAGE_BASICS_WIDTH, IMAGE_BASICS_HEIGHT);
  return [
    model.color,
    grayRgba(model.gray),
    grayRgba(model.noisy),
    grayRgba(model.smooth(1.2)),
  ].map((rgba) => {
    const canvas = document.createElement("canvas");
    canvas.width = IMAGE_BASICS_WIDTH;
    canvas.height = IMAGE_BASICS_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image preview canvas is unavailable");
    const data = context.createImageData(IMAGE_BASICS_WIDTH, IMAGE_BASICS_HEIGHT);
    if (!data?.data) throw new Error("Image preview pixels are unavailable");
    data.data.set(rgba);
    context.putImageData(data, 0, 0);
    return canvas;
  });
}
