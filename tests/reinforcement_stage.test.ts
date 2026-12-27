// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
// DOM lifecycle tests, not browser layout or visual verification. Vite loads the
// actual stage and CSS imports; Happy DOM supplies events and HTML interfaces.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, LAB_GLOBALS } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { GameContext, Stage, TopicReading } from "../src/types";
import { createReinforcementTrainer, RL_BONUS, RL_EPISODES } from "../src/lib/reinforcement_model";

let browser: TestBrowser;
let server: ViteDevServer;
let makeStage: () => Stage;
let setLang: (lang: "ja" | "en") => void;
let stage: Stage;
let context: GameContext;
let awardCalls: Array<{ stars: number; message: string }>;
let statuses: string[];
let canvasText: string[];
let messages: { topic: string; msg: string; reading?: TopicReading }[];
let scrolls = 0;

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(LAB_GLOBALS);
  server = await createTestServer();
  const module = await server.ssrLoadModule("/src/stages/lesson/reinforcement_learning.ts");
  makeStage = module.makeReinforcementLearning;
  setLang = (await server.ssrLoadModule("/src/i18n/index.ts")).setLang;
  browser.HTMLElement.prototype.scrollIntoView = () => {
    scrolls++;
  };
});

beforeEach(() => {
  document.body.innerHTML =
    '<aside id="lesson-brief"><div id="lesson-star-target"></div></aside><div id="scene"><canvas id="game" width="800" height="500"></canvas><div id="clear-overlay"></div></div><div id="overlay"></div><div id="stage-controls-dock" hidden></div>';
  setLang("en");
  awardCalls = [];
  statuses = [];
  canvasText = [];
  messages = [];
  scrolls = 0;
  // Canvas drawing is a smoke test only; no pixel or layout assertions are made.
  const canvasContext = new Proxy(
    { fillText: (value: string) => canvasText.push(value) },
    {
      get(target, key) {
        return Reflect.get(target, key) ?? (() => {});
      },
      set(target, key, value) {
        return Reflect.set(target, key, value);
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  const noop = () => {};
  context = {
    canvas: document.getElementById("game") as HTMLCanvasElement,
    ctx: canvasContext,
    keys: new Set<string>(),
    overlay: document.getElementById("overlay")!,
    setStatus: (text: string) => statuses.push(text),
    setHud: noop,
    showClear: noop,
    awardStars: (stars: number, message: string) => awardCalls.push({ stars, message }),
    setTimeout: noop,
    shake: noop,
    crash: noop,
    publish: (topic: string, msg: string, reading?: TopicReading) =>
      messages.push({ topic, msg, reading }),
    sfx: {},
    ghost: {},
    getBestTime: () => undefined,
  } as unknown as GameContext;
  stage = makeStage();
  stage.init(context);
  stage.draw();
});

afterEach(() => stage?.dispose());

after(async () => {
  await browser?.dispose(server);
});

const panel = () => document.querySelector<HTMLElement>(".reinforcement-lab")!;
const element = <T extends HTMLElement = HTMLElement>(name: string): T =>
  panel().querySelector<T>(`[data-rl="${name}"]`)!;
const quiz = () => document.querySelector<HTMLDetailsElement>("#lesson-star-target #guided-quiz")!;
const button = (action: string) =>
  action.startsWith("answer-")
    ? quiz().querySelector<HTMLButtonElement>("#guided-quiz-1-" + action.at(-1))!
    : panel().querySelector<HTMLButtonElement>(`button[data-action="${action}"]`)!;
const visible = (node: HTMLElement) => !node.closest("[hidden]");
function assertNextStep(expected: RegExp): void {
  const hint = document.querySelector("#lesson-star-target .lesson-progress p")!.textContent!;
  assert.match(hint, expected);
  if (visible(element("results"))) assert.equal(element("next-goal").textContent, hint);
}
function click(action: string): void {
  const target = button(action);
  assert.ok(target, `Missing action ${action}`);
  assert.equal(visible(target), true, `Action ${action} must be visible`);
  assert.equal(target.disabled, false, `Action ${action} must be enabled`);
  target.click();
}
function frames(count: number): void {
  for (let i = 0; i < count; i++) stage.update(0.1);
  stage.draw();
}
function until(predicate: () => boolean, maxFrames = 600): void {
  for (let i = 0; i < maxFrames && !predicate(); i++) stage.update(0.1);
  stage.draw();
  assert.ok(predicate(), "Stage did not reach the expected state within the frame budget");
}
function train(): void {
  click("train");
  until(() => visible(button("compare")), 21);
  assert.match(element("learning-summary").textContent!, /600/);
}
function compare(): void {
  click("compare");
  // Full evaluation is synchronous; only the short optional preview is animated.
  assert.equal(visible(element("results")), true);
  assert.equal(visible(element("live-comparison")), true);
  assert.match(element("run-details").textContent!, /1:.*2:.*3:/);
  assert.equal(element("cards").querySelectorAll(".rl-result-card").length, 2);
  click("show-results");
  assert.equal(visible(button("show-results")), false);
  stage.draw();
}
function completedExperiment(): void {
  train();
  compare();
}

function payloads(topic: string): Record<string, string>[] {
  return messages
    .filter((m) => m.topic === topic)
    .map(({ msg }) => {
      assert.match(msg, /^data: /);
      const data = JSON.parse(msg.slice(6)) as string;
      return Object.fromEntries(data.split(" ").map((field) => field.split("=")));
    });
}

test("training samples link one real action, observation and reward by episode and step", () => {
  click("bonus");
  assert.equal(messages.length, 0);
  train();
  assert.equal(messages[0].topic, "/rl/config");
  assert.equal(payloads("/rl/config")[0].preset, "bonus");
  const actions = payloads("/rl/action");
  const observations = payloads("/rl/observation");
  const rewards = payloads("/rl/reward");
  assert.ok(actions.length > 1 && actions.length <= 10);
  assert.equal(observations.length, actions.length);
  assert.equal(rewards.length, actions.length);
  const trainer = createReinforcementTrainer("bonus");
  for (const [i, action] of actions.entries()) {
    const episode = Number(action.episode);
    assert.ok(episode > trainer.episode);
    trainer.step(episode - trainer.episode);
    const update = trainer.lastUpdate!;
    const t = update.transition;
    for (const sample of [action, observations[i], rewards[i]]) {
      assert.equal(sample.preset, "bonus");
      assert.equal(sample.episode, String(update.episode));
      assert.equal(sample.step, String(update.step));
    }
    assert.equal(action.action, t.action);
    assert.equal(action.explored, String(update.explored));
    assert.equal(action.cell, `${t.state.x + 1},${t.state.y + 1}`);
    assert.equal(observations[i].from, action.cell);
    assert.equal(observations[i].to, `${t.nextState.x + 1},${t.nextState.y + 1}`);
    assert.equal(Number(rewards[i].star), t.rewards.bonus);
    assert.equal(Number(rewards[i].reward), t.reward);
  }
  assert.equal(trainer.episode, RL_EPISODES);
  const policy = payloads("/rl/policy");
  assert.equal(policy.length, 1);
  const rows = policy[0].grid.split("/");
  assert.equal(rows.length, 5);
  assert.equal(rows[0][3], "#");
  assert.equal(rows[2][6], "G");
  const arrows = { up: "↑", down: "↓", left: "←", right: "→" };
  assert.equal(rows[2][0], arrows[trainer.snapshot()({ x: 0, y: 2 })]);
  assert.equal(payloads("/rl/evaluate").length, 0);
  assert.equal(payloads("/rl/evaluation").length, 0);
});

test("only completed training and a fresh comparison publish policy and evaluation", () => {
  click("train");
  frames(3);
  click("stop");
  assert.equal(payloads("/rl/policy").length, 0);
  completedExperiment();
  assert.deepEqual(
    messages.slice(-2).map((m) => m.topic),
    ["/rl/evaluate", "/rl/evaluation"],
  );
  assert.equal(payloads("/rl/evaluate")[0].starts, "1,1/1,3/1,5");
  assert.equal(payloads("/rl/evaluation")[0].current_success, "3/3");
  const topics = stage.ros2!.state!.topics;
  assert.deepEqual(new Set(messages.map((m) => m.topic)), new Set(topics.map((t) => t.name)));
  for (const { topic, reading } of messages) assert.ok(reading?.ja && reading.en, topic);
  const count = messages.length;
  click("details");
  click("replay");
  frames(40);
  assert.equal(messages.length, count);
});

test("both comparison boards use the published policies and the localized result labels", () => {
  completedExperiment();
  click("change");
  train();
  compare();
  const policies = payloads("/rl/policy");
  assert.equal(policies.length, 2);
  const symbols = policies.flatMap(({ grid }) =>
    grid
      .split("/")
      .flatMap((row, y) =>
        Array.from(row, (symbol, x) =>
          x === RL_BONUS.x && y === RL_BONUS.y ? "★" : symbol,
        ).filter((symbol) => symbol !== "G" && symbol !== "#"),
      ),
  );
  canvasText = [];
  stage.draw();
  assert.deepEqual(
    canvasText.filter((text) => /^[↑→↓←★]$/.test(text)),
    ["★", "★"],
  );
  click("details");
  for (const lang of ["en", "ja"] as const) {
    setLang(lang);
    canvasText = [];
    stage.draw();
    assert.deepEqual(
      canvasText.filter((text) => /^[↑→↓←★]$/.test(text)),
      symbols,
    );
    const headings = Array.from(element("cards").querySelectorAll("h4"), (h) => h.textContent);
    assert.deepEqual(headings, lang === "en" ? ["Previous", "Current"] : ["前回", "今回"]);
    for (const heading of headings) assert.ok(canvasText.includes(heading!));
  }
});

test("600 trials finish within 2.1 simulated seconds and all three results appear immediately", () => {
  assert.equal(visible(button("train")), true);
  assert.equal(visible(button("compare")), false);
  assert.equal(visible(button("finish")), false);
  completedExperiment();
  const cards = Array.from(element("cards").querySelectorAll(".rl-result-card"));
  assert.equal(cards.length, 2);
  assert.match(cards[0].textContent!, /Goals reached 0\/3/);
  assert.match(cards[1].textContent!, /Goals reached 3\/3/);
  assert.match(element("run-details").textContent!, /1:.*2:.*3:/);
  assert.ok(canvasText.includes("Same start 1 / 3"));
  assert.equal(visible(element("live-comparison")), true);
  assert.equal(visible(element("details")), false);
  click("details");
  click("answer-a");
  assert.match(quiz().textContent!, /Try again/);
  click("finish");
  assert.equal(awardCalls.length, 1);
  assert.equal(awardCalls[0].stars, 1);
  frames(10);
  button("finish").click();
  assert.equal(awardCalls.length, 1);
});

test("the default preview ends after a short first-start excerpt without playing the other starts", () => {
  train();
  click("compare");
  const results = element("cards").textContent;
  assert.equal(visible(element("results")), true);
  assert.equal(visible(button("show-results")), true);
  assert.match(element("live-comparison").textContent!, /first 16 moves of start 1/);
  until(() => !visible(button("show-results")), 35);
  assert.equal(visible(button("pause")), false);
  assert.match(element("live-comparison").textContent!, /Before: 16 moves \/ Rest omitted/);
  assert.match(element("live-comparison").textContent!, /After training: 8 moves \/ Goal reached/);
  canvasText = [];
  frames(100);
  assert.ok(canvasText.includes("Same start 1 / 3"));
  assert.equal(element("cards").textContent, results);
});

function previewPositions() {
  const positions: [number, number][] = [];
  context.ctx.translate = (x, y) => {
    // Exclude the robot sprite's local vertical bob.
    if (x !== 0) positions.push([x, y]);
  };
  stage.draw();
  assert.equal(positions.length, 2);
  return positions;
}

test("pausing a preview freezes the exact position between moves", () => {
  train();
  click("compare");
  const start = previewPositions();
  stage.update(0.1);
  const moving = previewPositions();
  assert.notDeepEqual(moving, start);
  click("pause");
  assert.deepEqual(previewPositions(), moving);
  frames(4);
  assert.deepEqual(previewPositions(), moving);
  click("pause");
  assert.deepEqual(previewPositions(), moving);
  stage.update(0.05);
  assert.notDeepEqual(previewPositions(), moving);
});

test("changing preview speed scales only subsequent updates", () => {
  train();
  click("compare");
  stage.update(0.1);
  stage.update(0.05);
  const normal = previewPositions();
  click("show-results");
  click("details");
  click("replay");
  stage.update(0.1);
  const moving = previewPositions();
  const speed = element<HTMLSelectElement>("speed");
  speed.value = "0.5";
  speed.dispatchEvent(new Event("change"));
  assert.deepEqual(previewPositions(), moving);
  stage.update(0.1);
  assert.deepEqual(previewPositions(), normal);
  speed.value = "2";
  speed.dispatchEvent(new Event("change"));
  assert.deepEqual(previewPositions(), normal);
});

test("only starting training or a preview reveals an offscreen board", () => {
  const board = document.getElementById("game")!;
  board.getBoundingClientRect = () => new browser.DOMRect(0, -260, 320, 200);
  click("train");
  assert.equal(scrolls, 1);
  until(() => visible(button("compare")), 21);
  assert.equal(scrolls, 1);
  click("compare");
  assert.equal(scrolls, 2);
  until(() => !visible(button("show-results")), 35);
  assert.equal(scrolls, 2);
});

test("training and preview finish without taking focus from terminal inspection", () => {
  const terminal = document.createElement("section");
  terminal.id = "ros-terminal";
  terminal.innerHTML = '<input aria-label="Terminal command">';
  document.body.append(terminal);
  const command = terminal.querySelector("input")!;

  click("train");
  command.focus();
  until(() => visible(button("compare")), 21);
  assert.match(element("learning-summary").textContent!, /600/);
  assert.equal(document.activeElement, command);

  click("compare");
  command.focus();
  until(() => !visible(button("show-results")), 35);
  assert.equal(visible(button("finish")), true);
  assert.equal(document.activeElement, command);
});

test("a command palette keeps input ownership when training finishes", () => {
  click("train");
  const palette = document.createElement("div");
  palette.id = "terminal-pad-palette";
  document.body.append(palette);
  const focused = document.activeElement;
  until(() => visible(button("compare")), 21);
  assert.equal(document.activeElement, focused);
});

test("skip ends playback immediately and optional controls replay any chosen starting position", () => {
  train();
  click("compare");
  const records = element("run-details").textContent;
  frames(2);
  click("show-results");
  assert.equal(visible(button("show-results")), false);
  assert.equal(visible(element("results")), true);
  click("details");
  click("case-2");
  assert.equal(visible(button("show-results")), true);
  assert.match(element("live-comparison").textContent!, /moves of start 3/);
  canvasText = [];
  stage.draw();
  assert.ok(canvasText.includes("Same start 3 / 3"));
  click("case-1");
  assert.match(element("live-comparison").textContent!, /moves of start 2/);
  click("show-results");
  click("replay");
  assert.match(element("live-comparison").textContent!, /moves of start 2/);
  until(() => !visible(button("show-results")), 35);
  click("case-0");
  assert.match(element("live-comparison").textContent!, /moves of start 1/);
  click("show-results");
  assert.equal(element("run-details").textContent, records);
  assert.match(element("learning-summary").textContent!, /600/);
});

test("lesson completion is available while the optional preview is still playing", () => {
  train();
  click("compare");
  assert.equal(visible(button("show-results")), true);
  click("finish");
  assert.equal(awardCalls.length, 1);
  assert.equal(awardCalls[0].stars, 1);
  assert.equal(visible(button("show-results")), false);
});

test("changing rewards and retraining remove stale comparison details and compare the learned models", () => {
  completedExperiment();
  click("details");
  assert.ok(element("run-details").textContent);
  click("change");
  assert.equal(visible(element("results")), false);
  assert.equal(visible(element("run-details")), false);
  assert.equal(button("bonus").getAttribute("aria-pressed"), "true");
  click("train");
  assert.equal(element("run-details").textContent, "");
  assert.equal(element("cards").textContent, "");
  frames(4);
  assert.equal(element("run-details").textContent, "");
  until(() => visible(button("compare")));
  assert.equal(element("run-details").textContent, "");
  compare();
  const cards = element("cards").querySelectorAll(".rl-result-card");
  assert.match(cards[0].textContent!, /Previous.*Goals reached 3\/3.*Goal reward/);
  assert.match(cards[1].textContent!, /Current.*Goals reached 0\/3.*Bonus reward/);
  assert.match(element("score-note").textContent!, /scores cannot be directly ranked/);
  assert.match(element("result-note").textContent!, /back and forth to the star/);
  click("finish");
  assert.equal(awardCalls[0].stars, 2);
  assert.equal(
    awardCalls.length,
    1,
    "Failure to reach the goal must not prevent lesson completion",
  );
});

test("reinforcement previews the quiz and opens it from results without opening More details", () => {
  assert.match(quiz().textContent!, /After comparison/);
  assert.equal(button("answer-c").getAttribute("aria-disabled"), "true");
  click("answer-a");
  assert.equal(document.getElementById("quiz-retry")!.hidden, true);
  completedExperiment();
  const shortcut = panel().querySelector<HTMLButtonElement>("[data-open-quiz]")!;
  assert.equal(visible(shortcut), true);
  shortcut.click();
  assert.equal(quiz().open, true);
  assert.equal(visible(element("details")), false);
  assert.equal(button("answer-c").getAttribute("aria-disabled"), "false");
  click("answer-c");
  setLang("ja");
  assert.match(quiz().textContent!, /正解/);
  assert.match(quiz().textContent!, /クリアで★2/);
  click("change");
  completedExperiment();
  assert.match(quiz().textContent!, /クリアで★3/);
  click("finish");
  assert.match(quiz().textContent!, /結果 ★3/);
  assert.equal(button("answer-a").getAttribute("aria-disabled"), "true");
});

test("repeated reflections add only one star and a comparison of reward rules adds another", () => {
  completedExperiment();
  click("details");
  click("answer-c");
  assert.match(quiz().textContent!, /Correct/);
  assert.equal(button("answer-b").getAttribute("aria-disabled"), "true");
  click("answer-b");
  assert.match(quiz().textContent!, /Correct/);
  assert.match(button("finish").textContent!, /★2/);
  click("change");
  completedExperiment();
  assert.match(quiz().textContent!, /Correct/);
  assert.match(button("finish").textContent!, /★3/);
  click("reset");
  click("undo");
  click("finish");
  assert.deepEqual(
    awardCalls.map((entry) => entry.stars),
    [3],
  );
});

test("correcting a wrong reflection keeps two stars until a new attempt", () => {
  completedExperiment();
  click("details");
  click("answer-a");
  assertNextStep(/★2.*quiz correctly or.*other reward.*compare/);
  click("answer-c");
  assertNextStep(/★2.*★3.*Reset lesson and retry/);
  assert.match(button("finish").textContent!, /★2/);
  click("change");
  completedExperiment();
  assertNextStep(/★2.*★3.*Reset lesson and retry/);
  assert.match(quiz().textContent!, /Reset/);
  assert.match(button("finish").textContent!, /★2/);
  click("reset");
  click("undo");
  assert.match(button("finish").textContent!, /★2/);
  click("reset");
  completedExperiment();
  click("details");
  click("answer-c");
  click("change");
  completedExperiment();
  click("finish");
  assert.deepEqual(
    awardCalls.map((entry) => entry.stars),
    [3],
  );
});

test("a missed quiz can still earn a second star by comparing rewards during playback", () => {
  setLang("ja");
  train();
  click("compare");
  panel().querySelector<HTMLButtonElement>("[data-open-quiz]")!.click();
  click("answer-a");
  assert.match(button("finish").textContent!, /★1/);
  assertNextStep(/クイズに正解するか.*発展.*比べると★2/);
  click("change");
  train();
  click("compare");
  assert.match(button("finish").textContent!, /★2/);
  assertNextStep(/★2.*★3.*実習をリセットして再挑戦/);
  assert.equal(document.getElementById("quiz-retry")!.hidden, false);
});

test("changing rewards again guides retraining and comparison while keeping earned stars", () => {
  completedExperiment();
  click("answer-c");
  click("change");
  completedExperiment();
  assert.match(button("finish").textContent!, /★3/);
  click("change");
  assertNextStep(/Learn.*new reward/);
  assert.match(quiz().textContent!, /✓ Correct/);
  assert.doesNotMatch(quiz().textContent!, /unlock the choices|Ready for ★3/);
  click("train");
  assertNextStep(/Wait for training/);
  click("pause");
  assertNextStep(/Resume/);
  setLang("ja");
  assertNextStep(/再開する/);
  click("pause");
  assertNextStep(/終わるまで待ち/);
  until(() => visible(button("compare")));
  assertNextStep(/動きを見る.*3地点/);
  assert.doesNotMatch(quiz().textContent!, /選択肢を押せます|「Lessonを完了」/);
  compare();
  assert.match(quiz().textContent!, /「Lessonを完了」で★3/);
  assert.match(button("finish").textContent!, /★3/);
  click("change");
  assertNextStep(/変更した報酬.*学習する/);
});

test("stopping a fresh training run retains the last completed model", () => {
  completedExperiment();
  click("change");
  click("train");
  frames(5);
  assert.ok(element<HTMLProgressElement>("progress").value > 0);
  click("stop");
  assert.match(element("status").textContent!, /last completed model is retained/);
  assert.match(element("learning-summary").textContent!, /600/);
  assert.equal(visible(element("settings")), true);
  click("cancel-change");
  assert.equal(button("goal").getAttribute("aria-pressed"), "true");
  click("details");
  click("replay");
  click("show-results");
  assert.match(element("cards").textContent!, /Before.*After training/);
  assert.match(element("cards").textContent!, /Goals reached 3\/3/);
});

test("reset and undo restore the completed comparison, reflection, details, and canvas trial", () => {
  completedExperiment();
  click("details");
  click("case-2");
  click("show-results");
  click("answer-c");
  const cards = element("cards").textContent;
  const records = element("run-details").textContent;
  const reflection = quiz().textContent;
  click("reset");
  assert.equal(visible(element("results")), false);
  assert.equal(visible(element("learning")), false);
  assert.equal(element("run-details").textContent, "");
  assert.equal(visible(button("undo")), true);
  click("undo");
  assert.equal(visible(element("results")), true);
  assert.equal(visible(element("details")), true);
  assert.equal(element("cards").textContent, cards);
  assert.equal(element("run-details").textContent, records);
  assert.equal(quiz().textContent, reflection);
  canvasText = [];
  stage.draw();
  assert.ok(canvasText.includes("Same start 3 / 3"));
  assert.equal(visible(button("undo")), false);
});

test("blur pauses training, language rebuild preserves progress, and resume continues", () => {
  click("train");
  frames(5);
  assert.ok(element<HTMLProgressElement>("progress").value > 0);
  window.dispatchEvent(new Event("blur"));
  // The blur refresh also flushes the throttled progress UI to the current trial.
  const count = element<HTMLProgressElement>("progress").value;
  assert.ok(count < 600);
  assert.match(element("status").textContent!, /Paused/);
  frames(10);
  assert.equal(element<HTMLProgressElement>("progress").value, count);
  setLang("ja");
  assert.match(element("status").textContent!, /一時停止中/);
  assert.equal(element<HTMLProgressElement>("progress").value, count);
  assert.equal(document.querySelectorAll(".reinforcement-lab").length, 1);
  click("pause");
  frames(5);
  assert.ok(element<HTMLProgressElement>("progress").value > count);
  click("stop");
  assert.match(element("status").textContent!, /中止しました/);
  setLang("en");
  assert.match(element("status").textContent!, /Stopped/);
});

test("reset during playback restores the already-computed results without restarting the preview", () => {
  train();
  click("compare");
  const records = element("run-details").textContent;
  assert.equal(visible(element("results")), true);
  frames(10);
  stage.reset();
  click("undo");
  assert.equal(visible(element("results")), true);
  assert.equal(element("run-details").textContent, records);
  assert.equal(visible(button("show-results")), false);
  assert.equal(visible(button("compare")), false);
  assert.equal(visible(button("finish")), true);
});

test("re-entering the cached stage starts fresh without undoing the previous visit", () => {
  completedExperiment();
  stage.dispose();
  stage.init(context);
  assert.equal(visible(button("train")), true);
  assert.equal(visible(button("undo")), false);
  assert.equal(visible(element("learning")), false);
  assert.equal(visible(element("results")), false);
  assert.equal(element("cards").textContent, "");
  assert.equal(visible(button("finish")), false);

  train();
  click("reset");
  click("undo");
  assert.equal(visible(button("compare")), true);
  assert.equal(visible(element("results")), false);
});

test("dispose removes the panel and unregisters language and blur reactions", () => {
  click("train");
  frames(3);
  stage.dispose();
  const count = statuses.length;
  assert.equal(document.querySelector(".reinforcement-lab"), null);
  assert.equal(document.getElementById("stage-controls-dock")!.hidden, true);
  window.dispatchEvent(new Event("blur"));
  setLang("ja");
  assert.equal(statuses.length, count);
  assert.equal(document.querySelector(".reinforcement-lab"), null);
});

test("completion preserves review and reset controls while preventing duplicate awards", () => {
  completedExperiment();
  const records = element("cards").textContent;
  click("finish");
  assert.equal(panel().inert, true);
  const completion = document.getElementById("clear-overlay")!;
  assert.ok(completion.parentElement === document.body);
  completion.dispatchEvent(
    new window.CustomEvent("clear-overlay-close", { detail: { reason: "dismiss" } }),
  );
  assert.equal(panel().inert, false);
  assert.equal(visible(button("finish")), false);
  assert.ok(document.activeElement === button("reset"));
  click("details");
  assert.equal(visible(element("details")), true);
  assert.equal(element("cards").textContent, records);
  button("finish").click();
  assert.equal(awardCalls.length, 1);
  click("reset");
  assert.equal(visible(button("train")), true);
  assert.equal(visible(element("results")), false);
  assert.equal(awardCalls.length, 1);
});

test("required before-after comparison stays in place and layout is restored on exit", () => {
  const scene = document.getElementById("scene")!;
  const completion = document.getElementById("clear-overlay")!;
  const dock = document.getElementById("stage-controls-dock")!;
  completedExperiment();
  assert.equal(scrolls, 0);
  assert.match(element("results").textContent!, /core lesson is complete.*Optional/);
  assert.ok(document.activeElement === button("finish"));
  assert.equal(scene.parentElement, dock.parentElement);
  setLang("ja");
  assert.equal(scene.parentElement, dock.parentElement);
  stage.dispose();
  assert.equal(scene.parentElement, document.body);
  assert.equal(dock.parentElement, document.body);
  assert.equal(completion.parentElement, scene);
  assert.equal(document.querySelector(".lab-workbench"), null);
});
