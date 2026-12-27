// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
// All-stage shell contracts use the real DOM, stages, parser and topic log.
// Canvas stubs record labels, circles and line endpoints without rendering pixels.
import test, { before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { TestBrowser, LAB_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { Stage, Ros2State } from "../src/types";

const files = (
  await Promise.all(
    ["game", "lesson"].map(async (mode) =>
      (await readdir(new URL(`../src/stages/${mode}/`, import.meta.url)))
        .filter((name) => name.endsWith(".ts"))
        .map((name) => ({ mode, id: name.slice(0, -3) })),
    ),
  )
).flat();
let browser: TestBrowser;
let server: ViteDevServer;
let manager: typeof import("../src/core/stage_manager");
let terminal: typeof import("../src/core/terminal_ui");
let monitor: typeof import("../src/core/topic_monitor");
let timers: typeof import("../src/core/stage_timers");
let clear: typeof import("../src/core/clear_overlay");
let input: typeof import("../src/core/input");
let commands: typeof import("../src/lib/terminal_commands");
let ui: (typeof import("../src/core/dom"))["ui"];
const factories = new Map<string, () => Stage>();
let current: Stage | undefined;
let published: Array<{ topic: string; msg: string }> = [];

type WireDrawing = {
  circles: { x: number; y: number; radius: number }[];
  ends: { x: number; y: number }[];
  captions: { text: string; x: number; y: number }[];
};

function canvasContext(
  canvas: HTMLCanvasElement,
  labels?: string[],
  drawing?: WireDrawing,
): CanvasRenderingContext2D {
  const pixels = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(Math.max(0, width * height * 4)),
  });
  return new Proxy(
    { canvas },
    {
      get(target, key) {
        if (key === "canvas") return target.canvas;
        if (key === "fillText" && drawing)
          return (text: string, x: number, y: number) => drawing.captions.push({ text, x, y });
        if (key === "fillText" && labels) return (text: string) => labels.push(text);
        if (key === "arc" && drawing)
          return (x: number, y: number, radius: number) => drawing.circles.push({ x, y, radius });
        if (key === "lineTo" && drawing)
          return (x: number, y: number) => drawing.ends.push({ x, y });
        if (key === "getImageData")
          return (_x: number, _y: number, w: number, h: number) => pixels(w, h);
        if (key === "createImageData") return pixels;
        if (key === "measureText") return (text: string) => ({ width: text.length * 7 });
        if (String(key).startsWith("create") && String(key).endsWith("Gradient"))
          return () => ({ addColorStop() {} });
        return () => {};
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals([
    ...LAB_GLOBALS,
    "history",
    "Element",
    "HTMLCanvasElement",
    "CustomEvent",
    "PointerEvent",
    "MutationObserver",
    "ResizeObserver",
    "IntersectionObserver",
    "DOMRect",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "getComputedStyle",
    "matchMedia",
  ]);
  browser.HTMLCanvasElement.prototype.getContext = function () {
    return canvasContext(this as unknown as HTMLCanvasElement);
  } as typeof browser.HTMLCanvasElement.prototype.getContext;
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  for (const { mode, id } of files) {
    const module = await server.ssrLoadModule(`/src/stages/${mode}/${id}.ts`);
    factories.set(id, module.default.build);
  }
  manager = (await server.ssrLoadModule("/src/core/stage_manager.ts")) as typeof manager;
  terminal = (await server.ssrLoadModule("/src/core/terminal_ui.ts")) as typeof terminal;
  monitor = (await server.ssrLoadModule("/src/core/topic_monitor.ts")) as typeof monitor;
  timers = (await server.ssrLoadModule("/src/core/stage_timers.ts")) as typeof timers;
  clear = (await server.ssrLoadModule("/src/core/clear_overlay.ts")) as typeof clear;
  input = (await server.ssrLoadModule("/src/core/input.ts")) as typeof input;
  commands = (await server.ssrLoadModule("/src/lib/terminal_commands.ts")) as typeof commands;
  ui = (await server.ssrLoadModule("/src/core/dom.ts")).ui;
  const language = await server.ssrLoadModule("/src/i18n/index.ts");
  language.setLang("en");
  ui.canvas.getBoundingClientRect = () => new DOMRect(0, 0, ui.canvas.width, ui.canvas.height);
  manager.setStages([placeholder()]);
  terminal.setupTerminal({
    getConcept: () => manager.getCurrent().ros2,
    getStageName: () => manager.getCurrent().name,
  });
});

function placeholder(): Stage {
  return {
    id: "shell-fixture",
    name: "Fixture",
    lesson: "",
    lessonCmd: "",
    init() {},
    update() {},
    draw() {},
    reset() {},
    dispose() {},
  };
}

beforeEach(() => {
  published = [];
  current = undefined;
  localStorage.clear();
  localStorage.setItem("robot_audio", "off");
  localStorage.setItem("robot_quest_lesson_seen_v1", JSON.stringify(files.map((file) => file.id)));
  ui.introScreen.classList.remove("show");
  ui.lessonModal.classList.remove("show");
  clear.close();
  input.clearAll();
  input.syncKeys();
});

afterEach(() => {
  timers.clearStageTimeouts();
  terminal.closePadPalette();
  current?.dispose();
  current = undefined;
  monitor.clearLog();
  input.clearAll();
  input.syncKeys();
});

after(async () => {
  await browser?.dispose(server);
});

function load(id: string, labels?: string[], drawing?: WireDrawing): Stage {
  const stage = factories.get(id)!();
  manager.setStages([placeholder(), stage]);
  const game = manager.buildGameContext(ui.canvas, canvasContext(ui.canvas, labels, drawing));
  const publish = game.publish;
  game.publish = (topic, msg) => {
    published.push({ topic, msg });
    publish(topic, msg);
  };
  manager.loadStage(id);
  current = stage;
  return stage;
}

function run(command: string): string[] {
  const before = ui.terminalBody.children.length;
  ui.terminalInput.value = command;
  ui.terminalInput.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  return [...ui.terminalBody.children]
    .slice(before)
    .filter((node) => node.classList.contains("tline-out"))
    .map((node) => node.textContent!);
}

function assertGraph(stage: Stage): Ros2State {
  const state = stage.ros2?.state;
  assert.ok(state, `${stage.id} must declare its simulated graph`);
  assert.equal(new Set(state.nodes).size, state.nodes.length, `${stage.id}: duplicate nodes`);
  assert.equal(new Set(state.topics.map((topic) => topic.name)).size, state.topics.length);
  for (const topic of state.topics) {
    assert.match(topic.name, /^\//);
    assert.match(topic.type, /^[A-Za-z][\w]*\/msg\/[A-Za-z][\w]*$/);
    for (const endpoint of [...(topic.pub ?? []), ...(topic.sub ?? [])])
      assert.ok(
        state.nodes.includes(endpoint),
        `${stage.id}: ${topic.name} has unknown endpoint ${endpoint}`,
      );
  }
  for (const service of state.services ?? []) {
    assert.match(service.type, /^[A-Za-z][\w]*\/srv\/[A-Za-z][\w]*$/);
    if (service.node)
      assert.ok(
        state.nodes.includes(service.node),
        `${stage.id}: unknown service node ${service.node}`,
      );
    for (const client of service.clients ?? [])
      assert.ok(
        state.nodes.includes(client),
        `${stage.id}: ${service.name} has unknown service client ${client}`,
      );
  }
  for (const action of state.actions ?? []) {
    assert.match(action.type, /^[A-Za-z][\w]*\/action\/[A-Za-z][\w]*$/);
    for (const endpoint of [...(action.clients ?? []), ...(action.servers ?? [])])
      assert.ok(
        state.nodes.includes(endpoint),
        `${stage.id}: ${action.name} has unknown endpoint ${endpoint}`,
      );
  }
  for (const node of [
    ...Object.keys(state.parameters ?? {}),
    ...Object.keys(state.lifecycle ?? {}),
  ])
    assert.ok(state.nodes.includes(node), `${stage.id}: managed node ${node} is absent from graph`);
  return state;
}

// Lessons use resolved names and explicit data sources so students can trace
// every node. Diagnostic outputs may have no subscriber in the lesson itself.
function assertLessonGraph(id: string, state: Ros2State): void {
  const connected = new Set<string>();
  const services = state.services ?? [];
  const actions = state.actions ?? [];
  const channels = [...state.topics, ...services, ...actions];
  assert.ok(state.nodes.length, `${id}: empty graph`);
  for (const name of [...state.nodes, ...channels.map((entry) => entry.name)]) {
    assert.match(name, /^(?:\/[A-Za-z_][A-Za-z0-9_]*)+$/, `${id}: invalid resolved name ${name}`);
    assert.doesNotMatch(name, /__/, `${id}: avoid double underscores in lesson names: ${name}`);
  }
  for (const { name, type } of channels) {
    // assertGraph also checks the interface kind for each resource.
    assert.match(
      type,
      /^[a-z][a-z0-9_]*\/(?:msg|srv|action)\/[A-Z][A-Za-z0-9]*$/,
      `${id}: ${name} has invalid interface ${type}`,
    );
  }
  for (const group of [services, actions]) {
    const names = group.map((entry) => entry.name);
    assert.equal(
      new Set(names).size,
      names.length,
      `${id}: duplicate service or action in ${names}`,
    );
  }

  function endpoints(name: string, role: string, nodes: string[] = []): void {
    // A node may both publish and subscribe. Check each role separately.
    assert.equal(new Set(nodes).size, nodes.length, `${id}: duplicate ${role} on ${name}`);
    for (const node of nodes) connected.add(node);
  }
  for (const topic of state.topics) {
    assert.ok(topic.pub?.length, `${id}: ${topic.name} has no publisher`);
    endpoints(topic.name, "publisher", topic.pub);
    endpoints(topic.name, "subscriber", topic.sub);
  }
  for (const service of services) {
    assert.ok(service.node, `${id}: ${service.name} has no service server`);
    connected.add(service.node);
    endpoints(service.name, "client", service.clients);
  }
  for (const action of actions) {
    assert.ok(action.servers?.length, `${id}: ${action.name} has no action server`);
    assert.ok(action.clients?.length, `${id}: ${action.name} has no action client`);
    endpoints(action.name, "server", action.servers);
    endpoints(action.name, "client", action.clients);
  }
  for (const node of state.nodes) assert.ok(connected.has(node), `${id}: isolated node ${node}`);
}

function assertCommands(): void {
  const select = document.getElementById("terminal-command-select") as HTMLSelectElement;
  select.dispatchEvent(new Event("focus"));
  const offered = [...select.options].map((option) => option.value).filter(Boolean);
  assert.deepEqual(
    offered,
    commands.inspectionCommands(current?.ros2),
    "Palette must expose shared command list",
  );
  assert.ok(offered.includes("ros2 topic list"));
  const recommended = terminal.recommendedCommand();
  assert.ok(offered.includes(recommended), `Recommendation absent from palette: ${recommended}`);
  for (const command of offered.filter((command) => command !== "clear")) {
    const output = run(command).join("\n");
    assert.doesNotMatch(
      output,
      /not found|not implemented|not in this game's database|unknown\/|unknown action type|Command not implemented/i,
      `${manager.getCurrentId()}: ${command}\n${output}`,
    );
  }
}

function advance(stage: Stage, seconds = 0.4): void {
  for (let frame = 0; frame < Math.ceil(seconds / 0.05); frame++) stage.update(0.05);
}

function clickRun(): void {
  const button = document.getElementById("be-run") as HTMLButtonElement;
  assert.ok(button && !button.disabled, "RUN must be available");
  button.click();
}

function connectBuilder(): void {
  ui.canvas.dispatchEvent(
    new MouseEvent("mousedown", { clientX: 330, clientY: 170, bubbles: true }),
  );
  ui.canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 470, clientY: 170, bubbles: true }));
}

