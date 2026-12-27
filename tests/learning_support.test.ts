// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, DOM_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let lesson: typeof import("../src/core/lesson_modal");
let support: typeof import("../src/learning/support");
let lessons: Stage[];
let help: typeof import("../src/core/help");
let guard: typeof import("../src/lib/input_guard");
let input: typeof import("../src/core/input");
let gamepad: typeof import("../src/core/gamepad");
let setLang: (lang: "ja" | "en") => void;
let activeId = "feedforward_controller";
let hint = "RUNを押して動かします。";
let hintReads = 0;
let resets = 0;
let pad: Gamepad;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = {
  get id() {
    return activeId;
  },
  get lessonCmd() {
    return lessons.find((lesson) => lesson.id === activeId)?.lessonCmd ?? "";
  },
  get ros2() {
    return lessons.find((lesson) => lesson.id === activeId)?.ros2;
  },
  learningHint() {
    hintReads++;
    return { ja: hint, en: "Watch the recorded distance." };
  },
} as Stage;

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.requestAnimationFrame = (callback) => {
    callback(0);
    return 0;
  };
  browser.cancelAnimationFrame = () => {};
  browser.installGlobals([
    ...DOM_GLOBALS,
    "history",
    "HTMLButtonElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "HTMLCanvasElement",
    "Event",
    "KeyboardEvent",
    "CustomEvent",
    "IntersectionObserver",
    "ResizeObserver",
    "matchMedia",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]);
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  await server.ssrLoadModule("/src/core/stage_collect.ts");
  const registry = await server.ssrLoadModule("/src/core/stage_def.ts");
  const numbers = registry.getLessonNumbers();
  lessons = registry.getStages().filter((stage: Stage) => numbers.has(stage.id));
  lesson = (await server.ssrLoadModule("/src/core/lesson_modal.ts")) as typeof lesson;
  support = (await server.ssrLoadModule("/src/learning/support.ts")) as typeof support;
  help = (await server.ssrLoadModule("/src/core/help.ts")) as typeof help;
  guard = (await server.ssrLoadModule("/src/lib/input_guard.ts")) as typeof guard;
  input = (await server.ssrLoadModule("/src/core/input.ts")) as typeof input;
  gamepad = (await server.ssrLoadModule("/src/core/gamepad.ts")) as typeof gamepad;
  setLang = (await server.ssrLoadModule("/src/i18n/index.ts")).setLang;
  lesson.setupLessonModal(
    () => activeId,
    () => resets++,
    () => stage,
  );
  help.setupHelp();
  gamepad.setupGamepad({
    resetCurrentStage() {
      resets++;
    },
  });
});

beforeEach(() => {
  help.close();
  lesson.close();
  localStorage.clear();
  localStorage.setItem("robot_audio", "off");
  document.body.classList.remove("stage-menu-open", "stage-loading");
  for (const id of ["intro-screen", "clear-overlay", "allclear-screen"])
    el(id).classList.remove("show");
  activeId = "feedforward_controller";
  hint = "RUNを押して動かします。";
  hintReads = 0;
  resets = 0;
  pad = {
    id: "test",
    connected: true,
    index: 0,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  } as unknown as Gamepad;
  window.dispatchEvent(new Event("gamepaddisconnected"));
  setLang("ja");
  lesson.renderBrief("delivery");
  lesson.renderBrief(activeId);
  el("game").tabIndex = -1;
  el("game").focus();
  input.clearAll();
  input.syncKeys();
});

after(async () => {
  await browser?.dispose(server);
});

test("lesson context is compact; state hints run only when requested and stay current", () => {
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(el<HTMLDetailsElement>("lesson-instructions").open, false);
  assert.ok(el("lesson-observe").textContent);
  const reads = hintReads;
  support.refreshLearningHint();
  assert.equal(hintReads, reads);
  el("lesson-brief-guide").click();
  assert.equal(el("lesson-current-hint").textContent, hint);
  hint = "先頭ブロックの結果を記録しました。";
  support.refreshLearningHint();
  assert.equal(el("lesson-current-hint").textContent, hint);
  assert.equal(resets, 0);
});

