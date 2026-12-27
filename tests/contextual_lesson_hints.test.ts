// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, DOM_GLOBALS } from "./helpers/browser";
import { getLang, setLang } from "../src/i18n/index.ts";
import { createGuidedQuiz, guidedStarGoals } from "../src/lib/guided_stars";
import type { GameContext, Stage } from "../src/types";

let browser: TestBrowser;
let context: GameContext;
let stage: Stage | undefined;
let factories: Record<string, () => Stage>;
let events: string[];
before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals([...DOM_GLOBALS, "Event", "MouseEvent"]);
  factories = {
    pubsub: (await import("../src/stages/lesson/pubsub_builder.ts")).makePubsub,
    service: (await import("../src/stages/lesson/service_builder.ts")).makeService,
    action: (await import("../src/stages/lesson/action_builder.ts")).makeAction,
    params: (await import("../src/stages/lesson/param_tuner.ts")).makeParamTuner,
  };
});
beforeEach(() => {
  document.body.innerHTML = `<aside id="lesson-brief"><p id="lesson-observe"></p><div id="lesson-star-target"></div></aside>
    <canvas width="800" height="500"></canvas><div id="overlay"></div>
    <div id="block-editor"><div class="be-palette"><p id="be-palette-hint"></p></div><ol id="be-program"></ol>
    <p id="be-status"></p><p id="be-program-hint"></p><button id="be-run"></button><button id="be-stop"></button><button id="be-clear"></button></div>`;
  setLang("en");
  events = [];
  const noop = () => {};
  const canvas = document.querySelector("canvas")!;
  canvas.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 500,
    width: 800,
    height: 500,
    toJSON: noop,
  });
  context = {
    canvas,
    ctx: {},
    overlay: document.getElementById("overlay"),
    keys: new Set(),
    setStatus: noop,
    setHud: noop,
    publish: (topic: string, message: string) => events.push(topic + " " + message),
    shake: noop,
    getBestTime: () => undefined,
    setTimeout: noop,
    showClear: noop,
    sfx: new Proxy({}, { get: () => noop }),
    ghost: new Proxy({}, { get: () => noop }),
  } as unknown as GameContext;
});
afterEach(() => {
  stage?.dispose();
  stage = undefined;
});
after(async () => {
  await browser?.dispose();
});
function load(id: string) {
  stage = factories[id]();
  stage.init(context);
  stage.reset();
  return stage;
}
function startConnect() {
  context.canvas.dispatchEvent(
    new MouseEvent("mousedown", { clientX: 330, clientY: 170, bubbles: true }),
  );
}
function endConnect() {
  context.canvas.dispatchEvent(
    new MouseEvent("mouseup", { clientX: 470, clientY: 170, bubbles: true }),
  );
}
function advance(seconds: number) {
  for (let i = 0; i < seconds / 0.05; i++) stage!.update(0.05);
}

test("the five quizzes explain their actual cutoff and show the matching activity tip in both languages", () => {
  for (const [id, en, ja, tipEn, tipJa] of [
    ["pubsub_builder", "finishing the run", "自動クリア前", "connect the circles", "丸をつなぐ"],
    ["service_builder", "Finish L2", "「L2を完了」", "communication choice", "通信方法"],
    ["action_builder", "final Result", "結果（Result）", "Send Goal", "移動を頼む"],
    ["behavior_tree", "second scenario", "2つ目の場面", "without editing", "木を変えず"],
    ["image_processing", "Finish comparing", "「比較を終える」", "smoothing", "平滑化"],
  ] as const) {
    const quiz = createGuidedQuiz(id);
    quiz.mount();
    try {
      for (const lang of ["en", "ja"] as const) {
        setLang(lang);
        for (const goal of guidedStarGoals(id)!.slice(1)) {
          assert.ok(goal.includes(lang === "ja" ? ja : en), goal);
        }
        const summary = document.querySelector("#guided-quiz summary")!;
        assert.ok(summary.textContent!.includes(lang === "ja" ? tipJa : tipEn), id);
      }
    } finally {
      quiz.dispose();
    }
  }
});