function expectTopics(...topics: string[]): void {
  for (const topic of topics)
    assert.ok(
      published.some((event) => event.topic === topic),
      `Expected actual publication on ${topic}`,
    );
}

function hold(stage: Stage, key: string, seconds = 0.4): void {
  // Ordinary stages read the merged input set; local multiplayer stages own
  // window listeners so keyboard and pad inputs remain separate per player.
  // Returning to play explicitly leaves any previously focused shell control.
  ui.canvas.tabIndex = 0;
  ui.canvas.focus();
  window.dispatchEvent(new KeyboardEvent("keydown", { key }));
  input.setKbKey(key, true);
  input.syncKeys();
  advance(stage, seconds);
  input.setKbKey(key, false);
  input.syncKeys();
  window.dispatchEvent(new KeyboardEvent("keyup", { key }));
}

function overlayButton(label: RegExp): HTMLButtonElement {
  const button = [
    ...document.querySelectorAll<HTMLButtonElement>(
      ".overlay-choice-button, .bt-action, .builder-action, .builder-choice",
    ),
  ].find((candidate) => label.test(candidate.textContent ?? ""));
  assert.ok(button, `Stage control ${label} exists`);
  return button;
}

function builderReadout() {
  const readout = ui.stageOverlay.querySelector(".builder-readout");
  assert.ok(readout, "The communication lesson needs a visible message");
  return readout.textContent ?? "";
}

function askAndReply(stage: Stage) {
  overlayButton(/Ask distance/).click();
  advance(stage, 3);
  assert.match(ui.info.textContent!, /phase:\s*answer/);
  assert.match(ui.info.textContent!, /replies:\s*0 \/ 2/);
  assert.match(ui.info.textContent!, /distance_m:\s*—/);
  assert.match(builderReadout(), /6\.0\s*m/, "Only the server knows the answer before it replies");
  assert.deepEqual(monitor.recentMessages(), [], "No velocity while the server holds the answer");
  overlayButton(/Send reply/).click();
  advance(stage, 1.2);
  assert.match(ui.info.textContent!, /phase:\s*measured/);
}

function checkEmitted(stage: Stage): void {
  const state = assertGraph(stage);
  for (const event of published) {
    assert.ok(
      state.topics.some((topic) => topic.name === event.topic),
      `${stage.id}: emitted undeclared topic ${event.topic}`,
    );
  }
  for (const topic of new Set(published.map((event) => event.topic))) {
    const recent = monitor.recentMessages(topic, 5);
    if (recent.length) {
      const output = run(`ros2 topic echo ${topic}`);
      for (const message of recent) assert.ok(output.includes(message.msg));
    }
  }
}

test("all 14 games and 24 lessons are included in the terminal audit", () => {
  assert.equal(files.filter((file) => file.mode === "game").length, 14);
  assert.equal(files.filter((file) => file.mode === "lesson").length, 24);
});

for (const { mode, id } of files) {
  test(`${mode}/${id}: declared graph, available commands and idle telemetry agree`, () => {
    // The guide reads all registry factories before a stage has been initialized.
    const cold = factories.get(id)!();
    const initialGraph = assertGraph(cold);
    if (mode === "lesson") assertLessonGraph(id, initialGraph);
    assert.doesNotThrow(() => JSON.stringify(cold.ros2));
    assert.ok(
      commands
        .inspectionCommands(cold.ros2)
        .includes(commands.recommendedInspectionCommand(cold.ros2)),
    );
    const stage = load(id);
    const liveGraph = assertGraph(stage);
    if (mode === "lesson") assertLessonGraph(id, liveGraph);
    assertCommands();
    advance(stage);
    checkEmitted(stage);
  });
}

