// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { TestBrowser } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

let browser: TestBrowser;
let server: ViteDevServer;
let disposed: Array<() => void> = [];

type CanvasRecord = {
  contexts: number;
  clears: number;
  paints: number;
  width: number;
  height: number;
  transform: number[];
};

async function openPage() {
  browser = new TestBrowser({ url: "http://localhost/?lang=ja" });
  const frames = new Map<number, FrameRequestCallback>();
  const records = new WeakMap<HTMLCanvasElement, CanvasRecord>();
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  const prepareCalls: string[] = [];
  let completePhoto: () => void = () => {};
  const photoReady = new Promise<void>((resolve) => {
    completePhoto = resolve;
  });
  let nextFrame = 1;
  let hidden = false;
  const motion = Object.assign(new browser.EventTarget(), { matches: false });
  Object.defineProperty(browser.document, "hidden", { configurable: true, get: () => hidden });
  Object.defineProperty(browser, "devicePixelRatio", { configurable: true, value: 2 });

  class Intersection {
    static instances: Intersection[] = [];
    targets = new Set<Element>();
    disconnected = false;
    constructor(
      readonly callback: IntersectionObserverCallback,
      readonly options: IntersectionObserverInit = {},
    ) {
      Intersection.instances.push(this);
    }
    observe(target: Element) {
      this.targets.add(target);
    }
    disconnect() {
      this.disconnected = true;
      this.targets.clear();
    }
    emit(target: Element, isIntersecting: boolean) {
      this.callback(
        [{ target, isIntersecting } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    }
  }
  class Resize {
    static instances: Resize[] = [];
    targets = new Set<Element>();
    disconnected = false;
    constructor(readonly callback: ResizeObserverCallback) {
      Resize.instances.push(this);
    }
    observe(target: Element) {
      this.targets.add(target);
    }
    disconnect() {
      this.disconnected = true;
      this.targets.clear();
    }
    emit(target: Element) {
      this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
  }
  browser.installGlobals(
    ["window", "document", "localStorage", "navigator", "location", "history", "MutationObserver"],
    {
      matchMedia: () => motion,
      IntersectionObserver: Intersection,
      ResizeObserver: Resize,
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        const id = nextFrame++;
        frames.set(id, callback);
        return id;
      },
      cancelAnimationFrame: (id: number) => frames.delete(id),
      __cardPreviewAssetPrepare: (id: string) => {
        prepareCalls.push(id);
        return id === "image_processing" ? photoReady : undefined;
      },
    },
  );
  function recordFor(canvas: HTMLCanvasElement): CanvasRecord {
    const existing = records.get(canvas);
    if (existing) return existing;
    const record = {
      contexts: 0,
      clears: 0,
      paints: 0,
      width: 320,
      height: 160,
      transform: [] as number[],
    };
    records.set(canvas, record);
    canvas.getBoundingClientRect = () =>
      ({ width: record.width, height: record.height }) as DOMRect;
    return record;
  }
  browser.HTMLCanvasElement.prototype.getContext = function () {
    const canvas = this as unknown as HTMLCanvasElement;
    const record = recordFor(canvas);
    record.contexts++;
    const existing = contexts.get(canvas);
    if (existing) return existing;
    const state: Record<string, unknown> = { canvas, globalAlpha: 1 };
    const context = new Proxy(state, {
      get(target, key) {
        if (key in target) return target[String(key)];
        if (key === "clearRect") return () => record.clears++;
        if (key === "setTransform")
          return (...args: number[]) => {
            record.paints++;
            record.transform = args;
          };
        if (key === "measureText") return (text: string) => ({ width: text.length * 6 });
        if (String(key).startsWith("create") && String(key).endsWith("Gradient"))
          return () => ({ addColorStop() {} });
        return () => {};
      },
    });
    contexts.set(canvas, context);
    return context;
  } as typeof browser.HTMLCanvasElement.prototype.getContext;

  server = await createTestServer({
    plugins: [
      {
        name: "controlled-preview-assets",
        enforce: "pre",
        resolveId(source, importer) {
          if (
            source === "./preview_lessons" &&
            importer?.replaceAll("\\", "/").endsWith("/card_demos.ts")
          )
            return "\0controlled-preview-lessons";
        },
        load(id) {
          if (id === "\0controlled-preview-lessons")
            return `
          export { lessonPreviews } from "/src/guide/preview_lessons.ts";
          export function prepareLessonPreview(id) { return globalThis.__cardPreviewAssetPrepare(id); }
        `;
        },
      },
    ],
  });
  const api = (await server.ssrLoadModule(
    "/src/guide/card_demos.ts",
  )) as typeof import("../src/guide/card_demos");
  const theme = (await server.ssrLoadModule(
    "/src/core/theme.ts",
  )) as typeof import("../src/core/theme");
  const language = (await server.ssrLoadModule(
    "/src/i18n/index.ts",
  )) as typeof import("../src/i18n");
  return {
    api,
    theme,
    language,
    frames,
    prepareCalls,
    async completePhoto() {
      completePhoto();
      await photoReady;
      await Promise.resolve();
    },
    intersections: Intersection.instances,
    resizes: Resize.instances,
    record: recordFor,
    canvas(id = "delivery", root: HTMLElement = document.body) {
      const canvas = document.createElement("canvas");
      canvas.className = "card-demo";
      canvas.dataset.stageDemo = id;
      recordFor(canvas);
      root.append(canvas);
      return canvas;
    },
    setup(root: ParentNode = document) {
      const dispose = api.setupCardDemos(root);
      disposed.push(dispose);
      return dispose;
    },
    observers(canvas: HTMLCanvasElement) {
      return {
        nearby: Intersection.instances.find(
          (observer) =>
            observer.targets.has(canvas) && parseInt(observer.options.rootMargin ?? "0") > 0,
        )!,
        visible: Intersection.instances.find(
          (observer) =>
            observer.targets.has(canvas) && parseInt(observer.options.rootMargin ?? "0") === 0,
        )!,
      };
    },
    frame(time: number) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(time);
    },
    hidden(value: boolean) {
      hidden = value;
      browser.document.dispatchEvent(new browser.Event("visibilitychange"));
    },
    reduced(value: boolean) {
      motion.matches = value;
      motion.dispatchEvent(new browser.Event("change"));
    },
  };
}

afterEach(async () => {
  disposed.forEach((dispose) => dispose());
  disposed = [];
  await browser?.dispose(server);
});

test("every executable stage has its own registered preview", async () => {
  const { api } = await openPage();
  const catalogue = JSON.parse(
    await readFile(new URL("../src/guide/stages.generated.json", import.meta.url), "utf8"),
  ) as Array<{ id: string }>;
  assert.deepEqual(Object.keys(api.cardPreviews).sort(), catalogue.map(({ id }) => id).sort());
  for (const { id } of catalogue) assert.equal(typeof api.cardPreviews[id], "function", id);
});

test("offscreen cards allocate no drawing context or assets, including on settings and resize", async () => {
  const page = await openPage();
  const canvas = page.canvas("image_processing");
  page.setup();
  page.resizes[0].emit(canvas);
  page.theme.setTheme("light");
  page.reduced(true);
  page.reduced(false);
  page.hidden(true);
  page.hidden(false);
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(page.record(canvas).contexts, 0);
  assert.equal(page.record(canvas).paints, 0);
  assert.deepEqual(page.prepareCalls, []);
  assert.equal(page.frames.size, 0);
});

test("only visible cards animate and a hidden page stops and resumes its loop", async () => {
  const page = await openPage();
  const shown = page.canvas();
  const offscreen = page.canvas("navigation");
  page.setup();
  assert.equal(page.frames.size, 0);
  const observer = page.observers(shown);
  observer.nearby.emit(shown, true);
  page.observers(offscreen).nearby.emit(offscreen, true);
  assert.ok(page.record(shown).paints > 0, "Nearby cards prepare a static poster");
  assert.ok(page.record(offscreen).paints > 0);
  assert.equal(page.frames.size, 0, "Prefetched posters do not animate outside the viewport");
  observer.visible.emit(shown, true);
  const beforeShown = page.record(shown).paints;
  const beforeOffscreen = page.record(offscreen).paints;
  assert.equal(page.frames.size, 1);
  page.frame(1000);
  assert.equal(page.record(shown).paints, beforeShown + 1);
  assert.equal(page.record(offscreen).paints, beforeOffscreen);
  page.frame(1010);
  assert.equal(
    page.record(shown).paints,
    beforeShown + 1,
    "High refresh displays do not repaint every frame",
  );
  page.hidden(true);
  assert.equal(page.frames.size, 0);
  page.hidden(false);
  assert.equal(page.frames.size, 1);
  observer.visible.emit(shown, false);
  assert.equal(page.frames.size, 0, "Leaving the viewport cancels the last pending frame");
});

test("motion preference changes freeze and resume cards while theme changes still repaint", async () => {
  const page = await openPage();
  const canvas = page.canvas("object_detection");
  page.setup();
  const observer = page.observers(canvas);
  observer.nearby.emit(canvas, true);
  observer.visible.emit(canvas, true);
  assert.equal(page.frames.size, 1);
  page.reduced(true);
  assert.equal(page.frames.size, 0);
  const staticPaints = page.record(canvas).paints;
  page.theme.setTheme("light");
  assert.equal(page.record(canvas).paints, staticPaints + 1);
  assert.equal(page.frames.size, 0, "Static redraws must not restart motion");
  page.reduced(false);
  assert.equal(page.frames.size, 1);
});

test("resized cards keep crisp backing pixels and disposed instances stay detached", async () => {
  const page = await openPage();
  const rootA = document.createElement("section");
  const rootB = document.createElement("section");
  document.body.append(rootA, rootB);
  const a = page.canvas("delivery", rootA);
  const b = page.canvas("navigation", rootB);
  const disposeA = page.setup(rootA);
  page.setup(rootB);
  const observerA = page.observers(a);
  const resizeA = page.resizes[0];
  observerA.nearby.emit(a, true);
  observerA.visible.emit(a, true);
  page.observers(b).nearby.emit(b, true);
  page.observers(b).visible.emit(b, true);
  assert.equal(page.frames.size, 2);
  page.record(a).width = 240;
  page.record(a).height = 120;
  resizeA.emit(a);
  assert.equal(a.width, 480);
  assert.equal(a.height, 240);
  assert.deepEqual(page.record(a).transform, [2, 0, 0, 2, 0, 0]);
  disposeA();
  assert.equal(page.frames.size, 1, "Disposing the picker leaves the Guide instance running");
  assert.ok(observerA.nearby.disconnected);
  assert.ok(observerA.visible.disconnected);
  assert.ok(resizeA.disconnected);
  const paints = page.record(a).paints;
  observerA.nearby.emit(a, true);
  observerA.visible.emit(a, true);
  resizeA.emit(a);
  page.reduced(true);
  page.theme.setTheme("light");
  page.language.setLang("en");
  page.hidden(true);
  page.hidden(false);
  page.reduced(false);
  assert.equal(
    page.record(a).paints,
    paints,
    "Stale callbacks and setting changes cannot revive disposed cards",
  );
  assert.equal(page.frames.size, 1);
});

test("leaving the prefetch area releases backing pixels and reentry restores a crisp poster", async () => {
  const page = await openPage();
  const canvas = page.canvas();
  page.setup();
  const observer = page.observers(canvas);
  observer.nearby.emit(canvas, true);
  observer.visible.emit(canvas, true);
  assert.equal(canvas.width, 640);
  assert.equal(canvas.height, 320);
  observer.visible.emit(canvas, false);
  assert.equal(page.frames.size, 0);
  assert.equal(canvas.width, 640, "Nearby cards retain their already prepared poster");
  observer.nearby.emit(canvas, false);
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  const paints = page.record(canvas).paints;
  page.resizes[0].emit(canvas);
  page.theme.setTheme("light");
  page.reduced(true);
  assert.equal(page.record(canvas).paints, paints);
  assert.equal(canvas.width, 1, "Unrelated redraw triggers cannot restore distant backing stores");
  observer.nearby.emit(canvas, true);
  assert.equal(canvas.width, 640);
  assert.equal(canvas.height, 320);
  assert.equal(page.record(canvas).paints, paints + 1);
  assert.equal(page.frames.size, 0, "Reentering prefetch distance still does not animate");
});

test("out-of-order observer notifications neither blank a visible card nor duplicate preparation", async () => {
  const page = await openPage();
  const canvas = page.canvas();
  page.setup();
  const observer = page.observers(canvas);
  observer.visible.emit(canvas, true);
  assert.equal(canvas.width, 640, "Visibility must work before the prefetch notification arrives");
  assert.equal(page.frames.size, 1);
  const paints = page.record(canvas).paints;
  const preparations = page.prepareCalls.length;
  observer.nearby.emit(canvas, true);
  assert.equal(page.prepareCalls.length, preparations);
  assert.equal(page.record(canvas).paints, paints);
  observer.nearby.emit(canvas, false);
  assert.equal(
    canvas.width,
    640,
    "An early prefetch-exit notification cannot blank a visible card",
  );
  assert.equal(page.frames.size, 1);
  observer.visible.emit(canvas, false);
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(page.frames.size, 0);
});

test("asset completion updates only a connected nearby card, even with reduced motion", async () => {
  const page = await openPage();
  page.reduced(true);
  const cards = Array.from({ length: 4 }, () => {
    const root = document.createElement("section");
    document.body.append(root);
    const canvas = page.canvas("image_processing", root);
    const dispose = page.setup(root);
    const observer = page.observers(canvas);
    observer.nearby.emit(canvas, true);
    return { root, canvas, dispose, observer };
  });
  assert.equal(page.prepareCalls.filter((id) => id === "image_processing").length, 4);
  cards[1].observer.nearby.emit(cards[1].canvas, false);
  cards[2].dispose();
  cards[3].root.remove();
  const paints = cards.map(({ canvas }) => page.record(canvas).paints);
  await page.completePhoto();
  assert.equal(page.record(cards[0].canvas).paints, paints[0] + 1);
  for (let i = 1; i < cards.length; i++)
    assert.equal(
      page.record(cards[i].canvas).paints,
      paints[i],
      "Detached and distant cards must stay idle",
    );
  assert.equal(cards[1].canvas.width, 1);
  assert.equal(page.frames.size, 0);
});

test("a card reentering before assets finish gets one fresh completion instead of stale repaint work", async () => {
  const page = await openPage();
  page.reduced(true);
  const canvas = page.canvas("image_processing");
  page.setup();
  const observer = page.observers(canvas);
  observer.nearby.emit(canvas, true);
  observer.nearby.emit(canvas, false);
  observer.nearby.emit(canvas, true);
  const paints = page.record(canvas).paints;
  await page.completePhoto();
  assert.equal(page.record(canvas).paints, paints + 1);
  assert.equal(canvas.width, 640);
  assert.equal(page.frames.size, 0);
});

test("Home pauses offscreen and repaints a frozen preview on theme or color changes", async () => {
  const page = await openPage();
  const screen = document.createElement("div");
  screen.id = "intro-screen";
  screen.className = "show";
  document.body.append(screen);
  const robot = page.canvas("delivery", screen);
  robot.id = "intro-robot-canvas";
  page.reduced(true);
  const { setupIntroRobot } = await server.ssrLoadModule("/src/core/intro_robot.ts");
  const refresh = setupIntroRobot();
  assert.equal(page.frames.size, 0);
  assert.equal(page.record(robot).clears, 1);
  page.theme.setTheme("light");
  refresh();
  assert.equal(page.record(robot).clears, 3);
  assert.equal(page.frames.size, 0);
  page.reduced(false);
  page.frame(1000);
  assert.equal(page.frames.size, 1);
  page.hidden(true);
  assert.equal(page.frames.size, 0);
  page.hidden(false);
  assert.equal(page.frames.size, 1);
  page.intersections[0].emit(robot, false);
  assert.equal(page.frames.size, 0);
  page.intersections[0].emit(robot, true);
  assert.equal(page.frames.size, 1);
  page.reduced(true);
  assert.equal(page.frames.size, 0);
});

test("the ambient canvas stops painting while reduced motion is enabled", async () => {
  const page = await openPage();
  const canvas = page.canvas();
  page.reduced(true);
  const ambient = await server.ssrLoadModule("/src/core/ambient.ts");
  ambient.setupAmbient(canvas);
  ambient.spawnConfetti();
  ambient.tick(1 / 60);
  assert.equal(page.record(canvas).clears, 0);
  page.reduced(false);
  ambient.tick(1 / 60);
  assert.equal(page.record(canvas).clears, 1);
  page.reduced(true);
  ambient.tick(1 / 60);
  assert.equal(page.record(canvas).clears, 1);
});

test("the hero follows live motion preferences and pauses offscreen or in a hidden tab", async () => {
  const page = await openPage();
  const canvas = page.canvas();
  canvas.id = "hero-robot-canvas";
  const title = document.createElement("span");
  title.id = "hero-scene-title";
  document.body.append(title);
  page.reduced(true);
  const hero = await server.ssrLoadModule("/src/guide/hero_showcase.ts");
  hero.setupHeroShowcase();
  assert.match(title.textContent!, /DELIVERY/);
  assert.equal(page.frames.size, 0, "Reduced motion starts with a complete static scene");
  const staticPaints = page.record(canvas).paints;
  page.theme.setTheme("light");
  assert.equal(page.record(canvas).paints, staticPaints + 1);
  page.record(canvas).width = 480;
  page.record(canvas).height = 240;
  page.resizes[0].emit(canvas);
  assert.equal(canvas.width, 960);
  assert.equal(canvas.height, 480);
  page.reduced(false);
  assert.equal(page.frames.size, 1);
  page.frame(1000);
  page.hidden(true);
  assert.equal(page.frames.size, 0);
  page.hidden(false);
  assert.equal(page.frames.size, 1);
  page.intersections[0].emit(canvas, false);
  assert.equal(page.frames.size, 0);
  page.reduced(true);
  page.reduced(false);
  assert.equal(page.frames.size, 0, "A preference change cannot restart an offscreen hero");
  page.intersections[0].emit(canvas, true);
  assert.equal(page.frames.size, 1);
});

test("guide dialogs use the shared artwork and cancel pending and active previews", async (t) => {
  const page = await openPage();
  const canvas = page.canvas("delivery");
  canvas.id = "lesson-demo-canvas";
  canvas.classList.remove("card-demo");
  delete canvas.dataset.stageDemo;
  const modal = (await server.ssrLoadModule(
    "/src/core/lesson_demo.ts",
  )) as typeof import("../src/core/lesson_demo");
  disposed.push(modal.stopDemo);

  modal.startDemo("robo_kitchen");
  assert.equal(page.frames.size, 1);
  modal.stopDemo();
  page.frame(1000);
  assert.equal(page.intersections.length, 0, "Closing before paint cannot start an observer");
  assert.equal(canvas.dataset.stageDemo, undefined);

  modal.startDemo("delivery");
  page.frame(2000);
  modal.stopDemo();
  modal.startDemo("swarm_rescue");
  page.frame(3000);
  await t.waitFor(() => assert.equal(page.intersections.length, 2));
  assert.equal(canvas.dataset.stageDemo, "swarm_rescue");
  const observer = page.observers(canvas);
  observer.nearby.emit(canvas, true);
  observer.visible.emit(canvas, true);
  assert.equal(page.frames.size, 1);
  modal.stopDemo();
  assert.equal(page.frames.size, 0);
  assert.ok(observer.nearby.disconnected);
  assert.ok(observer.visible.disconnected);
  assert.equal(canvas.classList.contains("card-demo"), false);
  assert.equal(canvas.dataset.stageDemo, undefined);
  observer.nearby.emit(canvas, true);
  observer.visible.emit(canvas, true);
  assert.equal(page.frames.size, 0, "An old dialog callback must not restart playback");
});

test("a preview setup failure is contained and the next visit retries", async (t) => {
  const page = await openPage();
  const canvas = page.canvas();
  const modal = (await server.ssrLoadModule(
    "/src/core/lesson_demo.ts",
  )) as typeof import("../src/core/lesson_demo");
  canvas.id = "lesson-demo-canvas";
  disposed.push(modal.stopDemo);
  const warning = t.mock.method(console, "warn", () => {});
  const media = t.mock.method(globalThis, "matchMedia", () => {
    throw new Error("preview setup unavailable");
  });
  modal.startDemo("delivery");
  page.frame(1000);
  await t.waitFor(() => assert.equal(warning.mock.callCount(), 1));
  assert.equal(page.intersections.length, 0);
  assert.equal(canvas.width, 320, "The placeholder is visible without an animation");
  media.mock.restore();
  modal.stopDemo();
  modal.startDemo("follower");
  page.frame(2000);
  await t.waitFor(() => assert.equal(page.intersections.length, 2));
  assert.equal(canvas.dataset.stageDemo, "follower");
  assert.equal(warning.mock.callCount(), 1);
});