test("answers during the trip still count until the robot finishes", () => {
  for (const [id, answers] of [
    ["pubsub", ["a", "c"]],
    ["action", ["c", "b"]],
  ] as const) {
    const awards: number[] = [];
    context.setTimeout = (callback) => callback();
    context.showClear = (stars) => awards.push(stars);
    const current = load(id);
    startConnect();
    endConnect();
    if (id === "action") builderAction("Send Goal").click();
    advance(1);
    document.querySelector<HTMLDetailsElement>("#guided-quiz")!.open = true;
    answers.forEach((choice, i) =>
      document.getElementById(`guided-quiz-${i + 1}-${choice}`)!.click(),
    );
    advance(15);
    assert.deepEqual(awards, [3], id);
    current.dispose();
    stage = undefined;
  }
});

for (const [lesson, answers] of Object.entries({
  pubsub: ["a", "c"],
  service: ["b", "a"],
  action: ["c", "b"],
})) {
  test(
    lesson + " awards three stars for two first-try predictions and completing the activity",
    () => {
      const awards: number[] = [];
      context.setTimeout = (callback) => callback();
      context.showClear = (stars) => awards.push(stars);
      const current = load(lesson);
      const quiz = document.querySelector<HTMLDetailsElement>("#guided-quiz")!;
      for (const solved of [2, 0, 1]) {
        current.reset();
        assert.equal(quiz.open, false);
        assert.match(quiz.querySelector("summary")!.textContent!, /0\/2/);
        quiz.open = true;
        for (const [index, answer] of answers.slice(0, solved).entries()) {
          const button = document.getElementById(`guided-quiz-${index + 1}-${answer}`)!;
          button.click();
          button.click();
        }
        quiz.open = false;
        assert.deepEqual(awards, [], "answers alone cannot complete a lesson");
        startConnect();
        endConnect();
        if (lesson === "action") builderAction("Send Goal").click();
        if (lesson === "service") {
          builderAction("Ask distance").click();
          advance(3);
          builderAction("Send reply").click();
          advance(2);
          builderAction("Move halfway").click();
          advance(5);
          builderChoices("ready")[1].click();
          advance(4);
          builderChoices("review")[1].click();
          builderAction("Finish L2").click();
        }
        advance(15);
        assert.deepEqual(awards.splice(0), [1 + solved]);
      }
    },
  );
}

test("the quiz beside the three-star goal shows progress and retry advice even when collapsed", () => {
  const current = load("pubsub");
  const quiz = document.querySelector<HTMLDetailsElement>("#lesson-star-target #guided-quiz")!;
  const status = () => quiz.querySelector("summary")!.textContent!;
  const answer = (id: string) => {
    quiz.open = true;
    document.getElementById(`guided-quiz-${id}`)!.click();
    quiz.open = false;
  };
  answer("1-a");
  assert.match(status(), /1\/2.*★2.*other one/);
  answer("2-c");
  assert.match(status(), /2\/2.*★3.*finish the lesson/);
  assert.match(status(), /velocity topic/);
  current.reset();
  assert.match(status(), /0\/2.*★1/);
  answer("1-b");
  setLang("ja");
  assert.match(status(), /今回は★2まで.*リセット/);
  current.reset();
  assert.doesNotMatch(status(), /リセット/);
});