for (const [id, name, type, publisher, subscriber] of [
  ["tf_puzzle", "/tf_static", "tf2_msgs/msg/TFMessage", "/static_tf_pub", "/scan_viewer"],
  ["tf_puzzle", "/scan", "sensor_msgs/msg/LaserScan", "/lidar_node", "/scan_viewer"],
  ["localization_mission", "/scan", "sensor_msgs/msg/LaserScan", "/lidar_node", "/mcl_localizer"],
  [
    "localization_mission",
    "/amcl_pose",
    "geometry_msgs/msg/PoseWithCovarianceStamped",
    "/mcl_localizer",
  ],
  ["localization_mission", "/particle_cloud", "nav2_msgs/msg/ParticleCloud", "/mcl_localizer"],
  ["ik_reach", "/tip_target", "geometry_msgs/msg/PoseStamped", "/target_input", "/ik_reach"],
  [
    "ik_reach",
    "/joint_states",
    "sensor_msgs/msg/JointState",
    "/ik_reach",
    "/robot_state_publisher",
  ],
] as const) {
  test(`${id}: ${name} has the expected type and data flow`, () => {
    const topic = load(id).ros2!.state!.topics.find((entry) => entry.name === name);
    assert.ok(topic, `Missing topic ${name}`);
    assert.equal(topic.type, type);
    assert.deepEqual(topic.pub, [publisher]);
    assert.deepEqual(topic.sub ?? [], subscriber ? [subscriber] : []);
  });
}

for (const id of [
  "feedforward_controller",
  "feedforward_mission",
  "feedback_controller",
  "feedback_mission",
  "lidar_avoidance",
  "param_tuner",
  "edge_detection",
  "object_detection",
]) {
  test(`${id}: RUN drives actual declared telemetry visible in the terminal`, () => {
    const stage = load(id);
    published = [];
    clickRun();
    advance(stage);
    assert.ok(published.length > 0, `${id}: running the default program must publish`);
    checkEmitted(stage);
    assertCommands();
  });
}

test("image basics publishes actual pixel and smoothing results without the block editor", () => {
  const stage = load("image_processing");
  published = [];
  const panel = document.getElementById("image-basics-lab")!;
  assert.ok(panel);
  terminal.resumeStageControls();
  assert.equal(document.activeElement, panel.querySelector('[data-image="before"]'));
  panel.querySelector<HTMLButtonElement>('[data-mode="noise"]')!.click();
  panel.querySelector<HTMLButtonElement>('[data-strength="1"]')!.click();
  advance(stage);
  expectTopics("/robot/front_camera/image_raw", "/image_processing/result");
  const result = published.findLast((event) => event.topic === "/image_processing/result")!.msg;
  assert.match(result, /noise/);
  assert.match(result, /sigma/);
  assert.match(result, /before/);
  assert.match(result, /after/);
  checkEmitted(stage);
  assertCommands();
});

function commandSpeeds() {
  return published
    .filter(({ topic }) => topic === "/cmd_vel")
    .map(({ msg }) => {
      const fields =
        /geometry_msgs\/msg\/Twist linear\.x:\s*([\d.-]+) angular\.z:\s*([\d.-]+)/.exec(msg);
      assert.ok(fields, msg);
      assert.equal(Number(fields[2]), 0);
      return Number(fields[1]);
    });
}

function communicationLesson(id: "pubsub_builder" | "service_builder") {
  const drawing: WireDrawing = { circles: [], ends: [], captions: [] };
  const stage = load(id, undefined, drawing);
  const service = id === "service_builder";
  let arrowX: number | undefined;
  function draw(...flows: ("Velocity" | "Request" | "Response")[]) {
    drawing.captions.length = drawing.circles.length = drawing.ends.length = 0;
    stage.draw();
    const labels = drawing.captions.map(({ text }) => text);
    const count = (name: string) => labels.filter((label) => label === name).length;
    assert.equal(count("/command_node"), 1);
    assert.equal(count("/robot_node"), 1);
    assert.equal(count("Node"), 2);
    assert.equal(count("/cmd_vel"), 1);
    assert.equal(count("/get_distance"), service ? 1 : 0);
    if (service) {
      for (const role of ["Topic", "Publisher", "Subscriber", "Service", "Client", "Server"])
        assert.equal(count(role), 1, `${role} should remain visible on its wire`);
      for (const transient of ["Velocity", "Request", "Response"])
        assert.equal(count(transient), 0, "L2 keeps the message in the readout, off the track");
    } else {
      const connected = labels.includes("Connected");
      if (flows.length) assert.ok(connected);
      assert.equal(count("Velocity"), Number(connected), "Velocity stays visible while connected");
      // The two arrowhead strokes should meet at the same point throughout
      // the connection, including the gap between messages and after stopping.
      const tips = drawing.ends.filter(({ x, y }) => x > 330 && x < 470 && y === 170);
      if (connected) arrowX ??= tips[0]?.x;
      assert.deepEqual(
        tips.map(({ x }) => x),
        connected ? [arrowX, arrowX] : [],
      );
    }
    // Inspect only message dots between ports, excluding the endpoints.
    const dots = drawing.circles.filter(
      ({ x, y, radius }) => x > 330 && x < 470 && (y === 85 || y === 170) && radius === 8,
    );
    const rows = flows.map((flow) => (service && flow === "Velocity" ? 85 : 170));
    assert.deepEqual(dots.map(({ y }) => y).sort(), rows.sort(), "One dot per active wire");
    return dots[0]?.x;
  }
  return { stage, draw, captions: drawing.captions };
}

function checkVelocityStream(
  { stage, draw, captions }: ReturnType<typeof communicationLesson>,
  speed: number,
  commands: number,
) {
  // Each 500 ms slot starts with one command. Its dot crosses the wire
  // for about 380 ms, then disappears before the next message is sent.
  for (let i = 0; i <= commands; i++) {
    advance(stage, 0.05);
    const speeds = commandSpeeds();
    assert.equal(speeds.length, i + 1, "Velocity commands are published at 2 Hz");
    assert.equal(speeds.at(-1), i === commands ? 0 : speed);
    const start = draw("Velocity");
    const inFlight = [...captions];
    advance(stage, 0.3);
    assert.ok(draw("Velocity") > start, "Each command travels towards the robot");
    advance(stage, 0.1);
    draw();
    assert.deepEqual(captions, inFlight, "The labels keep their text and position between dots");
    assert.deepEqual(commandSpeeds(), speeds, "The next slot has not started yet");
    advance(stage, 0.05);
    if (i < commands) assert.equal(commandSpeeds().length, i + 2, "Next command at 500 ms");
  }
  draw();
  assert.equal(commandSpeeds().length, commands + 1, "A single stop ends the stream");
}

