// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { readFile } from "node:fs/promises";
import { Window } from "happy-dom";
import type { ViteDevServer } from "vite";

export const DOM_GLOBALS = [
  "window",
  "document",
  "navigator",
  "localStorage",
  "HTMLElement",
] as const;

export const LAB_GLOBALS = [
  ...DOM_GLOBALS,
  "HTMLButtonElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "Event",
  "MouseEvent",
  "FocusEvent",
  "KeyboardEvent",
] as const;

export const SHELL_GLOBALS = [
  ...DOM_GLOBALS,
  "location",
  "history",
  "Element",
  "HTMLButtonElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "HTMLCanvasElement",
  "Event",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
  "MutationObserver",
  "IntersectionObserver",
  "ResizeObserver",
  "DOMRect",
  "getComputedStyle",
  "matchMedia",
  "requestAnimationFrame",
  "cancelAnimationFrame",
] as const;

const windowMethods = new Set([
  "getComputedStyle",
  "matchMedia",
  "requestAnimationFrame",
  "cancelAnimationFrame",
]);

/** Expose only the browser APIs the suite needs, restoring even Node's accessor globals. */
export class TestBrowser extends Window {
  #originals = new Map<string, PropertyDescriptor | undefined>();

  installGlobals(
    keys: readonly (keyof Window & string)[],
    overrides: Record<string, unknown> = {},
  ) {
    for (const key of new Set([...keys, ...Object.keys(overrides)])) {
      if (!this.#originals.has(key)) {
        this.#originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      }
      const custom = Object.hasOwn(overrides, key);
      let value = custom ? overrides[key] : Reflect.get(this, key);
      if (!custom && windowMethods.has(key) && typeof value === "function")
        value = value.bind(this);
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
  }

  async dispose(server?: Pick<ViteDevServer, "close">) {
    try {
      await server?.close();
    } finally {
      try {
        await this.happyDOM.close();
      } finally {
        for (const [key, descriptor] of this.#originals) {
          if (descriptor) Object.defineProperty(globalThis, key, descriptor);
          else Reflect.deleteProperty(globalThis, key);
        }
        this.#originals.clear();
      }
    }
  }
}

/** Load real markup without running the page entry point before the fixture is ready. */
export async function loadPageBody(page: "app" | "guide" = "app"): Promise<void> {
  const path = page === "guide" ? "../../guide/index.html" : "../../index.html";
  const html = await readFile(new URL(path, import.meta.url), "utf8");
  document.body.innerHTML = html
    .match(/<body[^>]*>([\s\S]*?)<\/body>/i)![1]
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
}
