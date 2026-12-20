// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { Storage } from "happy-dom";
import {
  DEFAULT_ROBOT_COLOR,
  getRobotColor,
  restoreRobotColor,
  setRobotColor,
} from "../src/core/robot_color";
import { StorageKeys } from "../src/core/storage";
import { drawRobotBody } from "../src/lib/draw";
import { drawRaceCarBody } from "../src/lib/stage_actors";

// Sample the last fill at each point on the resting robot.
function paint(color?: string, flash = 0, racing = false) {
  const points = { shell: [0, 0], shade: [0, 7], eye: [2, -3], cheek: [6, 1], marker: [10, 0] };
  const colors: Record<string, string> = {};
  const ctx = {
    fillStyle: "",
    save() {},
    restore() {},
    translate() {},
    fillRect(x: number, y: number, w: number, h: number) {
      for (const [name, [u, v]] of Object.entries(points)) {
        if (x <= u && u < x + w && y <= v && v < y + h) colors[name] = this.fillStyle;
      }
    },
  };
  const context = ctx as unknown as CanvasRenderingContext2D;
  if (racing) {
    drawRaceCarBody(
      context,
      {
        isPlayer: true,
        bodyColor: DEFAULT_ROBOT_COLOR,
        outline: "#2d2540",
        accent: "#075f93",
      },
      0,
      color,
    );
  } else drawRobotBody(context, flash, 0, color);
  return colors;
}

test("the original cream palette and collision flash survive custom paint", () => {
  assert.deepEqual(paint(), {
    shell: "#fef3e8",
    shade: "#e8d5c4",
    eye: "#2d2540",
    cheek: "#f7a8c4",
    marker: "#7dd3fc",
  });
  assert.deepEqual(paint("#308c72", 0.2), {
    shell: "#fda4af",
    shade: "#fb7185",
    eye: "#5e1f3e",
    cheek: "#fb7185",
    marker: "#fb7185",
  });
  assert.equal(paint("#308c72").shell, "#308c72");
});

test("custom paint cannot hide the forward marker or the cheeks", () => {
  for (const color of ["#7dd3fc", "#075f93", "#f7a8c4", "#f7a6b5", "#94c6ed"]) {
    const body = paint(color);
    assert.notEqual(body.marker, color);
    assert.notEqual(body.cheek, color);
    assert.notEqual(paint(color, 0, true).marker, color);
  }
});

test("black and white paint retain contrasting eyes", () => {
  const black = paint("#000000");
  const white = paint("#ffffff");
  assert.equal(black.shell, "#000000");
  assert.equal(white.shell, "#ffffff");
  assert.equal(black.eye, "#f4f8ff");
  assert.equal(white.eye, "#2d2540");
});

test("the saved paint is independent of theme and invalid values restore cream", (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Storage();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
    restoreRobotColor();
  });
  storage.setItem(StorageKeys.theme, "light");
  restoreRobotColor();
  assert.equal(getRobotColor(), DEFAULT_ROBOT_COLOR);
  setRobotColor("#A032CD");
  setRobotColor("invalid");
  assert.equal(storage.getItem(StorageKeys.robotColor), "#a032cd");
  assert.equal(storage.getItem(StorageKeys.theme), "light");
  assert.equal(paint().shell, "#a032cd");
  assert.equal(paint(DEFAULT_ROBOT_COLOR).shell, "#fef3e8");
  storage.setItem(StorageKeys.robotColor, "#85dcff");
  restoreRobotColor();
  assert.equal(getRobotColor(), "#85dcff");
  storage.setItem(StorageKeys.robotColor, "#xyz123");
  restoreRobotColor();
  assert.equal(getRobotColor(), "#fef3e8");
});
