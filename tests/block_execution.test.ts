// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, DOM_GLOBALS } from "./helpers/browser";
import { setupBlockProgram } from "../src/lib/block_program.ts";
import { setLang, t } from "../src/i18n/index.ts";
import { guideCopyFor } from "../src/guide/content.ts";
import type { GameContext, Stage } from "../src/types";

let browser: TestBrowser;
let context: GameContext;
let current: Stage | undefined;
let makeParamTuner: () => Stage;
let makeLidarAvoidance: () => Stage;
let makeFeedforwardMission: () => Stage;
let makeFeedbackMission: () => Stage;
let makeFeedforwardController: () => Stage;
let makeFeedbackController: () => Stage;
let makeTfPuzzle: () => Stage;
let clearResults: Array<{ stars: number; stats: string }>;

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals([...DOM_GLOBALS, "Event"]);
  makeParamTuner = (await import("../src/stages/lesson/param_tuner.ts")).makeParamTuner;
  makeLidarAvoidance = (await import("../src/stages/lesson/lidar_avoidance.ts")).makeLidarAvoidance;
  makeFeedforwardMission = (await import("../src/stages/lesson/feedforward_mission.ts"))
    .makeFeedforwardMission;
  makeFeedbackMission = (await import("../src/stages/lesson/feedback_mission.ts"))
    .makeFeedbackMission;
  makeFeedforwardController = (await import("../src/stages/lesson/feedforward_controller.ts"))
    .makeFeedforwardController;
  makeFeedbackController = (await import("../src/stages/lesson/feedback_controller.ts"))
    .makeFeedbackController;
  makeTfPuzzle = (await import("../src/stages/lesson/tf_puzzle.ts")).makeTfPuzzle;
});

beforeEach(() => {
  document.body.innerHTML = `
    <canvas width="800" height="500"></canvas><div id="overlay"></div>
    <div id="block-editor">
      <div class="be-palette"><p id="be-palette-hint"></p></div>
      <ol id="be-program"></ol><p id="be-status"></p><p id="be-program-hint"></p>
      <div class="be-actions">
        <button id="be-run"></button><button id="be-stop"></button><button id="be-clear"></button>
      </div>
    </div>`;
  setLang("en");
  clearResults = [];
  const noop = () => {};
  context = {
    canvas: document.querySelector("canvas")!,
    ctx: {},
    overlay: document.getElementById("overlay")!,
    keys: new Set<string>(),
    setStatus: noop,
    setHud: noop,
    publish: noop,
    shake: noop,
    getBestTime: () => null,
    setTimeout: (callback: () => void) => callback(),
    showClear: (stars: number, stats: string) => clearResults.push({ stars, stats }),
    sfx: new Proxy({}, { get: () => noop }),
    ghost: new Proxy({}, { get: () => noop }),
  } as unknown as GameContext;
  context.awardStars = (stars, stats, _delay, options) => context.showClear(stars, stats, options);
});

afterEach(() => {
  current?.dispose();
  current = undefined;
});

after(async () => {
  await browser?.dispose();
});

function click(selector: string): void {
  const button = document.querySelector<HTMLButtonElement>(selector);
  assert.ok(button, `Missing button: ${selector}`);
  button.click();
}

function load(make: () => Stage): Stage {
  current = make();
  current.init(context);
  return current;
}