test("every Lesson shows its three-star goal without opening instructions or help", () => {
  const target = el("lesson-star-text");
  const lastRow = (id: string) => el(id).querySelector("dl > div:last-child dd")?.textContent;
  for (const { id } of lessons) {
    activeId = id;
    lesson.renderBrief(id);
    assert.equal(target.closest("details, [hidden]"), null, id);
    assert.ok(target.textContent, id);
    const japanese = target.textContent;
    assert.equal(japanese, lastRow("brief-star-goals"), id);
    setLang("en");
    assert.notEqual(target.textContent, japanese, id);
    assert.equal(target.textContent, lastRow("help-star-goals"), id);
    setLang("ja");
  }
  activeId = "pubsub_builder";
  lesson.renderBrief(activeId);
  lesson.open(activeId);
  assert.match(target.textContent!, /クリア前.*2問.*最初/);
  assert.equal(target.textContent, lastRow("intro-star-goals"));
  setLang("en");
  assert.match(target.textContent!, /Before finishing.*both.*first try/);
  assert.equal(target.textContent, lastRow("intro-star-goals"));
  lesson.close();
  activeId = "delivery";
  lesson.renderBrief(activeId);
  assert.equal(el("lesson-star-target").hidden, true);
  assert.equal(target.textContent, "");
});

test("a long Lesson keeps the observation and goal together and returns to the activity after a quiz", (t) => {
  const scroll = t.mock.method(browser, "scrollBy", () => {});
  const measure = (id: string, top: number, height = 0) =>
    t.mock.method(el(id), "getBoundingClientRect", () => new browser.DOMRect(0, top, 320, height));
  measure("lesson-brief", 100);
  measure("lesson-observe", window.innerHeight - 200);
  const goal = measure("lesson-star-target", window.innerHeight + 50, 156);
  support.revealLessonGoals();
  assert.deepEqual(scroll.mock.calls[0].arguments, [0, window.innerHeight - 212]);

  goal.mock.mockImplementation(() => new browser.DOMRect(0, 100, 320, 156));
  support.revealLessonGoals();
  assert.equal(scroll.mock.callCount(), 1);
  goal.mock.mockImplementation(() => new browser.DOMRect(0, -250, 320, 156));
  support.revealLessonGoals();
  assert.deepEqual(scroll.mock.calls[1].arguments, [0, -262]);
});

test("every lesson opens its own ROS graph with each declared node and interface exactly once", () => {
  const toggle = el("lesson-graph-toggle");
  const panel = el("lesson-graph");
  assert.equal(toggle.getAttribute("aria-controls"), panel.id);
  assert.equal(lessons.length, 24);
  for (const { id } of lessons) {
    activeId = id;
    lesson.renderBrief(id);
    assert.ok(!toggle.closest("[hidden]"), id);
    assert.equal(toggle.getAttribute("aria-expanded"), "false", id);
    assert.equal(panel.hidden, true, id);
    toggle.click();
    assert.equal(toggle.getAttribute("aria-expanded"), "true", id);
    assert.equal(panel.hidden, false, id);

    const state = stage.ros2!.state!;
    const expected = [
      ...state.nodes.map((name) => `node:${name}`),
      ...state.topics.map(({ name }) => `topic:${name}`),
      ...(state.services ?? []).map(({ name }) => `service:${name}`),
      ...(state.actions ?? []).map(({ name }) => `action:${name}`),
    ];
    const buttons = panel.querySelectorAll<HTMLButtonElement>("button[data-kind]");
    const actual = [...buttons].map(({ dataset }) => `${dataset.kind}:${dataset.name}`);
    assert.deepEqual(actual.sort(), expected.sort(), id);
    const initial = panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!;
    if (stage.lessonCmd.startsWith("ros2 topic echo ")) {
      assert.equal(initial.dataset.name, stage.lessonCmd.split(" ").at(-1), id);
    } else if (stage.lessonCmd.startsWith("ros2 param ")) {
      assert.equal(initial.dataset.name, "/parameter_events");
    } else if (stage.lessonCmd.endsWith(" list")) {
      assert.equal(initial.dataset.kind, stage.lessonCmd.split(" ")[1], id);
    }
    for (const button of buttons) {
      button.click();
      if (button.dataset.kind === "topic") {
        const endpoint = state.topics.find(({ name }) => name === button.dataset.name)!;
        const connected = [...panel.querySelectorAll<HTMLButtonElement>("button.connected")];
        const peers = [...(endpoint.pub ?? []), ...(endpoint.sub ?? [])];
        assert.deepEqual(
          connected.map((el) => el.dataset.name).sort(),
          [...new Set(peers)].sort(),
          `${id}: highlight all endpoints for ${endpoint.name}`,
        );
        assert.equal(panel.querySelectorAll("svg g.selected").length, peers.length);
      }
      const note = el("lesson-graph-info").querySelector(".ros-note")!.textContent!;
      assert.ok(note.trim(), `${id} missing caption for ${button.dataset.name}`);
      const caption = button.querySelector("span")!.textContent!;
      assert.ok(caption.trim(), `${id} missing button caption for ${button.dataset.name}`);
      assert.ok(button.getAttribute("aria-label")!.includes(caption));
      assert.doesNotMatch(caption + note, /車体/);
      if (button.dataset.kind === "node") {
        assert.equal(button.querySelector("span")!.textContent, note);
      }
    }
    const endpoints = state.topics.flatMap(({ pub, sub }) => [...(pub ?? []), ...(sub ?? [])]);
    assert.equal(panel.querySelectorAll("svg path:not(.ros-request)").length, endpoints.length, id);
    for (const group of panel.querySelectorAll("svg g")) {
      assert.equal(
        group.querySelectorAll("polyline").length,
        group.querySelector(".ros-request") ? 2 : 1,
        id,
      );
    }
    for (const entry of [...(state.services ?? []), ...(state.actions ?? [])]) {
      panel.querySelector<HTMLButtonElement>(`button[data-name="${entry.name}"]`)!.click();
      assert.ok(el("lesson-graph-info").textContent!.includes(entry.type), entry.name);
    }
  }
  activeId = "delivery";
  lesson.renderBrief(activeId);
  assert.ok(toggle.closest("[hidden]"));
  assert.equal(panel.hidden, true);
  assert.equal(resets, 0);
});