test("wrong predictions can be retried and language switches preserve answers and focus", () => {
  const current = load("pubsub");
  const quiz = document.querySelector<HTMLDetailsElement>("#guided-quiz")!;
  quiz.open = true;
  document.getElementById("guided-quiz-1-b")!.click();
  assert.match(quiz.textContent!, /0\/2.*Try again/s);
  assert.match(quiz.textContent!, /Reset the stage to try for ★3/);
  const publisher = document.getElementById("guided-quiz-1-a")!;
  publisher.focus();
  publisher.click();
  setLang("ja");
  assert.equal(document.activeElement, publisher);
  assert.equal(publisher.textContent, "✓ 配信側");
  assert.equal(publisher.getAttribute("aria-pressed"), "true");
  assert.match(quiz.textContent!, /1\/2.*正解/s);
  assert.match(quiz.textContent!, /今回は★2まで/);
  assert.equal(quiz.open, true);
  current.dispose();
  assert.equal(document.getElementById("guided-quiz"), null);
  current.init(context);
  setLang("en");
  publisher.click();
  assert.equal(document.querySelectorAll("#guided-quiz").length, 1);
  assert.match(document.querySelector("#guided-quiz summary")!.textContent!, /0\/2/);
});

test("correcting a wrong prediction caps this run at two stars until stage reset", () => {
  const awards: number[] = [];
  context.setTimeout = (callback) => callback();
  context.showClear = (stars) => awards.push(stars);
  const current = load("pubsub");
  const panel = document.querySelector<HTMLDetailsElement>("#guided-quiz")!;
  for (const miss of [1, 2, 0]) {
    current.reset();
    panel.open = true;
    assert.equal(panel.querySelectorAll("button[aria-pressed]").length, 6);
    if (miss) document.getElementById(`guided-quiz-${miss}-b`)!.click();
    document.getElementById("guided-quiz-1-a")!.click();
    document.getElementById("guided-quiz-2-c")!.click();
    const expected = miss ? 2 : 3;
    assert.match(
      panel.querySelector("summary")!.textContent!,
      new RegExp(`2/2 correct.*★${expected}`),
    );
    startConnect();
    endConnect();
    advance(15);
    assert.deepEqual(awards.splice(0), [expected]);
  }
});

test("a prediction after reaching the goal cannot change a pending award", () => {
  const callbacks: (() => void)[] = [];
  const awards: number[] = [];
  context.setTimeout = (callback) => callbacks.push(callback);
  context.showClear = (stars) => awards.push(stars);
  load("pubsub");
  startConnect();
  endConnect();
  advance(15);
  const answer = document.getElementById("guided-quiz-1-a")!;
  const summary = document.querySelector("#guided-quiz summary")!;
  assert.match(summary.textContent!, /Result ★1.*Answers are now locked/);
  assert.doesNotMatch(summary.textContent!, /on completion/);
  assert.equal(answer.getAttribute("aria-disabled"), "true");
  answer.click();
  assert.equal(answer.getAttribute("aria-pressed"), "false");
  callbacks.forEach((callback) => callback());
  assert.deepEqual(awards, [1]);
});

test("Pub/Sub guidance follows selected endpoint, connection and actual completion without changing state", () => {
  const s = load("pubsub");
  assert.match(s.learningHint!().en, /Not connected/);
  startConnect();
  assert.match(s.learningHint!().en, /One endpoint/);
  endConnect();
  advance(0.3);
  assert.match(s.learningHint!().en, /repeatedly/);
  const snapshot = [...events];
  for (let i = 0; i < 10; i++) s.learningHint!();
  assert.deepEqual(events, snapshot);
  advance(10);
  assert.match(s.learningHint!().en, /reached/);
  s.reset();
  assert.match(s.learningHint!().ja, /まだ接続/);
});

function builderAction(label: string) {
  const buttons = context.overlay.querySelectorAll<HTMLButtonElement>("button.builder-action");
  assert.equal(buttons.length, 1, `Expected only the "${label}" action`);
  const button = buttons[0];
  assert.equal(button.textContent, label);
  assert.equal(button.disabled, false);
  assert.equal(button.closest('[hidden], [aria-disabled="true"]'), null);
  return button;
}

