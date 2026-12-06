// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { createServer } from "vite";

test("photo previews defer their payload, deduplicate preparation, recover from failure and preserve pixels", async () => {
  let photoModuleLoads = 0;
  let sourceImageLoads = 0;
  let failCanvas = true;
  let canvasCount = 0;
  let reportFailure!: () => void;
  const failureAttempted = new Promise<void>((resolve) => {
    reportFailure = resolve;
  });
  const pixels: Uint8ClampedArray[] = [];
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      documentElement: { lang: "", dataset: {}, style: { setProperty() {} } },
      querySelector() {
        return null;
      },
      createElement(tag: string) {
        assert.equal(tag, "canvas");
        canvasCount++;
        return {
          width: 0,
          height: 0,
          getContext() {
            if (failCanvas) {
              reportFailure();
              return null;
            }
            return {
              createImageData(width: number, height: number) {
                return { data: new Uint8ClampedArray(width * height * 4) };
              },
              putImageData(image: { data: Uint8ClampedArray }) {
                pixels.push(new Uint8ClampedArray(image.data));
              },
            };
          },
        };
      },
    },
  });
  const server = await createServer({
    configFile: false,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [
      {
        name: "track-deferred-preview-payload",
        transform(_source, id) {
          if (id.endsWith("/preview_photos.ts")) photoModuleLoads++;
          if (id.endsWith("/still-life.rgb.json")) sourceImageLoads++;
        },
      },
    ],
  });
  try {
    const api = (await server.ssrLoadModule(
      "/src/guide/preview_lessons.ts",
    )) as typeof import("../src/guide/preview_lessons");
    const language = await server.ssrLoadModule("/src/i18n/index.ts");
    language.setLang("en");
    const labels: string[] = [];
    const images: HTMLCanvasElement[] = [];
    const state: Record<string, unknown> = {
      fillText(value: string) {
        labels.push(value);
      },
      drawImage(source: HTMLCanvasElement) {
        images.push(source);
      },
    };
    const context = new Proxy(state, {
      get(target, key) {
        return target[String(key)] ?? (() => {});
      },
    }) as unknown as CanvasRenderingContext2D;
    const draw = (time = 1) => {
      labels.length = 0;
      images.length = 0;
      api.lessonPreviews.image_processing(context, time);
    };

    draw();
    assert.equal(api.prepareLessonPreview("navigation"), undefined);
    assert.equal(photoModuleLoads, 0, "Rendering does not import the deferred module");
    assert.equal(sourceImageLoads, 0, "The source image stays out of the initial graph");
    assert.equal(canvasCount, 0, "A placeholder never decodes or filters the image");
    assert.ok(labels.includes("Preparing image…"));
    assert.equal(images.length, 0);

    const failedPreparation = api.prepareLessonPreview("image_processing");
    assert.equal(api.prepareLessonPreview("image_processing"), failedPreparation);
    // Intentionally ignore the rejected promise: the loader owns a rejection handler.
    await failureAttempted;
    await setImmediate();
    draw();
    assert.ok(labels.includes("Image unavailable"));
    assert.ok(labels.includes("Retry on next view"));
    assert.equal(photoModuleLoads, 1);
    assert.equal(sourceImageLoads, 1);

    failCanvas = false;
    const ready = api.prepareLessonPreview("image_processing");
    assert.notEqual(ready, failedPreparation, "A later view can retry a failed preparation");
    assert.equal(api.prepareLessonPreview("image_processing"), ready);
    await ready;
    assert.equal(canvasCount, 5, "One failed canvas plus four successful cached buffers");
    assert.equal(api.prepareLessonPreview("image_processing"), ready);
    assert.equal(photoModuleLoads, 1, "Retry reuses the loaded module");
    assert.equal(sourceImageLoads, 1);
    draw();
    assert.equal(images.length, 2);
    const firstSources = [...images];
    draw();
    assert.deepEqual(images, firstSources, "Subsequent frames reuse the same canvas objects");
    draw(8);
    assert.equal(images.length, 2);
    assert.equal(canvasCount, 5, "Changing comparisons does not redo image processing");
    // SHA-256 of the four buffers from the original eager preparation.
    assert.deepEqual(
      pixels.map((data) => createHash("sha256").update(data).digest("hex")),
      [
        "69157d1c4c708b2c98e4baf259abb3321d4e7b2424a17392e063c539fabe2a73",
        "e8fe1bfb1603684c7edb4970dd7f2a9b2a6dc7a195a2e571031c14eef2c1687d",
        "55b54e3ce6f0628f414f4fe399224e94b4a374a7b48448d0a33d651b5420497e",
        "1270a306f71f11211a6563bbed7267bcbbce9ecc534f511b812676d28f60e425",
      ],
    );
  } finally {
    await server.close();
    if (documentDescriptor) Object.defineProperty(globalThis, "document", documentDescriptor);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