test("L2 adds a distance service to L1's velocity link and keeps both node roles distinct", () => {
  activeId = "service_builder";
  lesson.renderBrief(activeId);
  el("lesson-graph-toggle").click();
  const panel = el("lesson-graph");
  const info = el("lesson-graph-info");
  const overview = el("lesson-graph-overview");
  const channel = (name: string) =>
    panel.querySelector<HTMLButtonElement>(`button[data-name="${name}"]`)!;
  const peers = () =>
    [...panel.querySelectorAll<HTMLButtonElement>("button.connected")]
      .map((node) => node.dataset.name)
      .sort();
  assert.equal(channel("/get_distance").getAttribute("aria-pressed"), "true");
  assert.equal(channel("/cmd_vel").getAttribute("aria-pressed"), "false");
  assert.deepEqual(peers(), ["/command_node", "/robot_node"]);
  assert.match(channel("/command_node").textContent!, /速度を指示.*距離を聞く/);
  assert.match(channel("/robot_node").textContent!, /速度指令を受け.*距離を答える/);
  assert.match(info.textContent!, /rsq_interfaces\/srv\/GetDistance/);
  assert.match(info.textContent!, /要求.*target.*goal.*応答.*distance_m.*距離/);
  assert.match(info.textContent!, /初回だけ.*計算後.*答えを返す.*2回目は自動/);
  assert.match(overview.textContent!, /四角.*L1.*Node.*楕円/);
  assert.match(overview.textContent!, /青いTopic.*実線.*移動中.*0\.5秒に1回.*2 Hz.*点1つ/);
  assert.match(overview.textContent!, /黄色いService.*点線.*距離.*答え/);

  setLang("en");
  assert.match(channel("/command_node").textContent!, /Sends speed commands.*asks for distance/);
  assert.match(channel("/robot_node").textContent!, /Receives speed commands.*returns distance/);
  assert.match(info.textContent!, /Client\s+\/command_node/);
  assert.match(info.textContent!, /Server\s+\/robot_node/);
  assert.match(info.textContent!, /request.*target.*response.*distance_m/);
  assert.match(info.textContent!, /first calculation.*Send reply.*second reply is automatic/);
  assert.match(overview.textContent!, /boxes.*nodes from L1.*ovals/);
  assert.match(
    overview.textContent!,
    /blue topic.*solid arrows.*0\.5 seconds.*2 Hz.*dot.*one command/,
  );
  assert.match(overview.textContent!, /yellow service.*dashed arrows.*request and reply/);
  channel("/cmd_vel").click();
  assert.deepEqual(peers(), ["/command_node", "/robot_node"]);
  assert.match(info.textContent!, /Publisher\s+\/command_node/);
  assert.match(info.textContent!, /Subscriber\s+\/robot_node/);
  assert.doesNotMatch(info.textContent!, /Client|Server/);
  channel("/command_node").click();
  assert.deepEqual(peers(), ["/cmd_vel", "/get_distance"]);
  assert.match(info.textContent!, /Client\s+\/get_distance/);
  assert.match(info.textContent!, /Publishes\s+\/cmd_vel/);
  channel("/robot_node").click();
  assert.match(info.textContent!, /Server\s+\/get_distance/);
  assert.match(info.textContent!, /Subscribes\s+\/cmd_vel/);

  activeId = "pubsub_builder";
  lesson.renderBrief(activeId);
  el("lesson-graph-toggle").click();
  assert.match(
    overview.textContent!,
    /\/cmd_vel.*0\.5 seconds.*2 Hz.*moving dot.*one command.*0 m\/s/,
  );
  assert.match(channel("/command_node").textContent!, /Sends speed commands/);
  assert.match(channel("/robot_node").textContent!, /Moves the robot/);
  assert.equal(channel("/get_distance"), null);
  setLang("ja");
  assert.match(overview.textContent!, /0\.5秒に1回.*2 Hz.*\/cmd_vel.*点1つ.*指令1回分.*0 m\/s/);
});