function noBuilderAction() {
  assert.ok(
    !context.overlay.querySelector("button.builder-action"),
    "No standalone action expected",
  );
}

const choiceLabels = {
  ready: {
    en: ["Wait and see", "Ask again"],
    ja: ["待ってみる", "もう一度聞く"],
  },
  review: {
    en: ["One service call", "Stream on a topic"],
    ja: ["Serviceで1回聞く", "Topicで定期配信"],
  },
};

function builderChoices(phase: keyof typeof choiceLabels) {
  noBuilderAction();
  const choices = [...context.overlay.querySelectorAll<HTMLButtonElement>("button.builder-choice")];
  assert.deepEqual(
    choices.map((button) => button.textContent),
    choiceLabels[phase][getLang()],
  );
  return choices;
}

function serviceHud() {
  const hud = new Map<string, string>();
  context.setHud = (lines) => {
    hud.clear();
    for (const line of lines) {
      const [field, value] = line.split(":");
      if (value !== undefined) hud.set(field.trim(), value.trim());
    }
  };
  return (phase: string, ...reply: [] | [replies: number, distance: string]) => {
    assert.equal(hud.get("phase"), phase);
    if (!reply.length) return;
    const [replies, distance] = reply;
    assert.equal(hud.get("replies"), replies + " / 2");
    assert.equal(hud.get("distance_m"), distance);
  };
}

test("L2 connects the same ports as L1 and L3 by either tap order or a half drag", () => {
  const check = serviceHud();
  const s = load("service");
  const initial = s.learningHint!();
  const mouse = (type: string, clientX: number) =>
    context.canvas.dispatchEvent(new MouseEvent(type, { clientX, clientY: 170, bubbles: true }));
  for (const [first, last] of [
    [330, 470],
    [470, 330],
    [330, 400],
  ]) {
    s.reset();
    assert.deepEqual(s.learningHint!(), initial);
    mouse("mousedown", first);
    const selected = s.learningHint!();
    assert.notDeepEqual(selected, initial);
    if (last !== 400) {
      mouse("mouseup", first);
      mouse("mouseleave", first);
      assert.deepEqual(s.learningHint!(), selected, "A completed tap survives touch mouseleave");
      mouse("mousedown", last);
    } else {
      mouse("mousemove", last);
    }
    mouse("mouseup", last);
    advance(0.1);
    check("connected", 0, "—");
    builderAction("Ask distance");
    assert.notDeepEqual(s.learningHint!(), selected);
    assert.equal(events.length, 0);
  }
});

test("Tapping the edge of a large touch target is not a drag on narrow screens", (t) => {
  t.mock.method(window, "matchMedia", () => ({ matches: true }));
  context.canvas.getBoundingClientRect = () => new browser.DOMRect(0, 0, 320, 200);
  const check = serviceHud();
  const s = load("service");
  const initial = s.learningHint!();
  function tap(x: number) {
    for (const type of ["mousedown", "mouseup", "mouseleave"])
      context.canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 68 }));
    advance(0.1);
  }
  // Ports are at CSS x = 132, 188. A stationary tap 24 px from the centre
  // lies inside one touch target but more than 42% of the way to the other.
  for (const [edge, other] of [
    [156, 188],
    [164, 132],
  ]) {
    s.reset();
    tap(edge);
    check("idle", 0, "—");
    assert.notDeepEqual(s.learningHint!(), initial);
    noBuilderAction();
    tap(other);
    check("connected", 0, "—");
    builderAction("Ask distance");
  }
  // L1 allows disconnecting. The centre of the wire must stay tappable
  // even when both enlarged hit areas cover it.
  s.dispose();
  load("pubsub");
  tap(132);
  tap(188);
  tap(160);
  assert.match(
    events.findLast((e) => e.startsWith("/cmd_vel "))!,
    /linear\.x:\s*0\.00 /,
  );
});

