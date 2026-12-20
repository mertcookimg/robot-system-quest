// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
// Exercise every real stage through both palettes. Canvas calls are recorded,
// not rasterized: this checks runtime/lifecycle behavior, not visual contrast.
import test, { after, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { Window } from "happy-dom";
import { createServer, type ViteDevServer } from "vite";
import type { GameContext, Stage } from "../src/types";

const sources: Array<{ category: string; id: string }> = [];
for (const category of ["game", "lesson"]) {
  const files = await readdir(new URL(`../src/stages/${category}/`, import.meta.url));
  for (const file of files.filter((name) => name.endsWith(".ts")).sort())
    sources.push({ category, id: file.slice(0, -3) });
}

let browser: Window;
let server: ViteDevServer;
let stage: Stage | undefined;
let theme: typeof import("../src/core/theme");
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const recordings = new WeakMap<
  HTMLCanvasElement,
  { colors: string[]; images: string[]; paints: number }
>();
let totalPaints = 0;
let recordImagePixels = false;

function canvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const recording = { colors: [] as string[], images: [] as string[], paints: 0 };
  recordings.set(canvas, recording);
  const pixels = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const state: Record<PropertyKey, unknown> = { canvas, globalAlpha: 1, lineWidth: 1 };
  const stack: Array<Record<PropertyKey, unknown>> = [];
  return new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "save") return () => stack.push({ ...state });
      if (key === "restore") return () => Object.assign(state, stack.pop());
      if (key === "getImageData")
        return (_x: number, _y: number, w: number, h: number) => pixels(w, h);
      if (key === "createImageData") return pixels;
      if (key === "measureText") return (value: string) => ({ width: value.length * 7 });
      if (String(key).endsWith("Gradient"))
        return () => ({
          stops: [] as string[],
          addColorStop(_position: number, color: string) {
            this.stops.push(color);
          },
        });
      return (...args: unknown[]) => {
        for (const value of args)
          if (typeof value === "number")
            assert.ok(Number.isFinite(value), `${String(key)} received a non-finite coordinate`);
        if (recordImagePixels && key === "putImageData") {
          const image = args[0] as ImageData;
          recording.images.push(
            `${image.width}x${image.height}:${createHash("sha256").update(image.data).digest("hex")}`,
          );
        }
        if (recordImagePixels && key === "drawImage") {
          const source = recordings.get(args[0] as HTMLCanvasElement);
          if (source && source !== recording) recording.images.push(...source.images);
        }
        if (/^(fill|stroke|drawImage|putImageData)/.test(String(key))) {
          recording.paints++;
          totalPaints++;
        }
      };
    },
    set(target, key, value) {
      if (key === "fillStyle" || key === "strokeStyle") {
        assert.ok(value != null, `${String(key)} must have a color`);
        recording.colors.push(typeof value === "string" ? value : JSON.stringify(value));
      }
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

before(async () => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of [
    "window",
    "document",
    "navigator",
    "location",
    "history",
    "localStorage",
    "Element",
    "HTMLElement",
    "HTMLButtonElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "HTMLCanvasElement",
    "Event",
    "CustomEvent",
    "MouseEvent",
    "KeyboardEvent",
    "FocusEvent",
    "MutationObserver",
    "ResizeObserver",
    "IntersectionObserver",
    "DOMRect",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "getComputedStyle",
    "matchMedia",
  ]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    let value = key === "window" ? browser : Reflect.get(browser, key);
    if (["getComputedStyle", "matchMedia"].includes(key)) value = value.bind(browser);
    // The test drives frames explicitly; previews must not run in the background.
    if (key === "requestAnimationFrame") value = () => 1;
    if (key === "cancelAnimationFrame") value = () => {};
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  browser.HTMLCanvasElement.prototype.getContext = function () {
    return canvasContext(this as unknown as HTMLCanvasElement);
  } as typeof browser.HTMLCanvasElement.prototype.getContext;
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  document.body.innerHTML = html
    .match(/<body[^>]*>([\s\S]*?)<\/body>/i)![1]
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  localStorage.setItem("robot_audio", "off");
  server = await createServer({
    configFile: false,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  theme = (await server.ssrLoadModule("/src/core/theme.ts")) as typeof theme;
  (await server.ssrLoadModule("/src/i18n/index.ts")).setLang("en");
});

afterEach(() => {
  recordImagePixels = false;
  stage?.dispose();
  stage = undefined;
  document.getElementById("stage-overlay")!.replaceChildren();
});

after(async () => {
  await server?.close();
  await browser?.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test("theme matrix includes all 14 games and 24 lessons", () => {
  assert.equal(sources.filter(({ category }) => category === "game").length, 14);
  assert.equal(sources.filter(({ category }) => category === "lesson").length, 24);
});

for (const { category, id } of sources) {
  test(`${category}/${id}: live light-dark-light draw, reset and disposal`, async () => {
    const module = await server.ssrLoadModule(`/src/stages/${category}/${id}.ts`);
    theme.setTheme("light");
    const canvas = document.getElementById("game") as HTMLCanvasElement;
    const ctx = canvasContext(canvas);
    const recording = recordings.get(canvas)!;
    const overlay = document.getElementById("stage-overlay")!;
    const noop = () => {};
    let starts = 0;
    const context = {
      canvas,
      ctx,
      overlay,
      keys: new Set<string>(),
      setStatus: noop,
      setHud: noop,
      showClear: noop,
      awardStars: noop,
      setTimeout: noop,
      shake: noop,
      crash: noop,
      publish: noop,
      sfx: new Proxy({}, { get: () => noop }),
      ghost: {
        startRecording: () => starts++,
        recordPose: noop,
        getPose: () => undefined,
        hasReplay: () => false,
        draw: noop,
      },
      getBestTime: () => undefined,
    } as unknown as GameContext;
    stage = module.default.build();
    recordImagePixels = id === "image_processing";
    stage!.init(context);
    stage!.update(0.1);
    const startsBeforeSwitch = starts;
    const imagePanel =
      id === "image_processing" ? document.getElementById("image-basics-lab") : null;
    if (id === "image_processing") assert.ok(imagePanel);
    const firstControl = (imagePanel ?? overlay).querySelector<HTMLElement>(
      "button, input, select",
    );
    firstControl?.focus();

    function drawColors(): string[] {
      if (imagePanel) {
        assert.equal(getComputedStyle(imagePanel).display === "none", false);
        const snapshots: string[] = [];
        for (const mode of ["pixels", "rgb", "gray", "noise"]) {
          for (const image of imagePanel.querySelectorAll<HTMLCanvasElement>("canvas")) {
            const previous = recordings.get(image);
            if (previous) {
              previous.colors.length = 0;
              previous.images.length = 0;
              previous.paints = 0;
            }
          }
          imagePanel.querySelector<HTMLButtonElement>(`[data-mode="${mode}"]`)!.click();
          stage!.draw();
          const canvases = [
            ...imagePanel.querySelectorAll<HTMLCanvasElement>("canvas[data-image]"),
          ];
          assert.equal(canvases.length, 2);
          for (const image of canvases) {
            assert.ok(image.isConnected);
            assert.equal(getComputedStyle(image).display === "none", false);
            assert.equal(image.closest("[hidden]"), null);
            const frame = recordings.get(image)!;
            assert.ok(frame?.paints > 0, `${mode}/${image.dataset.image} must draw its image`);
            if (image.dataset.image === "before" || mode === "gray" || mode === "noise")
              assert.ok(
                frame.images.length > 0,
                "Image views must draw their underlying pixel data",
              );
            snapshots.push(
              JSON.stringify({
                mode,
                side: image.dataset.image,
                colors: frame.colors,
                images: frame.images,
              }),
            );
          }
        }
        firstControl?.focus();
        return snapshots;
      }
      recording.colors.length = 0;
      recording.images.length = 0;
      recording.paints = 0;
      stage!.draw();
      assert.ok(recording.paints > 0, `${id} must draw its scene`);
      return [...recording.colors];
    }
    const light = drawColors();
    theme.setTheme("dark");
    const dark = drawColors();
    if (imagePanel) {
      // CSS supplies the themed interface; browser review checks its actual
      // appearance. The image data and RGB colour experiment must stay literal.
      assert.deepEqual(
        dark,
        light,
        "Changing the UI theme must not recolour image data or the RGB experiment",
      );
    } else assert.notDeepEqual(dark, light, `${id} must respond to a live theme change`);
    theme.setTheme("light");
    assert.deepEqual(drawColors(), light, `${id} must restore the light palette`);
    assert.equal(starts, startsBeforeSwitch, "Theme switching must not restart a recording");
    if (firstControl) {
      assert.ok(firstControl.isConnected, "Theme switching must preserve existing controls");
      assert.equal(document.activeElement, firstControl, "Theme switching must preserve focus");
    }
    if (category === "game" && id !== "robo_kitchen") {
      const { setRobotColor, DEFAULT_ROBOT_COLOR } = await server.ssrLoadModule(
        "/src/core/robot_color.ts",
      );
      const { drawRobotBody } = await server.ssrLoadModule("/src/lib/draw.ts");
      const paint = "#2b93c7";
      const count = (colors: string[]) => colors.filter((color) => color === paint).length;
      setRobotColor(paint);
      try {
        recording.colors.length = 0;
        drawRobotBody(ctx);
        const oneRobot = count(recording.colors);
        assert.ok(oneRobot > 0);
        // Swarm draws the active robot above and below fog. Racing includes a ranking swatch.
        const expected = oneRobot * (id === "swarm_rescue" ? 2 : 1) + (id === "racing" ? 1 : 0);
        assert.equal(count(drawColors()), expected, `${id} must recolor only the player`);
      } finally {
        setRobotColor(DEFAULT_ROBOT_COLOR);
      }
    }
    stage!.update(0.1);
    stage!.reset();
    stage!.update(0.1);
    drawColors();
    stage!.dispose();
    stage = undefined;
    if (imagePanel) assert.equal(document.getElementById("image-basics-lab"), null);
    const paintsAfterDispose = totalPaints;
    theme.setTheme("dark");
    theme.setTheme("light");
    assert.equal(totalPaints, paintsAfterDispose, "Disposed stages must stop theme redraws");
  });
}
