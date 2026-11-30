// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { setupPalette } from "../src/lib/block_editor.ts";
import { setupBlockProgram, type BlockProgramHandle } from "../src/lib/block_program.ts";
import { GAUSSIAN_SIGMA_MAX } from "../src/lib/imgproc.ts";
import { setLang } from "../src/i18n/index.ts";

let browser: Window;
let current: BlockProgramHandle | undefined;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

before(() => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of ["window", "document", "navigator", "localStorage", "HTMLElement", "Event"]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: key === "window" ? browser : Reflect.get(browser, key),
    });
  }
});

beforeEach(() => {
  document.body.innerHTML = `
    <div id="block-editor">
      <div class="be-palette"><p id="be-palette-hint"></p></div>
      <ol id="be-program"></ol><p id="be-status"></p><p id="be-program-hint"></p>
      <button id="be-run"></button><button id="be-stop"></button><button id="be-clear"></button>
    </div>`;
  setLang("en");
});

afterEach(() => {
  current?.dispose();
  current = undefined;
});

after(async () => {
  await browser?.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function load(): BlockProgramHandle {
  current?.dispose();
  current = setupBlockProgram<{ kind: "gaussian_blur"; sigma: number }>({
    program: [{ kind: "gaussian_blur", sigma: 1 }],
    blockKinds: [
      {
        kind: "gaussian_blur",
        label: "gaussian_blur",
        args: "sigma",
        defaults: () => ({ kind: "gaussian_blur", sigma: 1 }),
        params: (block) => [
          { key: "sigma", value: block.sigma, min: 0, max: GAUSSIAN_SIGMA_MAX, step: 0.1 },
        ],
      },
    ],
  });
  return current;
}

const sigmaInput = () => document.querySelector<HTMLInputElement>('input[aria-label="sigma"]')!;
const paletteButton = () =>
  document.querySelector<HTMLButtonElement>('.be-palette-block[data-add="gaussian_blur"]')!;

test("shared block parameters constrain typed and stepped values and retain bounds on refresh", () => {
  const editor = load();
  assert.equal(sigmaInput().min, "0");
  assert.equal(sigmaInput().max, String(GAUSSIAN_SIGMA_MAX));
  for (const [typed, expected] of [
    ["1000", GAUSSIAN_SIGMA_MAX],
    ["1e308", GAUSSIAN_SIGMA_MAX],
    ["-5", 0],
  ] as const) {
    const input = sigmaInput();
    input.value = typed;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    assert.equal(input.valueAsNumber, expected);
    editor.refresh();
    assert.equal(sigmaInput().valueAsNumber, expected, "The program must retain the bounded value");
  }
  sigmaInput().closest("label")!.querySelector<HTMLButtonElement>("button")!.click();
  assert.equal(sigmaInput().valueAsNumber, 0);
  sigmaInput().value = String(GAUSSIAN_SIGMA_MAX);
  sigmaInput().dispatchEvent(new Event("input", { bubbles: true }));
  sigmaInput().closest("label")!.querySelectorAll<HTMLButtonElement>("button")[1].click();
  assert.equal(sigmaInput().valueAsNumber, GAUSSIAN_SIGMA_MAX);
});

test("reinitializing a block program replaces stale shared palette labels and callbacks", () => {
  load();
  assert.equal(paletteButton().querySelector(".bp-name")!.textContent, "gaussian_blur");
  assert.equal(paletteButton().querySelector(".bp-args")!.textContent, "sigma");
  for (const [language, label] of [
    ["ja", "別の教材の処理"],
    ["en", "another lesson's operation"],
  ] as const) {
    current?.dispose();
    current = undefined;
    let staleCalls = 0;
    setupPalette(
      [
        {
          id: "gaussian_blur",
          name: label,
          args: "different arguments",
          onAdd: () => staleCalls++,
        },
      ],
      "",
    );
    assert.equal(paletteButton().querySelector(".bp-name")!.textContent, label);
    assert.equal(paletteButton().querySelector(".bp-args")!.textContent, "different arguments");
    setLang(language);
    load();
    assert.equal(paletteButton().querySelector(".bp-name")!.textContent, "gaussian_blur");
    assert.equal(paletteButton().querySelector(".bp-args")!.textContent, "sigma");
    const before = document.querySelectorAll("#be-program > li").length;
    paletteButton().click();
    assert.equal(document.querySelectorAll("#be-program > li").length, before + 1);
    assert.equal(document.querySelectorAll('[data-add="gaussian_blur"]').length, 1);
    assert.equal(staleCalls, 0);
  }
  load();
  assert.equal(paletteButton().querySelector(".bp-name")!.textContent, "gaussian_blur");
  assert.equal(paletteButton().querySelector(".bp-args")!.textContent, "sigma");
});

test("reconfiguring a palette replaces its old callback", () => {
  let oldAdds = 0;
  let newAdds = 0;
  setupPalette(
    [{ id: "gaussian_blur", name: "old", args: "old args", onAdd: () => oldAdds++ }],
    "",
  );
  setupPalette(
    [{ id: "gaussian_blur", name: "new", args: "new args", onAdd: () => newAdds++ }],
    "",
  );
  paletteButton().click();
  assert.equal(oldAdds, 0);
  assert.equal(newAdds, 1);
});