test("L2 enlarged touch targets cannot connect the service by tapping the topic", (t) => {
  t.mock.method(window, "matchMedia", () => ({ matches: true }));
  context.canvas.getBoundingClientRect = () => new browser.DOMRect(0, 0, 240, 150);
  const check = serviceHud();
  const s = load("service");
  const initial = s.learningHint!();
  // The rows are only 25.5 CSS px apart, within the 28 px service target.
  for (const x of [99, 141]) {
    for (const type of ["mousedown", "mouseup"])
      context.canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 26 }));
    advance(0.1);
    check("idle", 0, "—");
    assert.deepEqual(s.learningHint!(), initial, "The topic row must not select a service port");
  }
});

test("L2 keeps the first distance reply while driving and updates it only after a second round trip", () => {
  const check = serviceHud();
  let completions = 0;
  context.setTimeout = (callback) => callback();
  context.showClear = () => {
    completions++;
  };
  const s = load("service");
  advance(0.1);
  check("idle", 0, "—");
  noBuilderAction();
  startConnect();
  endConnect();
  advance(5);
  check("connected", 0, "—");
  assert.equal(events.length, 0);
  builderAction("Ask distance");
  setLang("ja");
  const ask = builderAction("距離を聞く");
  ask.click();
  ask.click();
  context.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 400, clientY: 170 }));
  context.canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 400, clientY: 170 }));

  // Check the last 50 ms frame before each boundary. During the second
  // exchange the first reply must remain the most recent measurement.
  function exchange(replies: number, distance: string) {
    const count = events.length;
    for (const [phase, frames] of [
      ["request", 24],
      ["processing", 12],
      ["response", 24],
    ] as const) {
      const manualReply = phase === "response" && replies === 0;
      if (manualReply) {
        check("answer", 0, "—");
        advance(5);
        check("answer", 0, "—");
        builderAction("答えを返す").click();
      }
      // A click changes the phase immediately, but the HUD updates next frame.
      const clicked = phase === "request" || manualReply;
      if (clicked) advance(0.05);
      check(phase, replies, distance);
      noBuilderAction();
      for (let i = clicked ? 1 : 0; i < frames - 1; i++) advance(0.05);
      check(phase, replies, distance);
      assert.equal(events.length, count, "Asking for a distance cannot publish a velocity");
      assert.equal(completions, 0);
      advance(0.05);
    }
  }

  exchange(0, "—");
  check("measured", 1, "6.0");
  advance(5);
  check("measured", 1, "6.0");
  assert.equal(events.length, 0, "The first response must not cause motion");
  builderAction("半分まで進む");
  setLang("en");
  builderAction("Move halfway").click();
  advance(1.5);
  const moving = s.learningHint!();
  assert.ok(events.length > 0);
  check("moving", 1, "6.0");
  noBuilderAction();
  advance(1.45);
  check("moving", 1, "6.0");
  advance(0.05);
  check("ready", 1, "6.0");
  assert.notDeepEqual(s.learningHint!(), moving);
  const stopped = events.length;
  advance(10);
  check("ready", 1, "6.0");
  assert.equal(events.length, stopped);
  assert.equal(completions, 0);

  builderChoices("ready");
  setLang("ja");
  builderChoices("ready")[0].click();
  for (let frame = 1; frame < 60; frame++) {
    advance(0.05);
    check("waiting", 1, "6.0");
    noBuilderAction();
    assert.ok(!context.overlay.querySelector(".builder-choice"));
  }
  advance(0.05);
  check("waited", 1, "6.0");
  advance(5);
  check("waited", 1, "6.0");
  assert.equal(events.length, stopped, "Waiting cannot restart the velocity stream");
  const button = builderAction("もう一度聞く");
  button.click();
  button.click();
  exchange(1, "6.0");
  check("review", 2, "3.0");
  noBuilderAction();
  advance(5);
  check("review", 2, "3.0");
  const question = s.learningHint!();
  builderChoices("review")[0].click();
  advance(0.1);
  check("review", 2, "3.0");
  assert.notDeepEqual(s.learningHint!(), question, "Explain why a single reply is not a stream");
  assert.match(s.learningHint!().ja, /1回.*1つ/);
  assert.equal(completions, 0);
  setLang("en");
  assert.ok(builderChoices("review")[0].classList.contains("is-incorrect"));
  setLang("ja");
  builderChoices("review")[1].click();
  advance(5);
  check("summary", 2, "3.0");
  assert.match(s.learningHint!().ja, /Service.*Topic/);
  assert.ok(!context.overlay.querySelector(".builder-choice"));
  assert.equal(completions, 0, "The learner controls when to leave the summary");
  const finish = builderAction("L2を完了");
  finish.click();
  finish.click();
  advance(5);
  check("done", 2, "3.0");
  noBuilderAction();
  assert.equal(completions, 1);
  assert.equal(events.length, stopped);
});