test("L3 distinguishes the navigation action from the teaching log in both languages", () => {
  activeId = "action_builder";
  lesson.renderBrief(activeId);
  el("lesson-graph-toggle").click();
  const info = el("lesson-graph-info");
  const overview = el("lesson-graph-overview");
  const select = (name: string) =>
    el("lesson-graph").querySelector<HTMLButtonElement>(`button[data-name="${name}"]`)!.click();
  assert.match(overview.textContent!, /移動を頼む.*Goal.*受け付け.*Feedback.*Result/);
  select("/navigate_to_pose");
  assert.match(info.textContent!, /nav2_msgs\/action\/NavigateToPose/);
  assert.match(info.textContent!, /\/nav_client.*\/nav_server/);
  select("/action_builder/events");
  assert.match(info.textContent!, /std_msgs\/msg\/String.*教材用/);
  setLang("en");
  assert.match(overview.textContent!, /Send Goal.*accepts.*feedback.*result/);
  assert.match(info.textContent!, /goal_sent.*goal_accepted.*feedback.*result/);
});

test("L2 explains how the client and server use one request and one reply in both languages", () => {
  activeId = "service_builder";
  lesson.renderBrief(activeId);
  el("lesson-brief-guide").click();
  const terms = el("lesson-support-terms");
  assert.match(terms.textContent!, /1回の要求.*1回の応答.*Serviceの名前.*\/get_distance/);
  assert.match(terms.textContent!, /\/command_node のClient.*ゴールまであと何m.*移動を頼/);
  assert.match(terms.textContent!, /\/robot_node のServer.*質問ごとに.*距離.*途中経過/);
  setLang("en");
  assert.match(terms.textContent!, /one request.*one response.*named \/get_distance/);
  assert.match(terms.textContent!, /client in \/command_node.*asks how far.*goal/);
  assert.match(
    terms.textContent!,
    /server in \/robot_node.*replies once.*current distance.*reports progress/,
  );
});

test("the learning graph translates a recorded measurement and keeps the original message available", async () => {
  const monitor = await server.ssrLoadModule("/src/core/topic_monitor.ts");
  const graph = await server.ssrLoadModule("/src/learning/lesson_graph.ts");
  activeId = "vla_lab";
  lesson.renderBrief(activeId);
  monitor.clearLog();
  el("lesson-graph-toggle").click();
  const info = el("lesson-graph-info");
  const details = info.querySelector("details")!;
  assert.match(el("lesson-graph-overview").textContent!, /学習済み/);
  assert.equal(details.hidden, true);
  const payload = 'data: "instruction=red action=left"';
  monitor.publish("/vla/action", payload, { ja: "赤い箱へ左に移動", en: "Moved left to red" });
  graph.refreshLessonGraph();
  assert.equal(details.hidden, false);
  assert.match(info.querySelector(".ros-value")!.textContent!, /赤い箱へ左に移動/);
  details.open = true;
  setLang("en");
  assert.ok(details.open);
  assert.match(info.querySelector(".ros-value")!.textContent!, /Moved left to red/);
  assert.equal(details.querySelector("code")!.textContent, payload);
  monitor.clearLog();
  graph.refreshLessonGraph();
  assert.equal(details.hidden, true);
  assert.doesNotMatch(info.textContent!, /Moved left|instruction=red/);
  const grid = info.querySelector<HTMLElement>(".ros-grid")!;
  monitor.publish("/vla/image", "frame", {
    ja: "カメラ",
    en: "Camera",
    preview: { kind: "rgb8", width: 2, data: [255, 0, 0, 0, 255, 0] },
  });
  el("lesson-graph").querySelector<HTMLButtonElement>('button[data-name="/vla/image"]')!.click();
  assert.equal(grid.hidden, false);
  assert.equal(grid.children.length, 2);
  assert.match(grid.getAttribute("aria-label")!, /\(1, 0\) RGB\(0, 255, 0\)/);
  el("lesson-graph").querySelector<HTMLButtonElement>('button[data-name="/vla_policy"]')!.click();
  assert.equal(grid.hidden, true);
  monitor.clearLog();
});

