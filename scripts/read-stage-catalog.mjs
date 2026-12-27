// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Evaluate the stage manifests at build time, never in the Guide visitor's
// browser. The checked-in catalog also lets plain Vite and DOM tests run.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));

export async function readCatalog(lang) {
  const browser = new Window({ url: "http://localhost/" });
  const originals = new Map();
  let server;
  try {
    for (const key of ["window", "document", "navigator", "localStorage", "HTMLElement"]) {
      originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        configurable: true,
        value: key === "window" ? browser : browser[key],
      });
    }
    browser.localStorage.setItem("robot_quest_lang_v1", lang);
    browser.localStorage.setItem("robot_audio", "off");
    // Some legacy factories prepare their demo image while registering. Only
    // metadata is exported; a canvas shim avoids requiring a graphics driver.
    browser.HTMLCanvasElement.prototype.getContext = function () {
      const pixels = (width, height) => ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
      });
      return new Proxy(
        { canvas: this },
        {
          get(target, key) {
            if (key === "canvas") return target.canvas;
            if (key === "createImageData") return pixels;
            if (key === "getImageData") return (_x, _y, width, height) => pixels(width, height);
            if (key === "measureText") return (text) => ({ width: text.length * 7 });
            if (String(key).startsWith("create") && String(key).endsWith("Gradient"))
              return () => ({ addColorStop() {} });
            return () => {};
          },
        },
      );
    };
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    browser.document.body.innerHTML = html
      .match(/<body[^>]*>([\s\S]*?)<\/body>/i)[1]
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
    // A separate module graph for each language also captures legacy metadata
    // whose tx() calls happen during the factory rather than in a getter.
    server = await createServer({
      root,
      configFile: false,
      appType: "custom",
      logLevel: "error",
      server: { middlewareMode: true, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    const { STAGE_MODULE_COUNT } = await server.ssrLoadModule("/src/core/stage_collect.ts");
    const registry = await server.ssrLoadModule("/src/core/stage_def.ts");
    const modes = registry.getStageModes();
    const numbers = registry.getLessonNumbers();
    const stages = registry.getStages();
    if (!stages.length || stages.length !== STAGE_MODULE_COUNT) {
      throw new Error(
        `Expected one stage per file, got ${stages.length} stages for ${STAGE_MODULE_COUNT} files`,
      );
    }
    return stages.map((stage) => {
      const { id, name, lesson, lessonCmd, ros2 } = stage;
      const concept = ros2 ? { ...ros2 } : undefined;
      // Author-only Python snippets are neither displayed nor executed by Guide.
      if (concept) delete concept.python;
      return {
        id,
        mode: modes.get(id),
        localMultiplayer: registry.supportsLocalMultiplayer(id) || undefined,
        lessonNumber: numbers.get(id),
        diagram: registry.getDiagram(id),
        meta: { id, name, lesson, lessonCmd, ros2: concept },
      };
    });
  } finally {
    await server?.close();
    await browser.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}