for (const control of ["Enter", "gamepad A"]) {
  test(control + " requires a new press for a reply, drive, review, completion and Goal", (t) => {
    const keys = context.keys as Set<string>;
    const buttons = Array.from({ length: 16 }, () => ({
      pressed: false,
      touched: false,
      value: 0,
    }));
    if (control === "gamepad A") {
      const descriptor = Object.getOwnPropertyDescriptor(navigator, "getGamepads");
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: () => [{ id: "pad", index: 0, connected: true, axes: [], buttons }],
      });
      t.after(() => {
        if (descriptor) Object.defineProperty(navigator, "getGamepads", descriptor);
        else Reflect.deleteProperty(navigator, "getGamepads");
      });
    }
    const check = serviceHud();
    load("service");
    const press = (seconds: number, key = "enter", button = 0) => {
      if (control === "Enter") keys.add(key);
      else Object.assign(buttons[button], { pressed: true, touched: true, value: 1 });
      advance(seconds);
      keys.delete(key);
      Object.assign(buttons[button], { pressed: false, touched: false, value: 0 });
      advance(0.1);
    };
    const connect = () => {
      press(0.1);
      press(0.1, "arrowright", 15);
      press(5);
    };
    connect();
    check("connected", 0, "—");
    press(5);
    check("answer", 0, "—");
    builderAction("Send reply");
    press(5);
    check("measured", 1, "6.0");
    assert.equal(events.length, 0);
    press(0.1, "backspace", 1);
    check("measured", 1, "6.0");
    press(5);
    check("ready", 1, "6.0");
    const ready = builderChoices("ready");
    if (control === "Enter") {
      press(0.1, "arrowright", 15);
      assert.ok(document.activeElement === ready[1]);
    } else {
      press(5);
      check("waited", 1, "6.0");
      builderAction("Ask again");
    }
    press(3.5);
    check("review", 2, "3.0");
    builderChoices("review");
    const prompt = context.overlay.textContent;
    press(0.1);
    check("review", 2, "3.0");
    assert.notEqual(context.overlay.textContent, prompt, "Review starts at the first option");
    assert.ok(builderChoices("review")[0].classList.contains("is-incorrect"));
    press(0.1, "arrowright", 15);
    assert.ok(document.activeElement === builderChoices("review")[1]);
    press(3);
    check("summary", 2, "3.0");
    builderAction("Finish L2");
    press(0.1);
    check("done", 2, "3.0");

    stage!.dispose();
    events = [];
    load("action");
    connect();
    builderAction("Send Goal");
    assert.equal(events.length, 0);
    press(0.1);
    press(0.1, "backspace", 1);
    press(11);
    assert.equal(events.filter((e) => e.includes("goal_sent")).length, 1);
    assert.equal(events.filter((e) => e.includes("goal_accepted")).length, 1);
    assert.match(events.at(-1)!, /SUCCEEDED/);
  });
}