test("graph selection follows topic history, language changes and keyboard dismissal", async () => {
  const monitor = await server.ssrLoadModule("/src/core/topic_monitor.ts");
  const graph = await server.ssrLoadModule("/src/learning/lesson_graph.ts");
  const toggle = el("lesson-graph-toggle");
  const panel = el("lesson-graph");
  const info = el("lesson-graph-info");
  assert.ok(support.learningSupportControls().includes(toggle));
  toggle.click();
  panel.querySelector<HTMLButtonElement>('button[data-name="/robot/odom"]')!.click();
  assert.match(info.textContent!, /nav_msgs\/msg\/Odometry/);
  assert.doesNotMatch(info.textContent!, /\/feedforward_controller/);
  assert.match(info.textContent!, /この教材では0件/);
  const topic = panel.querySelector<HTMLButtonElement>('button[data-name="/cmd_vel"]')!;
  assert.ok(support.learningSupportControls().includes(topic));
  topic.focus();
  topic.click();
  assert.equal(topic.getAttribute("aria-pressed"), "true");
  assert.match(info.textContent!, /geometry_msgs\/msg\/Twist/);
  assert.match(info.textContent!, /\/feedforward_controller/);
  assert.match(info.textContent!, /\/robot_node/);
  assert.equal(guard.isStageInteractionBlocked(), true);
  assert.equal(guard.isStageSimulationPaused(), false);
  monitor.publish("/cmd_vel", "first command");
  monitor.publish("/cmd_vel", "second <b>command</b>");
  monitor.publish("/robot/odom", "unrelated message");
  graph.refreshLessonGraph();
  assert.ok(topic.classList.contains("recorded"));
  assert.match(info.textContent!, /second <b>command<\/b>/);
  assert.doesNotMatch(info.textContent!, /first command|unrelated message/);
  const japanese = info.textContent;
  setLang("en");
  assert.equal(panel.hidden, false);
  assert.notEqual(info.textContent, japanese);
  assert.match(info.textContent!, /second <b>command<\/b>/);
  monitor.clearLog();
  graph.refreshLessonGraph();
  assert.ok(!topic.classList.contains("recorded"));
  assert.doesNotMatch(info.textContent!, /second <b>command<\/b>/);
  const robot = panel.querySelector<HTMLButtonElement>('button[data-name="/robot_node"]')!;
  assert.match(robot.getAttribute("aria-label")!, /Moves the robot/);
  robot.focus();
  robot.click();
  assert.equal(topic.getAttribute("aria-pressed"), "false");
  assert.match(info.textContent!, /Subscribes\s+\/cmd_vel/);
  assert.match(info.textContent!, /Publishes\s+\/robot\/odom/);
  robot.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(panel.hidden, true);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(resets, 0);
});

