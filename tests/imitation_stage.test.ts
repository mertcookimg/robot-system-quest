// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { LAB_GLOBALS, TestBrowser } from "./helpers/browser";
import { createTestServer } from "./helpers/vite";
import type { GameContext, Stage } from "../src/types";
import type { Action } from "../src/lib/imitation/lab";

async function setup(t: TestContext) {
  const browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(LAB_GLOBALS);
  const server = await createTestServer();
  t.after(() => browser.dispose(server));
  document.body.innerHTML =
    '<aside id="lesson-brief"><div id="lesson-star-target"></div></aside><section><canvas></canvas></section><div id="stage-controls-dock"></div>';
  const { setLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  const { makeImitationLearning } = await server.ssrLoadModule(
    "/src/stages/lesson/imitation_learning.ts",
  );
  setLang("en");
  const stage: Stage = makeImitationLearning();
  const awards: number[] = [];
  const commands: string[] = [];
  const records: string[] = [];
  const labels: string[] = [];
  let hud: string[] = [];
  const canvas = document.querySelector("canvas")!;
  const keys = new Set<string>();
  const ctx = new Proxy(
    {
      canvas,
      measureText: (s: string) => ({ width: s.length * 7 }),
      fillText: (s: string) => labels.push(s),
    },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D;
  const panel = () => document.querySelector<HTMLElement>(".imitation-lab")!;
  function click(action: Action | "answer-a" | "answer-b" | "answer-c") {
    if (action.startsWith("answer-")) {
      document.getElementById("guided-quiz-1-" + action.at(-1))!.click();
      return;
    }
    const targets = panel().querySelectorAll<HTMLButtonElement>(`[data-action="${action}"]`);
    const button = [...targets].find((b) => !b.disabled && !b.closest("[hidden]"));
    assert.ok(button, `Expected a visible, enabled ${action} button`);
    button.click();
  }
  function frames(n: number) {
    for (let i = 0; i < n; i++) stage.update(0.1);
  }
  function runToCompletion(action: "start" | "train" | "compare") {
    click(action);
    for (let frame = 0; frame < 800 && panel().dataset.mode !== "idle"; frame++) stage.update(0.1);
    assert.equal(panel().dataset.mode, "idle", `${action} did not finish`);
  }
  stage.init({
    awardStars: (stars: number) => awards.push(stars),
    canvas,
    ctx,
    keys,
    setStatus() {},
    setHud(lines) {
      hud = lines;
    },
    publish(topic, msg) {
      if (topic === "/imitation/manual_cmd") commands.push(msg);
      if (topic === "/imitation/data") records.push(msg);
    },
  } as GameContext);
  function draw() {
    labels.length = 0;
    stage.draw();
    return { labels: [...labels], hud };
  }
  function recordSteering(directions = ["arrowup", "arrowdown"]) {
    click("start");
    frames(40);
    for (const direction of directions) {
      keys.add(direction);
      frames(3);
      keys.delete(direction);
    }
    frames(100);
    assert.equal(panel().dataset.mode, "idle");
  }
  return {
    stage,
    keys,
    commands,
    records,
    panel,
    click,
    frames,
    runToCompletion,
    recordSteering,
    draw,
    setLang,
    awards,
  };
}

for (const expected of [1, 2, 3]) {
  test(`imitation awards ${expected} stars for completed comparisons and reflection`, async (t) => {
    const { stage, panel, click, runToCompletion, recordSteering, awards } = await setup(t);
    try {
      click("manual");
      if (expected === 1) runToCompletion("start");
      else recordSteering();
      runToCompletion("train");
      runToCompletion("compare");
      if (expected >= 2) {
        click("add-recovery");
        runToCompletion("train");
        runToCompletion("compare");
      }
      panel().querySelector<HTMLButtonElement>("[data-open-quiz]")!.click();
      assert.equal(document.querySelector<HTMLDetailsElement>("#guided-quiz")!.open, true);
      assert.equal(panel().querySelector<HTMLElement>(".il-result-details")!.hidden, true);
      if (expected < 3) click("answer-a");
      if (expected === 2) {
        click("answer-b");
        assert.match(document.querySelector("#guided-quiz .quiz-hint")!.textContent!, /Reset/);
      }
      if (expected === 3) {
        click("answer-b");
        assert.equal(
          document.getElementById("guided-quiz-1-c")!.getAttribute("aria-disabled"),
          "true",
        );
        click("answer-c");
        assert.match(
          document.querySelector("#guided-quiz [role=group] [role=status]")!.textContent!,
          /Correct/,
        );
        click("toggle-management");
        click("reset-learning");
        click("undo-reset");
        click("toggle-management");
      }
      const finish = Array.from(
        panel().querySelectorAll<HTMLButtonElement>('[data-action="finish"]'),
      ).find((button) => !button.closest("[hidden]"));
      assert.ok(finish?.textContent?.includes(`★${expected}`));
      assert.deepEqual(awards, []);
      click("finish");
      assert.deepEqual(awards, [expected]);
    } finally {
      stage.dispose();
    }
  });
}

test("imitation previews its quiz before recording, unlocks it after comparison and clears on exit", async (t) => {
  const { stage, panel, click, runToCompletion, recordSteering, setLang } = await setup(t);
  const quiz = document.querySelector<HTMLDetailsElement>("#lesson-star-target #guided-quiz")!;
  const progress = document.querySelector(".lesson-progress")!;
  const answer = document.getElementById("guided-quiz-1-b")!;
  quiz.open = true;
  assert.match(quiz.textContent!, /After comparison/);
  assert.equal(answer.getAttribute("aria-disabled"), "true");
  click("answer-a");
  assert.equal(document.getElementById("quiz-retry")!.hidden, true);
  click("manual");
  recordSteering();
  assert.match(progress.textContent!, /✓ Up/);
  runToCompletion("train");
  runToCompletion("compare");
  assert.equal(answer.getAttribute("aria-disabled"), "false");
  assert.match(progress.textContent!, /Add recovery/);
  setLang("ja");
  assert.match(quiz.textContent!, /回答できます/);
  assert.equal(quiz.open, true);
  assert.equal(panel().querySelector("[data-open-quiz]")!.textContent, "振り返りクイズへ");
  click("answer-b");
  assert.match(quiz.textContent!, /正解/);
  click("add-recovery");
  runToCompletion("train");
  runToCompletion("compare");
  assert.match(progress.textContent!, /✓ 復帰/);
  assert.match(quiz.textContent!, /クリアで★3/);
  assert.match(quiz.textContent!, /「Lessonを完了」/);
  click("edit-data");
  click("toggle-recovery");
  click("close-editor");
  assert.doesNotMatch(quiz.textContent!, /「Lessonを完了」|クリアで★3|選択肢を押せます/);
  assert.match(progress.textContent!, /再学習/);
  assert.match(quiz.textContent!, /✓ 正解/);
  runToCompletion("train");
  assert.match(progress.textContent!, /3コースで走りを比べ/);
  assert.doesNotMatch(quiz.textContent!, /「Lessonを完了」|クリアで★3/);
  runToCompletion("compare");
  assert.match(quiz.textContent!, /クリアで★3/);
  assert.equal(panel().querySelector(".il-next button")!.textContent, "Lessonを完了 ★3");
  stage.reset();
  assert.equal(quiz.open, false);
  assert.equal(answer.getAttribute("aria-disabled"), "true");
  stage.dispose();
  assert.equal(quiz.isConnected, false);
  assert.equal(progress.isConnected, false);
});

test("imitation offers a direct way to fix missing steering even after comparison", async (t) => {
  const { stage, panel, click, recordSteering, runToCompletion, awards } = await setup(t);
  const progress = document.querySelector(".lesson-progress")!;
  const hint = panel().querySelector("[data-next-hint]")!;
  try {
    click("manual");
    recordSteering(["arrowup"]);
    assert.match(progress.textContent!, /Down 0.*Record again/);
    const primary = () => panel().querySelector<HTMLButtonElement>(".il-next .il-primary")!;
    assert.equal(primary().dataset.action, "manual");
    runToCompletion("train");
    assert.match(hint.textContent!, /Record again/);
    runToCompletion("compare");
    assert.match(hint.textContent!, /Record again/);
    assert.equal(primary().textContent, "Record again");
    assert.equal(panel().querySelector(".il-next button"), primary());
    click("manual");
    recordSteering();
    assert.doesNotMatch(hint.textContent!, /Record again/);
    assert.equal(primary().dataset.action, "train");
    runToCompletion("train");
    runToCompletion("compare");
    click("answer-b");
    click("add-recovery");
    assert.match(progress.textContent!, /Retrain/);
    runToCompletion("train");
    runToCompletion("compare");
    assert.match(hint.textContent!, /successful runs/);
    click("finish");
    assert.deepEqual(awards, [3]);
  } finally {
    stage.dispose();
  }
});

test("changing both the recording and recovery data is not a controlled comparison", async (t) => {
  const { stage, click, recordSteering, runToCompletion, awards } = await setup(t);
  try {
    click("manual");
    recordSteering();
    runToCompletion("train");
    runToCompletion("compare");
    click("add-recovery");
    click("edit-data");
    click("manual");
    recordSteering();
    runToCompletion("train");
    runToCompletion("compare");
    click("toggle-results");
    click("answer-b");
    click("finish");
    assert.deepEqual(awards, [2]);
  } finally {
    stage.dispose();
  }
});

test("steering buttons preview key input and count only recorded samples", async (t) => {
  const { stage, panel, click, frames, keys, commands, setLang } = await setup(t);
  try {
    click("manual");
    click("start");
    const up = () => panel().querySelector<HTMLButtonElement>('[data-steer="-1"]')!;
    const down = () => panel().querySelector<HTMLButtonElement>('[data-steer="1"]')!;
    assert.equal(up().getAttribute("aria-keyshortcuts"), "ArrowUp W");
    assert.equal(down().getAttribute("aria-keyshortcuts"), "ArrowDown S");
    assert.equal(up().querySelector("kbd")!.textContent, "W");
    keys.add("w");
    frames(4);
    assert.equal(up().getAttribute("aria-pressed"), "true");
    assert.equal(up().querySelector("small")!.textContent, "Saved 0");
    assert.equal(commands.length, 0);
    frames(31);
    assert.equal(commands.at(-1), "data: -1");
    assert.match(up().textContent!, /Saved [1-9]/);
    keys.add("arrowdown");
    frames(1);
    assert.equal(up().getAttribute("aria-pressed"), "false");
    assert.equal(down().getAttribute("aria-pressed"), "false");
    assert.equal(commands.at(-1), "data: 0");
    keys.delete("w");
    frames(4);
    assert.equal(down().getAttribute("aria-pressed"), "true");
    assert.match(down().textContent!, /Saved [1-9]/);
    keys.clear();
    click("pause");
    assert.equal(down().getAttribute("aria-pressed"), "false");
    assert.equal(down().disabled, true);
    assert.equal(panel().querySelector(".il-live span")!.textContent, "Paused");
    setLang("ja");
    assert.match(down().textContent!, /記録 [1-9]件/);
    assert.equal(up().disabled, true);
    click("pause");
    assert.equal(up().disabled, false);
    assert.equal(panel().querySelector(".il-live span")!.textContent, "操作を記録中");
  } finally {
    stage.dispose();
  }
});

test("steering can be released outside a button without pointer capture", async (t) => {
  const { stage, commands, panel, click, frames } = await setup(t);
  try {
    click("manual");
    click("start");
    frames(32);
    const up = panel().querySelector<HTMLButtonElement>('[data-steer="-1"]')!;
    up.setPointerCapture = () => {
      throw new Error("unsupported");
    };
    const pointer = (type: string) =>
      new window.PointerEvent(type, {
        pointerId: 42,
        pointerType: "touch",
        bubbles: true,
        cancelable: true,
      });
    up.dispatchEvent(pointer("pointerdown"));
    frames(1);
    assert.equal(up.getAttribute("aria-pressed"), "true");
    assert.equal(commands.at(-1), "data: -1");
    window.dispatchEvent(pointer("pointerup"));
    frames(1);
    assert.equal(up.getAttribute("aria-pressed"), "false");
    assert.equal(commands.at(-1), "data: 0");
  } finally {
    stage.dispose();
  }
});

test("pause and language changes release steering, and undo restores a stopped recording", async (t) => {
  const { stage, commands, records, panel, click, frames, setLang } = await setup(t);
  try {
    click("manual");
    click("start");
    frames(32);
    assert.equal(panel().dataset.mode, "manual");
    panel()
      .querySelector<HTMLButtonElement>('[data-steer="-1"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    frames(1);
    assert.equal(commands.at(-1), "data: -1");
    click("pause");
    const count = commands.length;
    const oldRoot = panel();
    setLang("ja");
    assert.equal(oldRoot.isConnected, false);
    assert.equal(panel().dataset.mode, "paused");
    frames(12);
    assert.equal(commands.length, count);
    click("pause");
    frames(25);
    assert.equal(commands[count], "data: 0");
    click("stop");
    assert.match(records.at(-1)!, /recording_stopped/);
    assert.match(panel().querySelector("[data-action-counts]")!.textContent!, /↑ 1・/);
    click("toggle-management");
    click("reset-data");
    assert.equal(panel().dataset.intro, "true");
    click("undo-reset");
    click("toggle-management");
    assert.match(panel().querySelector("[data-action-counts]")!.textContent!, /↑ 1・/);
    click("train");
    assert.equal(panel().dataset.mode, "training");
  } finally {
    stage.dispose();
  }
  assert.equal(panel(), null);
  assert.equal(document.getElementById("stage-controls-dock")!.hidden, true);
});

test("starting a recording brings the controls back beside a visible sticky canvas", async (t) => {
  const { stage, panel, click } = await setup(t);
  const scene = document.querySelector("canvas")!.parentElement!;
  const dock = document.getElementById("stage-controls-dock")!;
  const workbench = panel().closest<HTMLElement>(".lab-workbench")!;
  assert.equal(scene.parentElement, workbench);
  let scrolls = 0;
  try {
    click("manual");
    scene.querySelector("canvas")!.getBoundingClientRect = () =>
      ({ top: 8, bottom: 240 }) as DOMRect;
    workbench.getBoundingClientRect = () => ({ top: -200, bottom: 300 }) as DOMRect;
    workbench.scrollIntoView = () => scrolls++;
    click("start");
    assert.equal(scrolls, 1);
  } finally {
    stage.dispose();
  }
  assert.equal(workbench.isConnected, false);
  assert.equal(scene.nextElementSibling, dock);
});

test("the results screen keeps the completed drive when new work is cancelled or undone", async (t) => {
  const { stage, panel, click, frames, runToCompletion, draw } = await setup(t);
  try {
    click("manual");
    runToCompletion("start");
    runToCompletion("train");
    runToCompletion("compare");
    assert.equal(panel().dataset.hasResults, "true");
    const completed = draw();
    assert.ok(completed.labels.includes("Large starting offset"));

    click("edit-data");
    click("manual");
    click("cancel");
    assert.deepEqual(draw(), completed, "cancelled recording preparation");

    click("edit-data");
    click("toggle-test-options");
    for (const [key, value] of [
      ["comparison", "replay"],
      ["speed", "2"],
    ]) {
      const select = panel().querySelector<HTMLSelectElement>(`[data-${key}]`)!;
      select.value = value;
      select.dispatchEvent(new Event("change"));
    }
    click("close-editor");
    assert.deepEqual(draw(), completed, "settings apply only to the next run");
    click("compare");
    frames(10);
    assert.ok(draw().labels.includes("2×"));
    assert.match(draw().hud.join(" "), /Replay/);
    click("stop");
    assert.deepEqual(draw(), completed, "aborted comparison");
    click("toggle-management");
    click("reset-learning");
    click("undo-reset");
    click("toggle-management");
    assert.deepEqual(draw(), completed, "undo reset");
  } finally {
    stage.dispose();
  }
});

test("cancelling the countdown preserves the data selection until a manual sample is recorded", async (t) => {
  const { stage, panel, click, frames, runToCompletion, draw } = await setup(t);
  try {
    click("manual");
    runToCompletion("start");
    click("edit-data");
    click("recovery");
    click("toggle-recovery");
    click("toggle-manual");
    click("close-editor");
    runToCompletion("train");
    runToCompletion("compare");
    const result = draw();
    assert.equal(panel().dataset.hasResults, "true");

    click("edit-data");
    click("manual");
    click("start");
    frames(10);
    click("stop");
    assert.equal(panel().dataset.hasResults, "true");
    assert.deepEqual(draw(), result);
    click("edit-data");
    const manual = panel().querySelector('[data-action="toggle-manual"]')!;
    assert.equal(manual.getAttribute("aria-checked"), "false");
    click("manual");
    click("start");
    frames(32);
    click("stop");
    assert.equal(manual.getAttribute("aria-checked"), "true");
    assert.equal(panel().dataset.hasResults, "false");
  } finally {
    stage.dispose();
  }
});