test("Retry discards pending distance replies, motion and review choices", () => {
  const check = serviceHud();
  const s = load("service");
  const initial = s.learningHint!();
  // Retry during a wait as well as at each step controlled by the learner.
  const steps = [
    ["connected", 0.1],
    ["request", 0.5, "Ask distance"],
    ["processing", 1],
    ["answer", 0.3],
    ["response", 0.5, "Send reply"],
    ["measured", 0.7],
    ["moving", 1, "Move halfway"],
    ["ready", 2],
    ["waiting", 1, "Wait and see"],
    ["waited", 2],
    ["request", 0.5, "Ask again"],
    ["response", 2],
    ["review", 0.5],
    ["summary", 0.1, "Stream on a topic"],
  ] as const;
  for (let stop = 0; stop < steps.length; stop++) {
    startConnect();
    endConnect();
    for (const [, seconds, action] of steps.slice(0, stop + 1)) {
      if (action === "Wait and see") builderChoices("ready")[0].click();
      else if (action === "Stream on a topic") builderChoices("review")[1].click();
      else if (action) builderAction(action).click();
      advance(seconds);
    }
    check(steps[stop][0]);
    s.reset();
    const count = events.length;
    advance(7);
    check("idle", 0, "—");
    assert.deepEqual(s.learningHint!(), initial);
    assert.equal(events.length, count);
    noBuilderAction();
    assert.ok(!context.overlay.querySelector(".builder-choice"));
  }
});

test("L3 sends a single explicit Goal, waits for acceptance, then streams Feedback before the Result", () => {
  let completions = 0;
  context.setTimeout = (callback) => callback();
  context.showClear = () => {
    completions++;
  };
  const s = load("action");
  noBuilderAction();
  const initial = s.learningHint!();
  startConnect();
  assert.notDeepEqual(s.learningHint!(), initial);
  endConnect();
  advance(3);
  assert.equal(events.length, 0);
  builderAction("Send Goal");
  setLang("ja");
  const goal = builderAction("移動を頼む");
  goal.click();
  goal.click();
  advance(0.8);
  noBuilderAction();
  assert.equal(events.length, 1);
  assert.match(events[0], /goal_sent/);
  advance(0.05);
  assert.match(events[1], /goal_accepted/);
  advance(0.25);
  assert.equal(events.length, 2, "No feedback until 0.3 s of execution");
  advance(0.05);
  assert.match(events[2], /feedback.*distance_remaining/);
  assert.match(s.learningHint!().en, /Feedback/);
  advance(0.3);
  assert.match(events[3], /feedback.*distance_remaining/);
  assert.equal(completions, 0);
  advance(10);
  assert.match(events.at(-1)!, /result.*SUCCEEDED/);
  assert.equal(completions, 1);
  assert.match(s.learningHint!().en, /Result/);
});

test("L3 Retry drops the pending Goal, ongoing trip or returning Result", () => {
  const s = load("action");
  const initial = s.learningHint!();
  for (const elapsed of [0.4, 2, 9.6]) {
    startConnect();
    endConnect();
    advance(0.1);
    builderAction("Send Goal").click();
    advance(elapsed);
    assert.ok(!events.some((event) => event.includes("SUCCEEDED")));
    s.reset();
    const count = events.length;
    advance(11);
    assert.deepEqual(s.learningHint!(), initial);
    assert.equal(events.length, count);
    noBuilderAction();
  }
});
test("Parameter guidance distinguishes missing block, ready, running and stopped states", () => {
  const s = load("params");
  assert.match(s.learningHint!().en, /Press RUN/);
  document.getElementById("be-run")!.click();
  advance(0.1);
  assert.match(s.learningHint!().en, /running/);
  document.getElementById("be-stop")!.click();
  assert.match(s.learningHint!().en, /Press RUN/);
  document.getElementById("be-clear")!.click();
  assert.match(s.learningHint!().en, /no settings block/);
});