test("L1 sends 15 velocity commands at 2 Hz, then one stop, with a dot for each", () => {
  const lesson = communicationLesson("pubsub_builder");
  const { stage, draw } = lesson;
  advance(stage);
  assert.equal(published.length, 0);
  draw();
  connectBuilder();
  assert.deepEqual(commandSpeeds(), [0.8]);
  assert.match(builderReadout(), /0\.8\s*m\/s/);
  draw("Velocity");
  checkVelocityStream(lesson, 0.8, 15);
  expectTopics("/cmd_vel", "/odom");
  const xs = published
    .filter(({ topic }) => topic === "/odom")
    .map(({ msg }) => Number(msg.match(/\bx:\s*([\d.-]+)/)?.[1]));
  assert.equal(xs.length, 16);
  for (let i = 1; i < xs.length; i++)
    assert.ok(Math.abs(xs[i] - xs[i - 1] - 0.4) < 0.01, "0.8 m/s advances 0.4 m per tick");
  assert.match(builderReadout(), /0\.0\s*m\/s/);
  assert.match(monitor.latestMessage("/cmd_vel")!.msg, /linear\.x:\s*0(?:\.0+)?\s/);
  checkEmitted(stage);
  assertCommands();
});

test("L1 stops on disconnect and requires rewiring before driving again", () => {
  const { stage, draw } = communicationLesson("pubsub_builder");
  connectBuilder();
  advance(stage, 1);
  draw("Velocity");
  ui.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 400, clientY: 170 }));
  ui.canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 400, clientY: 170 }));
  draw();
  advance(stage);
  const stopped = commandSpeeds();
  assert.equal(stopped.at(-2), 0.8);
  assert.equal(stopped.at(-1), 0);
  advance(stage, 2);
  assert.deepEqual(commandSpeeds(), stopped);
  connectBuilder();
  assert.equal(commandSpeeds().at(-1), 0.8);
  draw("Velocity");
});

test("L1 keeps the readout and monitor stable between commands", () => {
  const { stage } = communicationLesson("pubsub_builder");
  connectBuilder();
  monitor.render(ui.topic);
  const headline = ui.stageOverlay.querySelector(".builder-readout strong")!;
  const initial = [headline.firstChild, ui.info.firstChild, ui.topic.firstChild];
  assert.ok(initial.every(Boolean));
  advance(stage, 0.3);
  monitor.render(ui.topic);
  assert.equal(headline.firstChild, initial[0]);
  assert.equal(ui.info.firstChild, initial[1]);
  assert.equal(ui.topic.firstChild, initial[2]);
  advance(stage, 0.2);
  monitor.render(ui.topic);
  assert.equal(headline.firstChild, initial[0]);
  assert.match(ui.info.textContent!, /sent: 2/);
  assert.equal(ui.info.firstChild, initial[1], "new HUD values update the same text node");
  assert.equal(ui.topic.firstChild, initial[2], "new readings reuse the topic rows");
  assert.match(ui.topic.textContent!, /x:1\.40/);
  monitor.clearLog();
  monitor.render(ui.topic);
  assert.match(ui.topic.textContent!, /idle/);
});

test("the topic monitor rolls over without replacing rows or interpreting markup", () => {
  monitor.clearLog();
  for (let i = 0; i < 14; i++) monitor.publish("/pose", "reading " + i);
  monitor.render(ui.topic);
  const first = ui.topic.firstChild;
  monitor.publish("/scan", "<b>sample & value</b>");
  monitor.render(ui.topic);
  assert.equal(ui.topic.firstChild, first);
  assert.equal(ui.topic.querySelector("b"), null);
  const rows = ui.topic.textContent!.split("\n---\n");
  assert.equal(rows.length, 14);
  assert.match(rows[0], /\/scan\s+<b>sample & value<\/b>$/);
  assert.match(rows.at(-1)!, /reading 1$/);
  monitor.clearLog();
  monitor.publish("/cmd_vel", "after reset");
  monitor.render(ui.topic);
  assert.match(ui.topic.textContent!, /after reset$/);
  assert.doesNotMatch(ui.topic.textContent!, /reading|sample/);
  monitor.clearLog();
});

for (const lesson of ["pubsub_builder", "service_builder"] as const) {
  test(`${lesson} respects reduced motion while keeping messages and directions readable`, (t) => {
    const query = "(prefers-reduced-motion: reduce)";
    const motion = browser.matchMedia(query);
    Object.defineProperty(motion, "matches", { value: true });
    const original = browser.matchMedia.bind(browser);
    t.mock.method(browser, "matchMedia", (q: string) => (q === query ? motion : original(q)));
    const { stage, draw } = communicationLesson(lesson);
    connectBuilder();
    if (lesson === "service_builder") {
      overlayButton(/Ask distance/).click();
      advance(stage, 0.3);
      draw();
      assert.match(builderReadout(), /Request\s*→/);
      advance(stage, 1.5);
      overlayButton(/Send reply/).click();
      advance(stage, 0.3);
      draw();
      assert.match(builderReadout(), /Response\s*←.*6\.0/);
      advance(stage, 0.9);
      overlayButton(/Move halfway/).click();
    } else {
      assert.match(ui.stageOverlay.textContent!, /Watch the count/);
    }
    advance(stage, 0.2);
    draw();
    advance(stage, 0.5);
    draw();
    assert.equal(commandSpeeds().length, 2);
  });
}

test("L2 adds a distance lookup between the same command and robot nodes used for L1 velocity", () => {
  const stage = load("service_builder");
  const client = run("ros2 node info /command_node").join("\n");
  const server = run("ros2 node info /robot_node").join("\n");
  assert.match(client, /Service Clients:\n +\/get_distance: rsq_interfaces\/srv\/GetDistance/);
  assert.doesNotMatch(client, /Service Servers:\n +\/get_distance/);
  assert.match(server, /Service Servers:\n +\/get_distance: rsq_interfaces\/srv\/GetDistance/);
  assert.doesNotMatch(server, /Service Clients:\n +\/get_distance/);
  assert.deepEqual(run("ros2 node list").sort(), ["/command_node", "/robot_node"]);
  assert.deepEqual(run("ros2 service list"), ["/get_distance"]);
  assert.deepEqual(run("ros2 service type /get_distance"), ["rsq_interfaces/srv/GetDistance"]);
  assert.deepEqual(run("ros2 interface show rsq_interfaces/srv/GetDistance"), [
    "string target",
    "---",
    "float32 distance_m",
  ]);
  assert.deepEqual(run("ros2 topic list"), ["/cmd_vel"]);
  const command = factories.get("pubsub_builder")!().ros2!.state!.topics.find(
    (t) => t.name === "/cmd_vel",
  );
  assert.deepEqual(assertGraph(stage).topics, [command]);
  assert.ok(commands.inspectionCommands(stage.ros2).includes("ros2 topic echo /cmd_vel"));
  assert.equal(published.length, 0, "A declared topic may have no messages yet");
});

