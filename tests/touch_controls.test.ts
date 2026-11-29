// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

let browser: Window;
let touchpad: typeof import("../src/lib/touchpad");
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const held = new Set<string>();
const keydowns: string[] = [];
const element = (selector: string) => document.querySelector<HTMLElement>(selector)!;

before(async () => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of [
    "window",
    "document",
    "navigator",
    "localStorage",
    "HTMLElement",
    "KeyboardEvent",
    "MutationObserver",
    "DOMRect",
  ]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: key === "window" ? browser : Reflect.get(browser, key),
    });
  }
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 2 });
  document.body.innerHTML =
    '<div id="canvas-wrap"></div><div id="block-editor" style="display:none"></div>';
  window.addEventListener("keydown", (event) => {
    held.add(event.key);
    keydowns.push(event.key);
  });
  window.addEventListener("keyup", (event) => held.delete(event.key));
  touchpad = await import("../src/lib/touchpad.ts");
  touchpad.setupTouchpad();
  element(".touch-joystick").getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
});

beforeEach(() => {
  touchpad.setTouchpadStage("delivery");
  element(".touchpad-switcher button:first-child").click();
  held.clear();
  keydowns.length = 0;
});

after(async () => {
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function pointer(selector: string, type: string, pointerId: number, x = 50, y = 50): void {
  element(selector).dispatchEvent(
    new browser.PointerEvent(type, {
      pointerId,
      pointerType: "touch",
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  );
}

test("switching touch layouts releases held directions and actions", () => {
  pointer(".touch-up", "pointerdown", 1);
  pointer(".touch-boost", "pointerdown", 2);
  assert.deepEqual([...held].sort(), ["Shift", "w"]);
  element(".touchpad-switcher button:last-child").click();
  assert.equal(held.size, 0, "Hidden D-PAD controls must stop driving immediately");
  assert.equal(document.querySelectorAll(".touch-button.pressed").length, 0);
});

test("a second finger cannot steer or release the first finger's joystick", () => {
  element(".touchpad-switcher button:last-child").click();
  pointer(".touch-joystick", "pointerdown", 1, 100, 50);
  assert.deepEqual([...held], ["d"]);
  pointer(".touch-joystick", "pointerdown", 2, 0, 50);
  assert.deepEqual([...held], ["d"], "The first contact keeps ownership");
  pointer(".touch-joystick", "pointercancel", 2);
  assert.deepEqual([...held], ["d"]);
  pointer(".touch-joystick", "pointerup", 1);
  assert.equal(held.size, 0);
});

test("duplicate contacts do not retrigger a button or release its owner", () => {
  pointer(".touch-ok", "pointerdown", 1);
  pointer(".touch-ok", "pointerdown", 2);
  assert.deepEqual(keydowns, [" "], "One held action produces only one press");
  pointer(".touch-ok", "pointerup", 2);
  assert.ok(held.has(" "));
  pointer(".touch-ok", "lostpointercapture", 1);
  assert.equal(held.size, 0);
});

test("independent touch buttons support simultaneous movement and action", () => {
  pointer(".touch-up", "pointerdown", 1);
  pointer(".touch-ok", "pointerdown", 2);
  assert.deepEqual([...held].sort(), [" ", "w"]);
  pointer(".touch-ok", "pointercancel", 2);
  assert.deepEqual([...held], ["w"]);
  pointer(".touch-up", "pointerup", 1);
  assert.equal(held.size, 0);
});

test("leaving the page cancels movement and stale pointer movement cannot restart it", () => {
  element(".touchpad-switcher button:last-child").click();
  pointer(".touch-joystick", "pointerdown", 1, 100, 50);
  window.dispatchEvent(new browser.Event("blur"));
  assert.equal(held.size, 0);
  pointer(".touch-joystick", "pointermove", 1, 100, 50);
  assert.equal(held.size, 0, "An interrupted gesture must be pressed again");
  pointer(".touch-joystick", "pointerdown", 3, 0, 50);
  assert.deepEqual([...held], ["a"]);
  pointer(".touch-joystick", "pointerup", 3);
});