test("deeper explanations are optional, localize in place and reset when changing lessons", () => {
  activeId = "service_builder";
  lesson.renderBrief(activeId);
  const details = el<HTMLDetailsElement>("lesson-deepening");
  const summary = details.querySelector("summary")!;
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(details.hidden, false);
  assert.equal(details.open, false);
  assert.match(el("lesson-deepening-text").textContent!, /Executor/i);
  lesson.open(activeId);
  assert.doesNotMatch(el("lesson-learn").textContent!, /Executor|call_async/);
  lesson.close();

  el("lesson-brief-guide").click();
  assert.ok(support.learningSupportControls().includes(summary));
  summary.focus();
  summary.click();
  assert.equal(details.open, true);
  const japanese = el("lesson-deepening-text").textContent;
  setLang("en");
  assert.equal(details.open, true);
  assert.equal(document.activeElement, summary);
  assert.notEqual(el("lesson-deepening-text").textContent, japanese);
  assert.match(el("lesson-deepening-text").textContent!, /Executor/i);

  activeId = "feedforward_controller";
  lesson.renderBrief(activeId);
  assert.equal(details.open, false);
  assert.equal(el("lesson-support").hidden, true);
  assert.doesNotMatch(el("lesson-deepening-text").textContent!, /Executor/i);
  activeId = "delivery";
  lesson.renderBrief(activeId);
  assert.equal(details.hidden, true);
  assert.equal(el("lesson-deepening-text").textContent, "");
  assert.equal(resets, 0);
});

test("lesson introductions localize their flow and dispose the matching gameplay preview", () => {
  activeId = "service_builder";
  lesson.open(activeId);
  const diagram = el("lesson-diagram");
  const canvas = el<HTMLCanvasElement>("lesson-demo-canvas");
  assert.equal(diagram.querySelectorAll(".lesson-flow-step").length, 3);
  const japanese = diagram.textContent;
  assert.equal(canvas.dataset.stageDemo, activeId);
  setLang("en");
  assert.notEqual(
    diagram.textContent,
    japanese,
    "Diagram labels follow a language change in place",
  );
  assert.equal(diagram.querySelectorAll(".lesson-flow-step").length, 3);
  assert.equal(canvas.dataset.stageDemo, activeId);
  lesson.close();
  assert.equal(canvas.dataset.stageDemo, undefined, "Closing removes the active preview");
  assert.equal(resets, 0, "A manually opened guide must preserve the experiment");
});

test("opening the graph immediately on arrival keeps the first-visit prompt out of the way", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  lesson.maybeAutoOpen(activeId, false, { introOpen: false, allclearOpen: false, helpOpen: false });
  el("lesson-graph-toggle").click();
  t.mock.timers.tick(500);
  assert.equal(lesson.isOpen(), false);
  assert.equal(el("lesson-graph").hidden, false);
  el("lesson-graph-toggle").click();
  assert.equal(el("lesson-graph").hidden, true);
  assert.equal(resets, 0);
});

test("a manual explanation cancels its delayed first-visit prompt without resetting the experiment", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  lesson.maybeAutoOpen(activeId, false, {
    introOpen: false,
    allclearOpen: false,
    helpOpen: false,
  });
  t.mock.timers.tick(100);
  el("lesson-brief-guide").click();
  el("lesson-diagram-open").click();
  lesson.dismiss(activeId);
  assert.equal(resets, 0);
  t.mock.timers.tick(500);
  assert.equal(lesson.isOpen(), false, "The dismissed explanation must not reopen on its timer");
});

test("leaving a lesson cancels a pending prompt; a fresh automatic prompt resets only once", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const blockers = { introOpen: false, allclearOpen: false, helpOpen: false };
  lesson.maybeAutoOpen(activeId, false, blockers);
  lesson.close();
  t.mock.timers.tick(500);
  assert.equal(lesson.isOpen(), false, "Closing during a stage change cancels its introduction");

  lesson.maybeAutoOpen(activeId, false, blockers);
  t.mock.timers.tick(220);
  assert.equal(lesson.isOpen(), true);
  setLang("en");
  lesson.dismiss(activeId);
  assert.equal(resets, 1, "The automatic introduction still starts the experiment at zero");
  lesson.maybeAutoOpen(activeId, false, blockers);
  t.mock.timers.tick(500);
  assert.equal(lesson.isOpen(), false, "An already seen introduction stays dismissed");
  assert.equal(resets, 1);
});

test("Lessons retain inline explanations without a separate header guide in either mode", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    activeId = "feedforward_controller";
    lesson.renderBrief(activeId);
    assert.equal(document.getElementById("lesson-toggle"), null);
    assert.equal(el("lesson-brief").hidden, false);
    assert.equal(el("help-toggle").hidden, false);
    assert.equal(document.querySelector<HTMLElement>(".robotics-guide-link")!.hidden, false);

    el("lesson-brief-guide").click();
    el("lesson-diagram-open").focus();
    el("lesson-diagram-open").click();
    assert.equal(lesson.isOpen(), true);
    assert.ok(el("lesson-diagram").childElementCount);
    lesson.dismiss(activeId);
    assert.equal(document.activeElement, el("lesson-diagram-open"));
    assert.equal(resets, 0);

    activeId = "delivery";
    lesson.renderBrief(activeId);
    assert.equal(document.getElementById("lesson-toggle"), null);
    assert.equal(el("lesson-brief").hidden, true);
  }
});