test("L2 keeps both channels visible and animates each message on its own wire", () => {
  const lesson = communicationLesson("service_builder");
  const { stage, draw } = lesson;
  advance(stage);
  draw();
  // L1's topic is already present. Only the lower service ports can be wired.
  ui.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 330, clientY: 85 }));
  ui.canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 470, clientY: 85 }));
  advance(stage);
  assert.match(ui.info.textContent!, /phase:\s*idle/);
  assert.ok(!ui.stageOverlay.querySelector(".builder-action"));
  draw();
  connectBuilder();
  advance(stage, 4);
  draw();
  assert.equal(published.length, 0);

  function checkExchange(first: boolean) {
    overlayButton(first ? /Ask distance/ : /Ask again/).click();
    advance(stage, 0.3);
    const request = draw("Request");
    assert.match(builderReadout(), /Request\s*→/);
    advance(stage, 0.6);
    assert.ok(draw("Request") > request, "The question travels to the robot");
    advance(stage, 0.6);
    assert.match(ui.info.textContent!, /phase:\s*processing/);
    draw();
    advance(stage, 0.3);
    if (first) {
      assert.match(ui.info.textContent!, /phase:\s*answer/);
      draw();
      overlayButton(/Send reply/).click();
    }
    advance(stage, 0.3);
    const response = draw("Response");
    assert.match(builderReadout(), /Response\s*←/);
    advance(stage, 0.6);
    assert.ok(draw("Response") < response, "The reply returns to the client");
    advance(stage, 0.3);
    draw();
  }

  checkExchange(true);
  advance(stage, 3);
  assert.equal(published.length, 0, "Asking for distance never starts the robot");
  assert.match(builderReadout(), /6\.0\s*m/);
  overlayButton(/Move halfway/).click();
  assert.match(builderReadout(), /6\.0\s*m/, "The first reply stays visible while moving");
  checkVelocityStream(lesson, 1, 6);
  const speeds = commandSpeeds();
  assert.equal(speeds.length, published.length);
  assert.match(ui.info.textContent!, /phase:\s*ready/);
  assert.match(ui.info.textContent!, /distance_m:\s*6\.0/);
  overlayButton(/Wait and see/).click();
  advance(stage, 1.5);
  draw();
  assert.match(ui.info.textContent!, /phase:\s*waiting/);
  assert.match(builderReadout(), /6\.0\s*m/);
  advance(stage, 1.5);
  draw();
  assert.match(ui.info.textContent!, /phase:\s*waited/);
  assert.match(ui.info.textContent!, /replies:\s*1 \/ 2/);
  assert.match(ui.info.textContent!, /distance_m:\s*6\.0/);
  assert.equal(published.length, speeds.length);
  checkExchange(false);
  assert.match(ui.info.textContent!, /distance_m:\s*3\.0/);
  assert.match(ui.info.textContent!, /phase:\s*review/);
  assert.deepEqual(run("ros2 service list"), ["/get_distance"]);
  assert.deepEqual(run("ros2 topic list"), ["/cmd_vel"]);
  overlayButton(/Stream on a topic/).click();
  advance(stage);
  draw();
  assert.match(ui.info.textContent!, /phase:\s*summary/);
  assert.match(builderReadout(), /6\.0\s*m.*3\.0\s*m/s, "Both snapshots can be compared");
  assert.equal(
    published.length,
    speeds.length,
    "The second service response cannot start another drive",
  );
  checkEmitted(stage);
  assertCommands();
});

test("L2 can ask again while the last stop is still crossing the topic wire", () => {
  const { stage, draw } = communicationLesson("service_builder");
  connectBuilder();
  askAndReply(stage);
  overlayButton(/Move halfway/).click();
  advance(stage, 3);
  assert.deepEqual(commandSpeeds(), [1, 1, 1, 1, 1, 1, 0]);
  draw("Velocity");
  overlayButton(/Ask again/).click();
  advance(stage, 0.1);
  draw("Velocity", "Request");
  advance(stage, 0.35);
  draw("Request");
  assert.equal(commandSpeeds().length, 7);
});

test("L3 displays Goal, Feedback and Result in sync with action diagnostics", () => {
  const labels: string[] = [];
  const stage = load("action_builder", labels);
  advance(stage, 4); // A learner may spend time reading before connecting.
  assert.equal(published.length, 0);
  connectBuilder();
  advance(stage, 4);
  assert.equal(published.length, 0);
  overlayButton(/Send Goal/).click();
  advance(stage, 0.4);
  stage.draw();
  assert.ok(labels.includes("Goal"));
  assert.match(ui.info.textContent!, /progress:\s*0%/);
  assert.equal(published.length, 1);
  assert.match(published[0].msg, /goal_sent/);
  labels.length = 0;
  advance(stage, 1);
  stage.draw();
  assert.ok(labels.includes("Feedback"));
  assert.match(published[1].msg, /goal_accepted/);
  assert.match(published[2].msg, /feedback.*distance_remaining/);
  assert.match(builderReadout(), /\d\.\d\s*m/, "L3 displays remaining metres just like L2");
  // The trip covers 6 m at 0.7 m/s after the 0.85 s Goal transit.
  // Find the first frame after arrival, then check both ends of Result transit.
  labels.length = 0;
  advance(stage, 8.05);
  stage.draw();
  assert.ok(labels.includes("Result"));
  assert.match(ui.info.textContent!, /progress:\s*100%/);
  advance(stage, 0.75);
  assert.ok(
    !published.some(({ msg }) => msg.includes("SUCCEEDED")),
    "The Result is still in flight",
  );
  advance(stage, 0.05);
  assert.match(published.at(-1)!.msg, /result.*SUCCEEDED/);
  let previousDistance = 6;
  for (const { msg } of published.slice(2, -1)) {
    const data = JSON.parse(msg.slice("std_msgs/msg/String data: ".length));
    const { event, distance_remaining: distance } = JSON.parse(data);
    assert.equal(event, "feedback");
    assert.ok(distance > 0 && distance < previousDistance, msg);
    previousDistance = distance;
  }
  expectTopics("/action_builder/events");
  const log = stage.ros2!.state!.topics.find((topic) => topic.name === "/action_builder/events");
  assert.deepEqual(log?.pub, ["/nav_client"], "The client records its own goal and replies");
  checkEmitted(stage);
  const action = stage.ros2!.state!.actions!.find((entry) => entry.name === "/navigate_to_pose")!;
  assert.deepEqual(action.clients, ["/nav_client"]);
  assert.deepEqual(action.servers, ["/nav_server"]);
  const info = run("ros2 action info /navigate_to_pose").join("\n");
  assert.match(info, /Action clients: 1/);
  assert.match(info, /Action servers: 1/);
});

test("Next keeps the same wiring gesture across L1, L2 and L3 while changing what flows", async () => {
  const builders = ["pubsub_builder", "service_builder", "action_builder"].map((id) =>
    factories.get(id)!(),
  );
  manager.setStages([placeholder(), ...builders]);
  manager.buildGameContext(ui.canvas, canvasContext(ui.canvas));
  await manager.loadStage("pubsub_builder");
  current = manager.getCurrent();
  connectBuilder();
  advance(current, 10);
  assert.ok(monitor.recentMessages("/cmd_vel").length > 1);

  manager.loadNextStage();
  await manager.whenStageReady();
  current = manager.getCurrent();
  assert.equal(current.id, "service_builder");
  assert.deepEqual(monitor.recentMessages(), []);
  connectBuilder();
  askAndReply(current);
  assert.deepEqual(monitor.recentMessages(), []);
  overlayButton(/Move halfway/).click();
  advance(current, 3);
  assert.match(ui.info.textContent!, /replies:\s*1 \/ 2/);
  overlayButton(/Ask again/).click();
  advance(current, 0.5);
  assert.match(ui.info.textContent!, /phase:\s*request/);
  advance(current, 2.5);
  assert.match(ui.info.textContent!, /replies:\s*2 \/ 2/);
  overlayButton(/Stream on a topic/).click();
  advance(current);
  overlayButton(/Finish L2/).click();
  advance(current);
  assert.match(ui.info.textContent!, /phase:\s*done/);

  manager.loadNextStage();
  await manager.whenStageReady();
  current = manager.getCurrent();
  assert.equal(current.id, "action_builder");
  assert.deepEqual(monitor.recentMessages(), []);
  assert.equal(ui.stageOverlay.querySelector(".builder-action, .builder-choice"), null);
  assert.equal(ui.stageOverlay.querySelectorAll(".builder-readout").length, 1);
  connectBuilder();
  overlayButton(/Send Goal/).click();
  advance(current, 2);
  const feedback = monitor
    .recentMessages("/action_builder/events")
    .filter(({ msg }) => msg.includes("distance_remaining"));
  assert.ok(feedback.length > 1, "One action goal brings multiple distance updates");
  assert.notEqual(feedback[0].msg, feedback.at(-1)!.msg);
  advance(current, 9);
  assert.match(monitor.latestMessage("/action_builder/events")!.msg, /SUCCEEDED/);
});