function setParameter(index: number, key: string, value: number): void {
  const input = document.getElementById(`be-param-${index}-${key}`) as HTMLInputElement;
  assert.ok(input, `Missing parameter: ${index} ${key}`);
  input.value = String(value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

for (const [lesson, make, runningHint, retryHint] of [
  ["L4", () => makeParamTuner(), /max_speed/, /最高速度/],
  ["L5", () => makeFeedforwardController(), /next RUN/, /duration/],
  ["L6", () => makeFeedforwardMission(), /next RUN/, /曲がる位置/],
  ["L7", () => makeFeedbackController(), /during a run/, /angle/],
  ["L8", () => makeFeedbackMission(), /during a run/, /distance/],
  ["L9", () => makeLidarAvoidance(), /threshold/, /回避を始める距離/],
] as const) {
  test(`${lesson} guides the first run, active controls and retry beside the values`, () => {
    load(make);
    const hint = document.querySelector<HTMLElement>(".be-operation-hint")!;
    assert.equal(hint.nextElementSibling?.id, "be-program");
    assert.match(hint.textContent!, /RUN/);
    click("#be-run");
    assert.match(hint.textContent!, runningHint);
    assert.match(hint.textContent!, /STOP/);
    const input = document.querySelector<HTMLInputElement>("#be-program input")!;
    input.focus();
    setLang("ja");
    assert.equal(document.activeElement, input);
    assert.match(hint.textContent!, /STOP で停止/);
    click("#be-stop");
    assert.match(hint.textContent!, retryHint);
    assert.match(hint.textContent!, /RUN/);
    if (lesson === "L4" || lesson === "L9") {
      click(".be-palette-block");
      assert.match(hint.textContent!, /1つだけ/);
      click(".be-param-step");
      assert.match(hint.textContent!, retryHint);
    }
    click("#be-clear");
    assert.equal(hint.hidden, true);
    assert.match(document.getElementById("be-program-empty")!.textContent!, /BLOCKS.*RUN/);
    click(".be-palette-block");
    assert.equal(hint.hidden, false);
    current!.dispose();
    current = undefined;
    assert.equal(hint.isConnected, false);
  });
}

for (const [operation, selector, expectedValues] of [
  ["add", ".be-palette-block", [1, 2, 3]],
  ["remove", ".be-remove", [2]],
  ["move up", "#be-program > li:nth-child(2) .be-up", [2, 1]],
  ["move down", ".be-down", [2, 1]],
  ["clear", "#be-clear", []],
] as const) {
  test(`structural ${operation} stops execution before changing the program`, () => {
    const program = [
      { kind: "drive", speed: 1 },
      { kind: "drive", speed: 2 },
    ];
    let running = true;
    let stops = 0;
    setupBlockProgram({
      program,
      blockKinds: [
        {
          kind: "drive",
          label: "drive",
          args: "speed",
          defaults: () => ({ kind: "drive", speed: 3 }),
          params: (block) => [{ key: "speed", value: block.speed }],
        },
      ],
      isRunning: () => running,
      onStop: () => {
        assert.deepEqual(
          program.map((block) => block.speed),
          [1, 2],
        );
        running = false;
        stops++;
      },
    });
    click(selector);
    assert.equal(stops, 1);
    assert.equal(running, false);
    assert.deepEqual(
      program.map((block) => block.speed),
      expectedValues,
    );
  });
}

test("numeric inputs and step buttons keep a live run active", () => {
  const program = [{ kind: "drive", speed: 1 }];
  let stops = 0;
  setupBlockProgram({
    program,
    blockKinds: [
      {
        kind: "drive",
        label: "drive",
        args: "speed",
        defaults: () => ({ kind: "drive", speed: 1 }),
        params: (block) => [{ key: "speed", value: block.speed, step: 0.1 }],
      },
    ],
    isRunning: () => true,
    onStop: () => stops++,
  });
  setParameter(0, "speed", 0.5);
  click(".be-param-step:last-child");
  assert.equal(program[0].speed, 0.6);
  assert.equal(stops, 0);
});

test("live image pipelines can keep evaluating after structural edits", () => {
  const program = [{ kind: "filter" }];
  let stops = 0;
  setupBlockProgram({
    program,
    blockKinds: [
      {
        kind: "filter",
        label: "filter",
        args: "",
        defaults: () => ({ kind: "filter" }),
        params: () => [],
      },
    ],
    isRunning: () => true,
    liveStructureEditing: true,
    onStop: () => stops++,
  });
  click(".be-palette-block");
  assert.equal(program.length, 2);
  click(".be-remove");
  assert.equal(program.length, 1);
  assert.equal(stops, 0);
});

function setupFocusProgram() {
  const program = [1, 2, 3, 4].map((speed) => ({ kind: "drive", speed }));
  const handle = setupBlockProgram({
    program,
    blockKinds: [
      {
        kind: "drive",
        label: "drive",
        args: "speed",
        defaults: () => ({ kind: "drive", speed: 1 }),
        params: (block) => [{ key: "speed", value: block.speed }],
      },
    ],
  });
  return { program, handle };
}

function focusAndClick(selector: string): void {
  const button = document.querySelector<HTMLButtonElement>(selector)!;
  button.focus();
  button.click();
}

test("reordering follows the moved block and chooses an enabled action at either boundary", () => {
  const { program } = setupFocusProgram();
  focusAndClick("#be-program > li:nth-child(3) .be-up");
  assert.deepEqual(
    program.map((block) => block.speed),
    [1, 3, 2, 4],
  );
  assert.equal(
    document.activeElement,
    document.querySelector("#be-program > li:nth-child(2) .be-up"),
  );
  (document.activeElement as HTMLButtonElement).click();
  assert.deepEqual(
    program.map((block) => block.speed),
    [3, 1, 2, 4],
  );
  assert.equal(
    document.activeElement,
    document.querySelector("#be-program > li:first-child .be-down"),
  );
  focusAndClick("#be-program > li:nth-child(2) .be-down");
  assert.equal(
    document.activeElement,
    document.querySelector("#be-program > li:nth-child(3) .be-down"),
  );
  (document.activeElement as HTMLButtonElement).click();
  assert.equal(
    document.activeElement,
    document.querySelector("#be-program > li:last-child .be-up"),
  );
  assert.equal((document.querySelector(".be-up") as HTMLButtonElement).disabled, true);
  assert.equal(
    (document.querySelector("#be-program > li:last-child .be-down") as HTMLButtonElement).disabled,
    true,
  );
});

test("deleting focuses the next row, then the preceding row, then a visible palette block", () => {
  const { program } = setupFocusProgram();
  const hiddenPalette = document.createElement("button");
  hiddenPalette.className = "be-palette-block";
  hiddenPalette.style.display = "none";
  document.querySelector(".be-palette")!.prepend(hiddenPalette);
  focusAndClick("#be-program > li:nth-child(3) .be-remove");
  assert.deepEqual(
    program.map((block) => block.speed),
    [1, 2, 4],
  );
  assert.equal(
    document.activeElement,
    document.querySelector("#be-program > li:nth-child(3) .be-remove"),
  );
  (document.activeElement as HTMLButtonElement).click();
  assert.deepEqual(
    program.map((block) => block.speed),
    [1, 2],
  );
  assert.equal(
    document.activeElement,
    document.querySelector("#be-program > li:nth-child(2) .be-remove"),
  );
  (document.activeElement as HTMLButtonElement).click();
  assert.equal(document.activeElement, document.querySelector(".be-remove"));
  (document.activeElement as HTMLButtonElement).click();
  assert.equal(program.length, 0);
  assert.equal(
    document.activeElement,
    document.querySelector('.be-palette-block[data-add="drive"]'),
  );
});

test("numeric edits and refreshes do not move focus away from unrelated controls", () => {
  const { handle } = setupFocusProgram();
  const input = document.getElementById("be-param-1-speed")!;
  input.focus();
  setParameter(1, "speed", 1.5);
  assert.equal(document.activeElement, input);
  const run = document.getElementById("be-run")!;
  run.focus();
  handle.refresh();
  assert.equal(document.activeElement, run);
  click(".be-remove");
  assert.equal(
    document.activeElement,
    run,
    "Programmatic row actions must not steal outside focus",
  );
});

test("stopping a live run before deletion still restores focus after both refreshes", () => {
  load(makeParamTuner);
  click("#be-run");
  focusAndClick(".be-remove");
  assert.equal(document.getElementById("be-status")!.textContent, "stopped");
  assert.equal(
    document.activeElement,
    document.querySelector('.be-palette-block[data-add="drive_params"]'),
  );
});

test("empty-program instructions are translated DOM outside the selectable program rows", () => {
  const { handle } = setupFocusProgram();
  click("#be-clear");
  const empty = document.getElementById("be-program-empty")!;
  assert.equal(empty.hidden, false);
  assert.equal(document.querySelectorAll("#be-program > li").length, 0);
  assert.equal(empty.previousElementSibling, document.getElementById("be-program"));
  assert.match(empty.textContent!, /Add a block from BLOCKS/);
  assert.doesNotMatch(empty.textContent!, /left|←/i);
  setLang("ja");
  handle.refresh();
  assert.match(empty.textContent!, /BLOCKSからブロックを追加/);
  assert.doesNotMatch(empty.textContent!, /左|←/);
  click(".be-palette-block");
  assert.equal(empty.hidden, true);
  handle.dispose();
  assert.equal(document.getElementById("be-program-empty"), null);
});

for (const language of ["ja", "en"] as const) {
  test(`${language}: L9 rejects a second block without interrupting live tuning`, () => {
    setLang(language);
    let status = "";
    context.setStatus = (message) => {
      status = message;
    };
    const stage = load(makeLidarAvoidance);
    setParameter(0, "threshold", 1.2);
    click("#be-run");
    click('.be-palette-block[data-add="lidar_avoid"]');
    assert.equal(document.querySelectorAll("#be-program > li").length, 1);
    assert.equal(
      (document.getElementById("be-param-0-threshold") as HTMLInputElement).value,
      "1.2",
    );
    assert.match(status, language === "ja" ? /1つだけ/ : /one lidar_avoid block/);
    stage.update(0.11);
    assert.ok(document.getElementById("be-status")!.classList.contains("running"));
    const topic = stage.ros2!.state!.topics.find(
      (entry) => entry.type === "sensor_msgs/msg/LaserScan",
    )!.name;
    assert.equal(topic, "/robot/lidar/scan");
    assert.ok(document.getElementById("be-palette-hint")!.textContent!.includes(topic));
    assert.ok(t("lidar_avoidance.lesson.details").includes(topic));
    assert.ok(guideCopyFor(stage).details?.some((paragraph) => paragraph.includes(topic)));
  });

  for (const name of ["L5", "L7"] as const) {
    test(`${language}: ${name} localizes the triangle and practice mode controls`, () => {
      setLang(language);
      let hud: string[] = [];
      context.setHud = (lines) => {
        hud = lines;
      };
      const stage = load(name === "L5" ? makeFeedforwardController : makeFeedbackController);
      const toggle = document.getElementById("be-practice") as HTMLButtonElement;
      assert.ok(toggle);
      assert.match(
        toggle.textContent!,
        language === "ja" ? /三角形チャレンジ/ : /Triangle challenge/,
      );
      assert.match(toggle.title, /1\.4/);
      if (language === "en") assert.doesNotMatch(toggle.title, /[ぁ-んァ-ヶ一-龯]/);
      stage.update(0.01);
      assert.doesNotMatch(hud.join("\n"), /use fwd\/left\/right/);
      if (name === "L5")
        assert.match(hud[0], language === "ja" ? /三角形チャレンジ/ : /triangle challenge/);
      toggle.click();
      assert.match(toggle.textContent!, language === "ja" ? /練習モード/ : /Practice/);
      if (language === "en") assert.doesNotMatch(toggle.title, /[ぁ-んァ-ヶ一-龯]/);
      if (name === "L7") {
        assert.ok(toggle.title.includes("/robot/odometry/odometry"));
        assert.ok(
          guideCopyFor(stage).details?.some((paragraph) =>
            paragraph.includes("/robot/odometry/odometry"),
          ),
        );
      }
    });
  }

  test(`${language}: TF HUD explains the sensor alignment in the selected language`, () => {
    setLang(language);
    let hud: string[] = [];
    context.setHud = (lines) => {
      hud = lines;
    };
    const stage = load(makeTfPuzzle);
    stage.update(0.2);
    const hint = hud.find((line) => line.startsWith("hint:"))!;
    assert.ok(hint);
    assert.match(hint, language === "ja" ? /青いLiDAR/ : /blue LiDAR/);
    if (language === "en") assert.doesNotMatch(hint, /[ぁ-んァ-ヶ一-龯]/);
  });
}

for (const name of ["L4", "L9"] as const) {
  test(`${name} safely removes its last running block and can start again`, () => {
    const stage = load(name === "L4" ? makeParamTuner : makeLidarAvoidance);
    click("#be-run");
    stage.update(0.11);
    const key = name === "L4" ? "max_speed" : "threshold";
    setParameter(0, key, name === "L4" ? 0.5 : 1.2);
    stage.update(0.11);
    assert.ok(document.getElementById("be-status")!.classList.contains("running"));
    click(".be-remove");
    assert.equal(document.querySelectorAll("#be-program > li").length, 0);
    assert.equal(document.getElementById("be-status")!.textContent, "stopped");
    assert.doesNotThrow(() => stage.update(0.2));
    click("#be-run");
    assert.doesNotThrow(() => stage.update(0.2));
    click(".be-palette-block");
    click("#be-run");
    stage.update(0.11);
    assert.ok(document.getElementById("be-status")!.classList.contains("running"));
  });
}

type Program = readonly { kind: string; [key: string]: string | number }[];

function enterProgram(blocks: Program) {
  click("#be-clear");
  blocks.forEach((block, index) => {
    click(`.be-palette-block[data-add="${block.kind}"]`);
    for (const [key, value] of Object.entries(block))
      if (typeof value === "number") setParameter(index, key, value);
  });
}

function setupMission(name: "L6" | "L8"): Stage {
  const stage = load(name === "L6" ? makeFeedforwardMission : makeFeedbackMission);
  const blocks =
    name === "L6"
      ? [
          ...Array.from({ length: 6 }, () => ({
            kind: "cmd_vel",
            linear: 0,
            angular: 0,
            duration: 0,
          })),
          { kind: "cmd_vel", linear: 1, angular: 0, duration: 6.4 },
          { kind: "cmd_vel", linear: 0, angular: -Math.PI / 2, duration: 1 },
          { kind: "cmd_vel", linear: 1, angular: 0, duration: 3.4 },
        ]
      : [
          ...Array.from({ length: 4 }, () => ({ kind: "go_straight", distance: 0, velocity: 1 })),
          { kind: "go_straight", distance: 6.4, velocity: 1 },
          { kind: "turn_right", angle: 90, yawrate: Math.PI / 2 },
          { kind: "go_straight", distance: 3.4, velocity: 1 },
        ];
  enterProgram(blocks);
  return stage;
}

const timed = (linear: number, angular: number, duration: number) => ({
  kind: "cmd_vel",
  linear,
  angular,
  duration,
});
const straight = (distance: number, velocity: number) => ({
  kind: "go_straight",
  distance,
  velocity,
});
const turn = (angle: number, yawrate: number, right = false) => ({
  kind: right ? "turn_right" : "turn_left",
  angle,
  yawrate,
});
const lidar = (threshold: number, fwd_speed: number, turn_speed: number) => ({
  kind: "lidar_avoid",
  threshold,
  fwd_speed,
  turn_speed,
});
const frameRates = [30, 50, 59.94, 60, 120, 144] as const;

const solutions: [string, () => Stage, Program, number][] = [
  [
    "L4",
    () => makeParamTuner(),
    [{ kind: "drive_params", max_speed: 3.85, turn_gain: 4.5, accel: 10 }],
    4.6,
  ],
  [
    "L5",
    () => makeFeedforwardController(),
    Array.from({ length: 3 }, () => [timed(1, 0, 1.4), timed(0, 2.0943951, 1)]).flat(),
    7.2,
  ],
  [
    "L6",
    () => makeFeedforwardMission(),
    [timed(2.5, 0, 2.56), timed(0, -3.14159265, 0.5), timed(2.5, 0, 1.36)],
    4.3,
  ],
  [
    "L7",
    () => makeFeedbackController(),
    Array.from({ length: 3 }, () => [straight(1.4, 1), turn(120, 1.57079633)]).flat(),
    8.2,
  ],
  [
    "L8",
    () => makeFeedbackMission(),
    [straight(6.4, 2.5), turn(90, 3.14159265, true), straight(3.4, 2.5)],
    4.3,
  ],
  ["L9", () => makeLidarAvoidance(), [lidar(1.3, 6.5, 1.8)], 6.9],
];

for (const [name, make, program, seconds] of solutions) {
  test(`${name}: the same inputs have identical scores, times and errors across frame rates`, () => {
    const stage = load(make);
    enterProgram(program);
    let expectedStats: string | undefined;
    for (const fps of [...frameRates, "variable"] as const) {
      stage.reset();
      clearResults.length = 0;
      stage.update(0.007);
      click("#be-run");
      const rate = fps === "variable" ? 60 : fps;
      for (let i = 0; i < rate * (seconds + 1) && !clearResults.length; i++) {
        stage.update(1 / rate + (fps === "variable" ? Math.sin(i) * 0.0005 : 0));
      }
      const label = `${name} at ${fps} fps`;
      assert.equal(clearResults.length, 1, label);
      assert.equal(clearResults[0].stars, 3, label);
      const stats = clearResults[0].stats;
      assert.ok(stats.includes(`<b>${seconds.toFixed(2)} s</b>`), label);
      expectedStats ??= stats;
      assert.equal(stats, expectedStats, label);
    }
  });
}

const shortcuts: [string, () => Stage, Program][] = [
  [
    "L5",
    () => makeFeedforwardController(),
    [timed(1, 0, 1.4), timed(-1, 0, 1.4), timed(0, 1.05, 1), timed(1, 0, 1.4), timed(-1, 0, 1.4)],
  ],
  ["L6", () => makeFeedforwardMission(), [timed(435, -29.3, 1)]],
  [
    "L7",
    () => makeFeedbackController(),
    [straight(1.4, 1), straight(1.4, -1), turn(60, 1), straight(1.4, 1), straight(1.4, -1)],
  ],
  ["L8", () => makeFeedbackMission(), [turn(28, 1, true), straight(7.2, 435)]],
  ["L9", () => makeLidarAvoidance(), [lidar(1, 384, 0.5)]],
];

for (const [name, make, program] of shortcuts) {
  test(`${name}: skipping a triangle edge or jumping a wall cannot earn a star`, () => {
    const stage = load(make);
    enterProgram(program);
    for (const fps of [30, 60, 120, 144]) {
      stage.reset();
      click("#be-run");
      const badge = document.getElementById("be-status")!;
      for (let i = 0; i < fps * 10 && badge.classList.contains("running"); i++)
        stage.update(1 / fps);
      assert.equal(clearResults.length, 0);
      assert.ok(badge.classList.contains("error"));
    }
  });
}

test("L4: the default program demonstrates completion before tuning for the next star", () => {
  const stage = load(makeParamTuner);
  click("#be-run");
  for (let i = 0; i < 35 * 30 && !clearResults.length; i++) stage.update(1 / 30);
  assert.equal(clearResults[0]?.stars, 1);
});

test("L5: fractional ticks and zero durations cannot add motion or extra block time", () => {
  const stage = load(makeFeedforwardController);
  const side = [
    timed(1, 0, 0.005),
    timed(10, 0, 0),
    timed(1, 0, 1.395),
    timed(0, (2 * Math.PI) / 3, 1),
  ];
  enterProgram([...side, ...side, ...side]);
  click("#be-run");
  for (let i = 0; i < 216; i++) stage.update(1 / 30);
  assert.equal(clearResults[0]?.stars, 3);
  assert.ok(clearResults[0].stats.includes("<b>7.20 s</b>"));
  assert.match(clearResults[0].stats, /Closure\s*<b>0\.00 m/);
});

test("L7: a last-tick reversal waits for actual odometry before ending a block", () => {
  const stage = load(makeFeedbackController);
  enterProgram([straight(0.1, 1)]);
  click("#be-run");
  stage.update(0.09);
  setParameter(0, "velocity", -1);
  stage.update(0.01);
  assert.ok(document.getElementById("be-status")!.classList.contains("running"));
  stage.update(0.18);
  assert.equal(document.getElementById("be-status")!.textContent, "adjust and retry");
});

for (const name of ["L4", "L9"] as const) {
  test(`${name}: control messages are published ten times per simulated second after every RUN`, () => {
    const stage = load(name === "L4" ? makeParamTuner : makeLidarAvoidance);
    const topic = name === "L4" ? "/robot/manual_control/cmd_vel" : "/robot/lidar/scan";
    let count = 0;
    context.publish = (name) => {
      if (name === topic) count++;
    };
    for (const fps of [30, 144]) {
      click("#be-run");
      count = 0;
      for (let i = 0; i < fps; i++) stage.update(1 / fps);
      assert.equal(count, 10);
      stage.update(0.08);
      click("#be-stop");
    }
  });
}

for (const name of ["L6", "L8"] as const) {
  test(`${name} scores the executed program's block count`, () => {
    const stage = setupMission(name);
    click("#be-run");
    for (let frame = 0; frame < 3000 && clearResults.length === 0; frame++) stage.update(0.01);
    assert.equal(clearResults.length, 1);
    assert.equal(clearResults[0].stars, 1);
    assert.match(clearResults[0].stats, new RegExp(`Blocks\\s*<b>${name === "L6" ? 9 : 7}</b>`));
  });

  test(`${name} cannot gain stars by deleting blocks during execution`, () => {
    const stage = setupMission(name);
    click("#be-run");
    stage.update(0.01);
    while (document.querySelector(".be-remove")) click(".be-remove");
    for (let frame = 0; frame < 1500; frame++) stage.update(0.01);
    assert.equal(document.getElementById("be-status")!.textContent, "aborted");
    assert.equal(clearResults.length, 0);
  });
}