test("switching modes and languages preserves focus on available header controls", () => {
  activeId = "delivery";
  lesson.renderBrief(activeId);
  el("help-toggle").focus();
  activeId = "feedforward_controller";
  lesson.renderBrief(activeId);
  assert.equal(document.activeElement, el("help-toggle"));
  setLang("en");
  assert.equal(document.activeElement, el("help-toggle"));
});

test("Game introductions still open on the first visit without a header guide button", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  activeId = "delivery";
  lesson.renderBrief(activeId);
  lesson.maybeAutoOpen(activeId, false, {
    introOpen: false,
    allclearOpen: false,
    helpOpen: false,
  });
  t.mock.timers.tick(220);
  assert.equal(lesson.isOpen(), true);
  assert.equal(el("lesson-modal").dataset.kind, "game");
  lesson.dismiss(activeId);
  assert.equal(resets, 1, "Dismissing the initial Game explanation starts its timer at zero");
});

test("predict/check is optional; answer and disclosures reset on lesson change", () => {
  el("lesson-brief-guide").click();
  el<HTMLDetailsElement>("lesson-question-details").open = true;
  assert.equal(el("lesson-answer").hidden, true);
  el("lesson-answer-toggle").click();
  assert.equal(el("lesson-answer").hidden, false);
  setLang("en");
  assert.equal(el("lesson-support").hidden, false);
  assert.equal(el("lesson-answer").hidden, false);
  assert.match(el("lesson-current-hint").textContent!, /recorded distance/);
  assert.equal(
    el<HTMLAnchorElement>("lesson-video-link").href,
    "https://www.youtube.com/watch?v=eAEYLMIAbHA&t=266s",
  );
  activeId = "lidar_avoidance";
  lesson.renderBrief(activeId);
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(el("lesson-answer").hidden, true);
  assert.equal(el<HTMLDetailsElement>("lesson-question-details").open, false);
});

test("full term names appear in the introduction and can be reread from the lesson", () => {
  activeId = "lidar_avoidance";
  lesson.renderBrief(activeId);
  lesson.open(activeId);
  assert.equal(el("lesson-terms-section").hidden, false);
  assert.match(el("lesson-intro-terms").textContent!, /Light Detection and Ranging/);
  lesson.dismiss(activeId);
  el("lesson-brief-guide").click();
  assert.match(el("lesson-support-terms").textContent!, /Light Detection and Ranging/);
  assert.equal(resets, 0, "reopening explanations does not reset an experiment");
});

test("image basics introduces the experiment before term names while keeping its glossary accessible", () => {
  activeId = "image_processing";
  for (const lang of ["ja", "en"] as const) {
    lesson.close();
    setLang(lang);
    lesson.renderBrief(activeId);
    lesson.open(activeId);
    assert.equal(el("lesson-terms-section").hidden, true);
    assert.equal(el("lesson-intro-terms").childElementCount, 0);
    lesson.dismiss(activeId);
    el("lesson-brief-guide").click();
    assert.match(el("lesson-support-terms").textContent!, /picture element/);
    assert.match(el("lesson-support-terms").textContent!, /Red, Green, Blue/);
    assert.match(el("lesson-support-terms").textContent!, /Gaussian smoothing/);
  }
  assert.equal(resets, 0);
});

test("video links use the lesson chapter and edition without embedding a player", async () => {
  const { getLessonVideo, LESSON_CHAPTER_STARTS } = await server.ssrLoadModule(
    "/src/learning/lesson_videos.ts",
  );
  assert.equal(Object.keys(LESSON_CHAPTER_STARTS).length, 24);
  const guide = await server.ssrLoadModule("/src/guide/lesson_videos.ts");
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const id of Object.keys(LESSON_CHAPTER_STARTS)) {
      assert.deepEqual(getLessonVideo(id, lang), guide.lessonVideoFor(id));
    }
  }
  setLang("ja");
  lesson.open(activeId);
  assert.equal(
    el<HTMLAnchorElement>("lesson-intro-video").href,
    "https://www.youtube.com/watch?v=bnmi8m8xSAs&t=261s",
  );
  assert.equal(el<HTMLAnchorElement>("lesson-intro-video").target, "_blank");
  assert.equal(el<HTMLAnchorElement>("lesson-intro-video").rel, "noopener");
  assert.equal(document.querySelector("#lesson-modal iframe, #lesson-support iframe"), null);
  assert.equal(getLessonVideo("delivery", "ja"), undefined);
  assert.equal(document.getElementById("lesson-related-link"), null);
  assert.equal(document.getElementById("lesson-review-toggle"), null);
});