test("live parameter edits update both observed values and parameter-event telemetry", () => {
  const stage = load("param_tuner");
  assert.match(run("ros2 param get /waypoint_driver max_speed").join("\n"), /0\.35/);
  clickRun();
  advance(stage);
  const value = document.querySelector<HTMLInputElement>('input[aria-label="max_speed"]');
  assert.ok(value, "Editable max_speed parameter exists");
  value.value = "0.65";
  value.dispatchEvent(new Event("input", { bubbles: true }));
  advance(stage);
  assert.match(run("ros2 param get /waypoint_driver max_speed").join("\n"), /0\.65/);
  expectTopics("/parameter_events");
  assert.match(run("ros2 topic echo /parameter_events").join("\n"), /max_speed.*0\.65/);
  checkEmitted(stage);
  stage.reset();
  assert.match(
    run("ros2 param get /waypoint_driver max_speed").join("\n"),
    /0\.65/,
    "Reset preserves the program's edited parameter",
  );
});

test("lifecycle inspection reflects patrol's managed state and absent nodes do not gain defaults", () => {
  const stage = load("patrol");
  advance(stage);
  assert.match(run("ros2 lifecycle get /warden").join("\n"), /active \[3\]/);
  stage.reset();
  assert.match(run("ros2 lifecycle get /warden").join("\n"), /active \[3\]/);
  assert.match(
    run("ros2 lifecycle get /player").join("\n"),
    /not.*(managed|lifecycle)|not available|not found/i,
  );
  assert.match(
    run("ros2 param get /player use_sim_time").join("\n"),
    /not.*(parameter|exposed)|not available|not found/i,
  );
});

test("guide examples cannot invent runtime resources or offer unsupported mutations", () => {
  const stage = load("delivery");
  const concept = stage.ros2!;
  concept.cli.push(
    "ros2 topic echo /not_a_runtime_topic",
    "ros2 action info /not_a_runtime_action",
    "ros2 param set /teleop speed 100",
    "ros2 topic echo /cmd_vel > /tmp/log",
  );
  assertCommands();
  assert.doesNotMatch(run("ros2 topic list").join("\n"), /not_a_runtime_topic/);
  assert.doesNotMatch(run("ros2 action list").join("\n"), /not_a_runtime_action/);
  const offered = commands.inspectionCommands(concept);
  assert.ok(offered.every((command) => !/not_a_runtime_|param set|>/.test(command)));
});

for (const [id, topic, warmup] of [
  ["battery_rush", "/robot/manual_control/cmd_vel", 0],
  ["delivery", "/robot/manual_control/cmd_vel", 0],
  ["follower", "/robot/manual_control/cmd_vel", 0],
  ["lidar_explorer", "/cmd_vel", 0],
  ["patrol", "/cmd_vel", 0],
  ["racing", "/cmd_vel", 4],
  ["robo_soccer", "/cmd_vel", 4],
  ["sumo_battle", "/robot/manual_control/cmd_vel", 0],
  ["tag_chase", "/runner/cmd_vel", 4],
  ["treasure_map", "/cmd_vel", 0],
  ["mapping_mission", "/cmd_vel", 0],
  ["localization_mission", "/cmd_vel", 0],
] as const) {
  test(`${id}: driving produces command telemetry from the actual stage`, () => {
    const stage = load(id);
    advance(stage, warmup);
    published = [];
    hold(stage, "w");
    expectTopics(topic);
    assert.ok(
      published.some(
        (event) =>
          event.topic === topic && Number(event.msg.match(/linear\.x:\s*([\d.-]+)/)?.[1]) > 0,
      ),
      "Forward input must produce a nonzero movement command",
    );
    checkEmitted(stage);
    assertCommands();
  });
}

for (const [id, topic] of [
  ["joint_teleop", "/joint_states"],
  ["ik_reach", "/tip_target"],
  ["pick_place", "/target_pose"],
  ["robo_kitchen", "/joint_states"],
] as const) {
  test(`${id}: arm controls change observed joint or target values`, () => {
    const stage = load(id);
    advance(stage);
    const before = monitor.recentMessages(topic, 1)[0]?.msg;
    assert.ok(before, "Arm state is observable before motion");
    hold(stage, "arrowup");
    const after = monitor.recentMessages(topic, 1)[0]?.msg;
    assert.notEqual(after, before, "Moving the arm must change its observed state");
    expectTopics("/joint_states");
    if (id === "pick_place") {
      hold(stage, "enter", 0.05);
      expectTopics("/gripper/events");
    }
    checkEmitted(stage);
  });
}

test("navigation's drag gesture publishes a goal, computed plan and control", () => {
  const stage = load("navigation");
  ui.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 170, clientY: 80, button: 0 }));
  ui.canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 200, clientY: 80, button: 0 }));
  advance(stage);
  expectTopics("/goal_pose", "/plan", "/cmd_vel");
  checkEmitted(stage);
  assertCommands();
});

test("localization recovery produces an event without inventing a service-shaped topic", () => {
  const stage = load("localization_mission");
  overlayButton(/GLOBAL RELOCALIZE/).click();
  expectTopics("/localization/events");
  checkEmitted(stage);
  assert.doesNotMatch(run("ros2 topic list").join("\n"), /reinitialize_global_localization/);
  assert.match(run("ros2 service list").join("\n"), /reinitialize_global_localization/);
});

test("TF slider edits change the actual transform echoed by the shell", () => {
  const stage = load("tf_puzzle");
  advance(stage, 1);
  assert.equal(monitor.recentMessages("/tf_static", 5).length, 1);
  assert.ok(monitor.recentMessages("/scan", 5).length > 1);
  const slider = document.querySelector<HTMLInputElement>("#tf-puzzle-panel input");
  assert.ok(slider);
  slider.value = "7";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  advance(stage);
  assert.equal(monitor.recentMessages("/tf_static", 5).length, 2);
  expectTopics("/tf_static");
  assert.match(run("ros2 topic echo /tf_static").join("\n"), /tx=7px/);
  const solution = [14, 8, -22];
  document
    .querySelectorAll<HTMLInputElement>("#tf-puzzle-panel input")
    .forEach((control, index) => {
      control.value = String(solution[index]);
      control.dispatchEvent(new Event("input", { bubbles: true }));
    });
  stage.update(0.01);
  assert.match(
    monitor.recentMessages("/tf_static", 1)[0].msg,
    /tx=14px ty=8px yaw=-22°/,
    "The winning transform must be published before completion stops updates",
  );
  // The published transform follows REP-103: the mount on the robot's right
  // side is negative y, and the counter-clockwise rotation is positive yaw.
  assert.match(
    monitor.recentMessages("/tf_static", 1)[0].msg,
    /translation:\(x=0\.14 y=-0\.08 z=0\.00\) rotation:\(z=0\.191 w=0\.982\) yaw=22°/,
  );
  checkEmitted(stage);
});

test("behavior-tree RUN publishes selected behavior and movement", () => {
  const stage = load("behavior_tree");
  for (const [id, value] of [
    ["root", "fallback"],
    ["direct", "sequence"],
  ]) {
    const select = document.querySelector<HTMLSelectElement>(`#bt-${id}-type`)!;
    select.value = value;
    select.dispatchEvent(new Event("change"));
  }
  document.querySelector<HTMLButtonElement>("#bt-run")!.click();
  advance(stage, 3);
  expectTopics("/cmd_vel", "/bt/active_node");
  assert.deepEqual(stage.ros2!.state!.topics.map((topic) => topic.name).sort(), [
    "/bt/active_node",
    "/cmd_vel",
  ]);
  const event = JSON.parse(published.findLast((entry) => entry.topic === "/bt/active_node")!.msg);
  assert.equal(event.root, "RUNNING");
  assert.equal(event.active, "move");
  assert.equal(event.move, "RUNNING");
  assert.equal(event.condition, "SUCCESS");
  assert.equal(event.detour, "IDLE");
  checkEmitted(stage);
});

for (const [id, secondTopic] of [
  ["racing", "/p2/cmd_vel"],
  ["robo_soccer", "/p2/cmd_vel"],
  ["tag_chase", "/p2/pose"],
] as const) {
  test(`${id}: switching to two players updates the graph and telemetry`, () => {
    const stage = load(id);
    assert.ok(!stage.ros2!.state!.topics.some((topic) => topic.name === secondTopic));
    overlayButton(/2P/).click();
    assert.ok(stage.ros2!.state!.topics.some((topic) => topic.name === secondTopic));
    advance(stage, 4);
    hold(stage, "arrowup");
    expectTopics(secondTopic);
    checkEmitted(stage);
    assertCommands();
    overlayButton(/1P/).click();
    assert.ok(!stage.ros2!.state!.topics.some((topic) => topic.name === secondTopic));
    assertCommands();
  });
}

test("tag keeps the displayed graph and live chasers in sync after changing difficulty and mode", () => {
  const stage = load("tag_chase");
  const graph = stage.ros2!.state!;
  const easy = overlayButton(/Easy/);
  assert.equal(overlayButton(/Normal/).getAttribute("aria-pressed"), "true");
  assert.deepEqual(graph.nodes, ["/runner", "/tagger1", "/tagger2"]);
  easy.click();
  assert.deepEqual(graph.nodes, ["/runner", "/tagger1"]);
  advance(stage, 3);
  expectTopics("/tagger1/pose");
  checkEmitted(stage);
  hold(stage, "2");
  assert.equal(easy.parentElement!.style.display, "none");
  assert.deepEqual(graph.nodes, ["/runner", "/p2"]);
  overlayButton(/1P/).click();
  assert.notEqual(easy.parentElement!.style.display, "none");
  assert.equal(easy.getAttribute("aria-pressed"), "true");
  assert.deepEqual(graph.nodes, ["/runner", "/tagger1"]);
});

test("soccer can change AI strength mid-match without clearing telemetry in either mode", () => {
  const stage = load("robo_soccer");
  for (const [mode, level] of [
    [/1P/, /Hard/],
    [/2P/, /Easy/],
  ]) {
    overlayButton(mode).click();
    advance(stage, 2);
    const previous = monitor.recentMessages();
    assert.ok(previous.length > 0);
    const button = overlayButton(level);
    assert.notEqual(button.parentElement!.style.display, "none");
    button.click();
    assert.equal(button.getAttribute("aria-pressed"), "true");
    assert.deepEqual(monitor.recentMessages(), previous);
  }
});

test("multiplayer controls refresh translations while active and release input when leaving", async () => {
  const language = await server.ssrLoadModule("/src/i18n/index.ts");
  const players = await server.ssrLoadModule("/src/lib/two_player.ts");
  const tennis = load("robo_tennis");
  const dock = document.getElementById("stage-controls-dock")!;
  assert.equal(overlayButton(/Easy/).getAttribute("aria-pressed"), "true");
  assert.ok(players.isActive());
  const versus = overlayButton(/2P/);
  try {
    language.setLang("ja");
    assert.equal(versus.textContent, "2P 対戦");
    tennis.dispose();
    current = undefined;
    assert.equal(players.isActive(), false);
    assert.equal(dock.hidden, true);
    assert.equal(dock.childElementCount, 0);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "2" }));
    assert.equal(players.pollToggleEdge(), false, "The inactive stage must not listen for 2");
  } finally {
    language.setLang("en");
  }
  assert.equal(
    versus.textContent,
    "2P 対戦",
    "Detached controls should not receive language updates",
  );
  load("racing");
  assert.equal(
    dock.querySelectorAll(".overlay-choice").length,
    1,
    "Racing only offers player count",
  );
  assert.equal(overlayButton(/1P/).getAttribute("aria-pressed"), "true");
});

test("baseball swing and pitch observations come from actual play", () => {
  const stage = load("robo_baseball");
  advance(stage, 1);
  hold(stage, "e", 0.05);
  expectTopics("/pitch/trajectory", "/bat/swing");
  checkEmitted(stage);
});

test("tennis serve makes the observed ball move", () => {
  const stage = load("robo_tennis");
  advance(stage, 1);
  hold(stage, "e", 0.05);
  advance(stage, 0.4);
  expectTopics("/tennis/ball/pose");
  const samples = published
    .filter((event) => event.topic === "/tennis/ball/pose")
    .map((event) => event.msg);
  assert.ok(new Set(samples).size > 1, "Served ball must change position");
  checkEmitted(stage);
});

test("swarm publishes observable map, lost robots and current rescue state", () => {
  const stage = load("swarm_rescue");
  hold(stage, "w");
  expectTopics("/swarm/status", "/map", "/lost_bot_locations");
  checkEmitted(stage);
});

test("a one-off recovery event survives frequent publications on unrelated topics", () => {
  const stage = load("localization_mission");
  overlayButton(/GLOBAL RELOCALIZE/).click();
  const event = monitor.recentMessages("/localization/events", 1)[0];
  assert.ok(event);
  advance(stage, 1.5);
  assert.ok(published.length > 15, "Real periodic telemetry must fill the compact monitor");
  assert.equal(monitor.recentMessages(undefined, 100).length, 14);
  assert.ok(
    !monitor.recentMessages(undefined, 100).includes(event),
    "Event has left the compact panel",
  );
  assert.deepEqual(monitor.recentMessages("/localization/events"), [event]);
  assert.ok(run("ros2 topic echo /localization/events").includes(event.msg));
  checkEmitted(stage);
});

test("topic history is bounded separately and clearing removes panel and per-topic entries", () => {
  load("delivery");
  for (let index = 0; index < 35; index++)
    monitor.publish("/robot/manual_control/cmd_vel", `sample:${index}`);
  const entries = monitor.recentMessages("/robot/manual_control/cmd_vel", 100);
  assert.equal(entries.length, 30);
  assert.equal(entries[0].msg, "sample:5");
  assert.equal(entries.at(-1)!.msg, "sample:34");
  assert.equal(monitor.recentMessages(undefined, 100).length, 14);
  monitor.clearLog();
  assert.deepEqual(monitor.recentMessages(undefined, 100), []);
  assert.deepEqual(monitor.recentMessages("/robot/manual_control/cmd_vel", 100), []);
  assert.doesNotMatch(run("ros2 topic echo /robot/manual_control/cmd_vel").join("\n"), /sample:/);
});