test("Service and Behavior Tree links show the current chapter in both lesson views", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const [stage, times] of [
      ["service_builder", { ja: "01:01", en: "01:04" }],
      ["behavior_tree", { ja: "14:21", en: "14:26" }],
    ] as const) {
      activeId = stage;
      lesson.renderBrief(activeId);
      lesson.open(activeId);
      const time = times[lang];
      const [minutes, seconds] = time.split(":").map(Number);
      for (const id of ["lesson-intro-video", "lesson-video-link"]) {
        const link = el<HTMLAnchorElement>(id);
        assert.equal(
          link.textContent,
          `${lang === "ja" ? "動画で見る" : "Watch video"} · ${time} ↗`,
        );
        assert.ok(link.getAttribute("aria-label")!.includes(time));
        assert.equal(new URL(link.href).searchParams.get("t"), `${minutes * 60 + seconds}s`);
      }
    }
  }
});

test("support owns manual input without pausing automatic motion; Escape returns to the canvas", () => {
  el("lesson-brief-guide").focus();
  el("lesson-brief-guide").click();
  assert.equal(guard.isStageInteractionBlocked(), true);
  assert.equal(guard.isStageSimulationPaused(), false);
  el("lesson-question-details")
    .querySelector("summary")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(document.activeElement, el("game"));
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(guard.isStageInteractionBlocked(), false);
});

test("changing lessons moves focus out of support that becomes hidden", () => {
  el("lesson-brief-guide").click();
  el<HTMLDetailsElement>("lesson-question-details").open = true;
  el("lesson-answer-toggle").focus();
  activeId = "lidar_avoidance";
  lesson.renderBrief(activeId);
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(document.activeElement, el("lesson-brief-guide"));
  el("lesson-brief-guide").click();
  el("lesson-diagram-open").focus();
  activeId = "delivery";
  lesson.renderBrief(activeId);
  assert.equal(document.activeElement, el("game"));
});

test("gamepad users can open the graph from lesson help and return with B", () => {
  support.focusLearningSupport();
  function press(index: number) {
    const button = pad.buttons[index] as { pressed: boolean };
    button.pressed = true;
    gamepad.poll();
    button.pressed = false;
    gamepad.poll();
  }
  press(12); // Up
  assert.equal(document.activeElement, el("lesson-graph-toggle"));
  press(0); // A
  assert.equal(el("lesson-graph").hidden, false);
  press(13); // Down through Help to a node
  press(13);
  press(0);
  assert.equal(document.activeElement?.getAttribute("aria-pressed"), "true");
  press(1); // B
  assert.equal(el("lesson-graph").hidden, true);
  assert.equal(document.activeElement, el("game"));
  assert.equal(resets, 0);
});

test("gamepad users can enter help, reach inline support, and dismiss without restarting", () => {
  help.open();
  assert.equal(document.activeElement, el("help-learning-open"));
  (pad.buttons[0] as { pressed: boolean }).pressed = true;
  gamepad.poll();
  assert.equal(help.isOpen(), false);
  assert.equal(el("lesson-support").hidden, false);
  assert.equal(document.activeElement, el("lesson-brief-guide"));
  (pad.buttons[0] as { pressed: boolean }).pressed = false;
  gamepad.poll();
  (pad.buttons[13] as { pressed: boolean }).pressed = true;
  gamepad.poll();
  assert.equal(document.activeElement?.tagName, "SUMMARY");
  (pad.buttons[13] as { pressed: boolean }).pressed = false;
  gamepad.poll();
  (pad.buttons[1] as { pressed: boolean }).pressed = true;
  (pad.buttons[9] as { pressed: boolean }).pressed = true;
  gamepad.poll();
  gamepad.poll();
  assert.equal(document.activeElement, el("game"));
  assert.equal(resets, 0);
});