test("Retry while moving in L2 clears telemetry, pending motion and shell history but keeps the graph", () => {
  const stage = load("service_builder");
  function startDrive() {
    connectBuilder();
    askAndReply(stage);
    overlayButton(/Move halfway/).click();
    advance(stage, 0.5);
  }
  startDrive();
  const oldVelocity = monitor.latestMessage("/cmd_vel")!.msg;
  assert.ok(run("ros2 topic echo /cmd_vel").includes(oldVelocity));
  terminal.openPadPalette();
  ui.terminalInput.value = "unfinished input";
  manager.resetCurrent();
  assert.deepEqual(monitor.recentMessages(undefined, 100), []);
  assert.deepEqual(monitor.recentMessages("/cmd_vel"), []);
  assert.ok(commands.inspectionCommands(stage.ros2).includes("ros2 topic echo /cmd_vel"));
  assert.equal(ui.terminalBody.querySelectorAll(".tline-out, .tline-cmd").length, 0);
  assert.equal(ui.terminalInput.value, "");
  assert.equal(terminal.isPadPaletteOpen(), false);
  ui.terminalInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  assert.equal(ui.terminalInput.value, "", "Previous commands are absent from history");
  assert.deepEqual(run("ros2 topic list"), ["/cmd_vel"]);
  assert.deepEqual(run("ros2 service list"), ["/get_distance"]);
  published = [];
  advance(stage, 6);
  assert.match(ui.info.textContent!, /phase:\s*idle/);
  assert.equal(published.length, 0, "The previous run cannot resume while disconnected");
  assert.ok(!run("ros2 topic echo /cmd_vel").includes(oldVelocity));
  startDrive();
  expectTopics("/cmd_vel");
});

test("Run refreshes a selected command if a two-player topic has disappeared", () => {
  load("racing");
  overlayButton(/2P/).click();
  const select = document.getElementById("terminal-command-select") as HTMLSelectElement;
  select.dispatchEvent(new Event("focus"));
  select.value = "ros2 topic echo /p2/cmd_vel";
  assert.equal(select.value, "ros2 topic echo /p2/cmd_vel");
  overlayButton(/1P/).click();
  const count = ui.terminalBody.children.length;
  (document.getElementById("terminal-command-run") as HTMLButtonElement).click();
  assert.equal(ui.terminalBody.children.length, count, "Run must not execute the removed resource");
  assert.ok([...select.options].every((option) => !option.value.includes("/p2/")));
  select.value = "ros2 topic list";
  (document.getElementById("terminal-command-run") as HTMLButtonElement).click();
  assert.ok(ui.terminalBody.children.length > count, "Valid selections remain executable");
});

test("mode change clears previous telemetry, shell history and an open gamepad palette", () => {
  const stage = load("racing");
  overlayButton(/2P/).click();
  advance(stage, 4);
  hold(stage, "arrowup");
  assert.ok(monitor.recentMessages("/p2/cmd_vel").length > 0);
  run("ros2 topic echo /p2/cmd_vel");
  terminal.openPadPalette();
  const palette = document.getElementById("terminal-pad-palette")!;
  const index = commands.inspectionCommands(current!.ros2).indexOf("ros2 topic echo /p2/cmd_vel");
  assert.ok(index >= 0);
  terminal.paletteMove(index);
  assert.match(
    palette.querySelectorAll("div")[index].textContent!,
    /^▶ ros2 topic echo \/p2\/cmd_vel/,
  );
  overlayButton(/1P/).click();
  assert.equal(terminal.isPadPaletteOpen(), false);
  assert.deepEqual(monitor.recentMessages("/p2/cmd_vel", 100), []);
  assert.equal(ui.terminalBody.querySelectorAll(".tline-out, .tline-cmd").length, 0);
  ui.terminalInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  assert.equal(ui.terminalInput.value, "");
  const count = ui.terminalBody.children.length;
  terminal.paletteExec();
  assert.equal(ui.terminalBody.children.length, count, "A must not execute the removed resource");
  terminal.openPadPalette();
  assert.doesNotMatch(document.getElementById("terminal-pad-palette")!.textContent!, /\/p2\//);
  terminal.paletteMove(1);
  terminal.paletteExec();
  assert.ok(ui.terminalBody.children.length > count, "Refreshed palette remains operable");
});

for (const id of ["sumo_battle", "robo_tennis"] as const) {
  test(`${id}: player and difficulty changes clear prior run logs and terminal state`, () => {
    const stage = load(id);
    for (const choice of [/2P/, /1P/, /HARD/i]) {
      advance(stage, 0.4);
      assert.ok(monitor.recentMessages().length > 0, "The game must publish before changing setup");
      const oldTopics = new Set(published.map((event) => event.topic));
      run("ros2 topic list");
      terminal.openPadPalette();
      ui.terminalInput.value = "unfinished command";
      overlayButton(choice).click();
      assert.deepEqual(monitor.recentMessages(), []);
      for (const topic of oldTopics) assert.deepEqual(monitor.recentMessages(topic), []);
      assert.equal(ui.terminalBody.querySelectorAll(".tline-out, .tline-cmd").length, 0);
      assert.equal(ui.terminalInput.value, "");
      assert.equal(terminal.isPadPaletteOpen(), false);
      ui.terminalInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
      );
      assert.equal(ui.terminalInput.value, "", "Previous commands must not survive a setup reset");
    }
  });
}

test("inspection controls revalidate a live graph change even without a stage reset", () => {
  const stage = load("delivery");
  const command = "ros2 topic echo /robot/manual_control/cmd_vel";
  const select = document.getElementById("terminal-command-select") as HTMLSelectElement;
  select.dispatchEvent(new Event("focus"));
  select.value = command;
  terminal.openPadPalette();
  terminal.paletteMove(commands.inspectionCommands(stage.ros2).indexOf(command));
  // Model a runtime resource disappearing while both inspection controls are open.
  stage.ros2!.state = { ...stage.ros2!.state!, topics: [] };
  const count = ui.terminalBody.children.length;
  (document.getElementById("terminal-command-run") as HTMLButtonElement).click();
  terminal.paletteExec();
  assert.equal(ui.terminalBody.children.length, count);
  assert.ok([...select.options].every((option) => option.value !== command));
  assert.doesNotMatch(document.getElementById("terminal-pad-palette")!.textContent!, /topic echo/);
});

test("/cmd_vel publishes REP-103 angular.z: a left turn is positive", () => {
  for (const id of ["delivery", "patrol", "mapping_mission", "edge_detection"]) {
    const stage = load(id);
    const angularFor = (key: string): number => {
      published.length = 0;
      hold(stage, key, 0.5);
      const twist = published.filter((event) => event.topic.endsWith("cmd_vel")).at(-1);
      assert.ok(twist, `${id} publishes /cmd_vel while turning`);
      const match = /angular\.z:\s*(-?[\d.]+)/.exec(twist.msg);
      assert.ok(match, `${id} publishes angular.z`);
      return Number(match[1]);
    };
    assert.ok(angularFor("a") > 0, `${id}: turning left publishes a positive angular.z`);
    assert.ok(angularFor("d") < 0, `${id}: turning right publishes a negative angular.z`);
  }
});

test("L2 ignores Enter auto-repeat after the focused answer disappears", async () => {
  const keyboard = await server.ssrLoadModule("/src/core/keyboard.ts");
  keyboard.setupKeyboard({
    getCurrentStageId: manager.getCurrentId,
    resetCurrentStage: manager.resetCurrent,
  });
  const stage = load("service_builder");
  connectBuilder();
  askAndReply(stage);
  overlayButton(/Move halfway/).click();
  advance(stage, 3);
  overlayButton(/Ask again/).click();
  advance(stage, 3);
  const choice = overlayButton(/Stream on a topic/);
  choice.focus();
  choice.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  choice.click(); // Simulate the default action of Enter on a native button.
  assert.equal(choice.isConnected, false);
  // The browser sends subsequent repeats to the document after losing focus.
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true }));
  input.syncKeys();
  advance(stage);
  assert.match(ui.info.textContent!, /phase:\s*summary/);
  window.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter" }));
  input.syncKeys();
  advance(stage);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  input.syncKeys();
  advance(stage);
  assert.match(ui.info.textContent!, /phase:\s*done/);
});
