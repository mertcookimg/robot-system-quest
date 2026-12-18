// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { $ } from "../core/dom";
import { releaseStageInputs } from "../core/input_reset";
import { latestMessage } from "../core/topic_monitor";
import { getLang, onLangChange, tx } from "../i18n";
import type { Ros2State, Stage, TopicReading } from "../types";
import { channelCaption, channelNote, graphOverview, nodeRole } from "./graph_labels";

interface Channel {
  kind: "topic" | "service" | "action";
  name: string;
  type: string;
  from: string[];
  to: string[];
}

// Solid edges follow the topic. Dashed edges show both directions of a
// service or action, with the client in "from" and the server in "to".
function channels(state: Ros2State): Channel[] {
  const result: Channel[] = state.topics.map(({ name, type, pub, sub }) => ({
    kind: "topic",
    name,
    type,
    from: pub ?? [],
    to: sub ?? [],
  }));
  for (const { name, type, clients, node } of state.services ?? []) {
    result.push({ kind: "service", name, type, from: clients ?? [], to: node ? [node] : [] });
  }
  for (const { name, type, clients, servers } of state.actions ?? []) {
    result.push({ kind: "action", name, type, from: clients ?? [], to: servers ?? [] });
  }
  // Put the main connection before the diagnostic outputs in the builders.
  const paired = (item: Channel) => item.from.length && item.to.length;
  const exchange = result.find((item) => item.kind !== "topic" && paired(item));
  if (exchange) return [exchange, ...result.filter((item) => item !== exchange)];
  return result;
}

function vertex(name: string, kind: Channel["kind"] | "node"): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.kind = kind;
  button.dataset.name = name;
  button.setAttribute("aria-controls", "lesson-graph-info");
  if (kind === "service" || kind === "action") {
    const label = document.createElement("small");
    label.textContent = kind;
    button.append(label);
  }
  appendName(button, name);
  button.append(document.createElement("span"));
  return button;
}

// Prefer wrapping on ROS name boundaries to splitting a word mid-label.
function appendName(target: HTMLElement, name: string) {
  for (const [index, part] of name.split(/(?<=\w[_/])/).entries()) {
    if (index > 0) target.append(document.createElement("wbr"));
    target.append(part);
  }
}

const svgNS = "http://www.w3.org/2000/svg";

// Feedback loops and fan-out make the first publisher a poor predictor of
// which side to use. These are layout hints only. All vertices and edges
// still come from Ros2State, including any new nodes added by a lesson.
const labLeftColumn: Record<string, string[]> = {
  imitation_learning: ["/teleop", "/bc_trainer", "/lane_sim"],
  reinforcement_learning: ["/grid_world", "/reward_model", "/rl_lab"],
  vla_lab: ["/instruction_input", "/vla_camera", "/robot_simulator"],
  world_model: ["/world_model", "/world_model_planner", "/world_evaluator"],
};

interface Port {
  peer: HTMLElement;
  dy: number;
}

// Fan out the arrows on each side in the order of their destinations. On
// narrow screens publishers and subscribers share the same side of a topic.
function spacePorts(button: HTMLElement, ports: Port[]) {
  const mid = (peer: HTMLElement) => peer.offsetTop + peer.offsetHeight / 2;
  for (const left of [true, false]) {
    const side = ports.filter(({ peer }) => peer.offsetLeft < button.offsetLeft === left);
    side.sort((a, b) => mid(a.peer) - mid(b.peer));
    const step = Math.min(15, (button.offsetHeight * 0.7) / Math.max(1, side.length - 1));
    side.forEach((port, i) => (port.dy = (i - (side.length - 1) / 2) * step));
  }
}

// Intersect a horizontal line with the node ellipse or interface rectangle.
function port(button: HTMLElement, side: number, dy: number) {
  const rx = button.offsetWidth / 2;
  const ry = button.offsetHeight / 2;
  const dx = button.dataset.kind === "node" ? rx * Math.sqrt(1 - (dy / ry) ** 2) : rx;
  return { x: button.offsetLeft + rx + side * dx, y: button.offsetTop + ry + dy };
}

function wire(
  layer: SVGSVGElement,
  ports: Map<HTMLElement, Port[]>,
  node: HTMLElement,
  channel: HTMLElement,
  outgoing: boolean,
) {
  const group = document.createElementNS(svgNS, "g");
  const path = document.createElementNS(svgNS, "path");
  const arrow = document.createElementNS(svgNS, "polyline");
  const reply =
    channel.dataset.kind === "topic" ? undefined : document.createElementNS(svgNS, "polyline");
  group.append(path, arrow);
  if (reply) {
    path.classList.add("ros-request");
    group.append(reply);
  }
  layer.append(group);
  const a = outgoing ? node : channel;
  const b = outgoing ? channel : node;
  const start = { peer: b, dy: 0 };
  const end = { peer: a, dy: 0 };
  ports.get(a)!.push(start);
  ports.get(b)!.push(end);
  return {
    highlight(selected: HTMLElement) {
      const active = selected === channel || selected === node;
      group.classList.toggle("selected", active);
      if (active) {
        layer.append(group);
        (selected === node ? channel : node).classList.add("connected");
      }
    },
    draw() {
      if (!node.offsetHeight) return;
      const direction = a.offsetLeft < b.offsetLeft ? 1 : -1;
      const { x, y } = port(a, direction, start.dy);
      const { x: endX, y: endY } = port(b, -direction, end.dy);
      const middle = (x + endX) / 2;
      const tip = direction * 7;
      path.setAttribute("d", `M${x},${y} C${middle},${y} ${middle},${endY} ${endX},${endY}`);
      arrow.setAttribute(
        "points",
        `${endX - tip},${endY - 4} ${endX},${endY} ${endX - tip},${endY + 4}`,
      );
      reply?.setAttribute("points", `${x + tip},${y - 4} ${x},${y} ${x + tip},${y + 4}`);
    },
  };
}

function showGrid(grid: HTMLElement, preview: TopicReading["preview"]) {
  grid.replaceChildren();
  grid.hidden = !preview;
  if (!preview) return;
  const policy = preview.kind === "policy";
  const width = policy ? preview.rows[0].length : preview.width;
  grid.style.gridTemplateColumns = `repeat(${width}, 1fr)`;
  const labels: string[] = [];
  if (policy) {
    for (const row of preview.rows) {
      labels.push(row);
      for (const symbol of row) {
        const cell = document.createElement("span");
        cell.textContent = symbol;
        if (symbol === "#") cell.className = "wall";
        if (symbol === "G") cell.className = "goal";
        grid.append(cell);
      }
    }
  } else {
    for (let i = 0; i < preview.data.length; i += 3) {
      const cell = document.createElement("span");
      const pixel = i / 3;
      const rgb = preview.data.slice(i, i + 3);
      cell.style.backgroundColor = `rgb(${rgb.join(",")})`;
      cell.title = `(${pixel % width}, ${Math.floor(pixel / width)}) RGB(${rgb.join(", ")})`;
      if (rgb.some(Boolean)) labels.push(cell.title);
      grid.append(cell);
    }
  }
  grid.setAttribute("aria-label", labels.join(" / "));
}

function createGraph(state: Ros2State, stage: Stage, previous?: string) {
  const { id, lessonCmd } = stage;
  const overview = $("lesson-graph-overview");
  const map = $("lesson-graph-map");
  const info = $("lesson-graph-info");
  const layer = document.createElementNS(svgNS, "svg");
  layer.setAttribute("aria-hidden", "true");
  const nodes = document.createElement("div");
  nodes.className = "ros-nodes";
  const left = document.createElement("div");
  const right = document.createElement("div");
  const center = document.createElement("div");
  nodes.append(left, right);
  map.replaceChildren(layer, nodes, center);

  const connections = channels(state);
  const lab = labLeftColumn[id];
  map.classList.toggle("ros-lab", !!lab);
  const nodeButtons = new Map<string, HTMLButtonElement>();
  const buttons = new Map<HTMLButtonElement, Channel | undefined>();
  const ports = new Map<HTMLElement, Port[]>();
  const wires: ReturnType<typeof wire>[] = [];

  // Place each node just once, even on a feedback path. Follow chains
  // alternately left and right so longer paths fit inside the lesson card.
  function place(name: string, bank: HTMLElement) {
    let button = nodeButtons.get(name);
    if (!button) {
      button = vertex(name, "node");
      button.style.order = String(nodeButtons.size);
      bank.append(button);
      nodeButtons.set(name, button);
      buttons.set(button, undefined);
      ports.set(button, []);
    }
    return button;
  }

  const opposite = (name: string, fallback: HTMLElement) => {
    const bank = nodeButtons.get(name)?.parentElement;
    return bank ? (bank === left ? right : left) : fallback;
  };
  if (lab) {
    // Sort nodes by the mean position of their topics. The same order
    // interleaves both banks when the phone layout collapses to one bank.
    for (const name of state.nodes) {
      const node = place(name, lab.includes(name) ? left : right);
      const rows = connections.flatMap(({ from, to }, row) =>
        from.includes(name) || to.includes(name) ? [row] : [],
      );
      if (rows.length)
        node.style.order = String(Math.round((100 * rows.reduce((a, b) => a + b)) / rows.length));
    }
  }
  for (const channel of connections) {
    const button = vertex(channel.name, channel.kind);
    center.append(button);
    buttons.set(button, channel);
    ports.set(button, []);
    const { from, to } = channel;
    for (const name of from) {
      const node = place(name, opposite(to[0], left));
      wires.push(wire(layer, ports, node, button, true));
    }
    for (const name of to) {
      const node = place(name, opposite(from[0], right));
      wires.push(wire(layer, ports, node, button, false));
    }
  }
  for (const name of state.nodes) place(name, left);
  map.classList.toggle("two-columns", !right.childElementCount || !left.childElementCount);

  const observer = new ResizeObserver(() => {
    for (const [button, ends] of ports) spacePorts(button, ends);
    for (const edge of wires) edge.draw();
  });
  observer.observe(map);
  for (const button of buttons.keys()) observer.observe(button);

  const title = document.createElement("strong");
  const note = document.createElement("div");
  note.className = "ros-note";
  const roles = document.createElement("div");
  roles.className = "ros-roles";
  const reading = document.createElement("div");
  reading.className = "ros-value";
  const grid = document.createElement("div");
  grid.className = "ros-grid";
  grid.setAttribute("role", "img");
  const details = document.createElement("details");
  details.className = "ros-raw";
  const summary = document.createElement("summary");
  const message = document.createElement("code");
  details.append(summary, message);
  info.replaceChildren(title, note, roles, reading, grid, details);
  // Select the same communication channel as the suggested terminal command.
  const focus = lessonCmd.startsWith("ros2 param ")
    ? "/parameter_events"
    : /^ros2 (?:topic echo|service type) (\S+)/.exec(lessonCmd)?.[1];
  let selected =
    [...buttons.keys()].find((button) => button.dataset.name === previous) ??
    [...buttons.keys()].find((button) => button.dataset.name === focus) ??
    center.querySelector("button") ??
    nodeButtons.values().next().value!;

  let lastEntry: ReturnType<typeof latestMessage> | null = null;
  function refresh() {
    for (const [button, channel] of buttons) {
      if (channel?.kind !== "topic") continue;
      const latest = latestMessage(channel.name);
      button.classList.toggle("recorded", !!latest);
      if (button !== selected || lastEntry === latest) continue;
      lastEntry = latest;
      const plain = latest?.reading?.[getLang()];
      const payload = latest?.msg.startsWith(channel.type + " ")
        ? latest.msg
            .slice(channel.type.length)
            .trimStart()
            .replace(/^summary /, "")
        : latest?.msg;
      reading.textContent = latest
        ? tx("最新の記録　", "Latest record  ") + (plain ?? payload)
        : tx("まだ配信されていません", "No messages recorded yet");
      details.hidden = !plain;
      showGrid(grid, latest?.reading?.preview);
      message.textContent = plain ? latest!.msg : "";
    }
  }

  function select(button: HTMLButtonElement) {
    if (selected !== button) details.open = false;
    selected = button;
    for (const item of buttons.keys()) {
      item.classList.remove("connected");
      item.setAttribute("aria-pressed", String(item === selected));
      if (item === selected) item.setAttribute("aria-describedby", info.id);
      else item.removeAttribute("aria-describedby");
    }
    for (const edge of wires) edge.highlight(selected);
    const channel = buttons.get(selected);
    const name = selected.dataset.name!;
    const labels = new Map<string, string[]>();
    function add(label: string, names: string[]) {
      if (names.length) labels.set(label, [...(labels.get(label) ?? []), ...names]);
    }
    if (channel) {
      const type = document.createElement("span");
      appendName(type, channel.type);
      title.replaceChildren(name + " ", type);
      note.textContent = channelNote(name, getLang());
      const topic = channel.kind === "topic";
      add(
        topic ? tx("配信元（Publisher）", "Publisher") : tx("クライアント", "Client"),
        channel.from,
      );
      add(topic ? tx("購読側（Subscriber）", "Subscriber") : tx("サーバー", "Server"), channel.to);
      if (topic && !channel.to.length)
        add(tx("購読側（Subscriber）", "Subscribers"), [tx("この教材では0件", "0 in this lesson")]);
      if (!topic && !channel.from.length)
        add(tx("クライアント", "Client"), [tx("図で省略", "Omitted in this diagram")]);
    } else {
      title.textContent = tx("ノード  ", "Node  ") + name;
      note.textContent = nodeRole(name, getLang(), id);
      for (const item of connections) {
        const topic = item.kind === "topic";
        if (item.from.includes(name))
          add(topic ? tx("配信", "Publishes") : tx("クライアント", "Client"), [item.name]);
        if (item.to.includes(name))
          add(topic ? tx("購読", "Subscribes") : tx("サーバー", "Server"), [item.name]);
      }
    }
    roles.replaceChildren(
      ...Array.from(labels, ([label, names]) => {
        const span = document.createElement("span");
        const heading = document.createElement("b");
        heading.textContent = label;
        span.append(heading, "  ", names.join(", "));
        return span;
      }),
    );
    reading.hidden = channel?.kind !== "topic";
    if (reading.hidden) showGrid(grid, undefined);
    reading.textContent = "";
    details.hidden = true;
    message.textContent = "";
    lastEntry = null;
    refresh();
  }

  function localize() {
    summary.textContent = tx("端末と同じメッセージを見る", "Show the terminal message");
    overview.textContent = graphOverview(id, getLang());
    overview.hidden = !overview.textContent;
    for (const [button, channel] of buttons) {
      const name = button.dataset.name!;
      const label = !channel
        ? tx("ノード", "Node")
        : channel.kind === "topic"
          ? tx("トピック", "Topic")
          : channel.kind;
      const role = channel ? channelCaption(name, getLang()) : nodeRole(name, getLang(), id);
      button.querySelector("span")!.textContent = role;
      button.setAttribute("aria-label", [label, name, role].filter(Boolean).join(" "));
    }
    select(selected);
  }

  for (const button of buttons.keys()) button.addEventListener("click", () => select(button));
  localize();
  return {
    stage,
    state,
    topics: state.topics,
    selection: () => selected,
    refresh,
    localize,
    dispose() {
      observer.disconnect();
      map.replaceChildren();
      info.replaceChildren();
    },
  };
}

let graph: ReturnType<typeof createGraph> | undefined;

export function refreshLessonGraph(): void {
  // Preserve selection when a lesson changes the topic list while the graph is open.
  if (graph && graph.topics !== graph.state.topics) {
    const { stage, state } = graph;
    const name = graph.selection().dataset.name;
    const focused = $("lesson-graph-map").contains(document.activeElement);
    graph.dispose();
    graph = createGraph(state, stage, name);
    if (focused) graph.selection().focus({ preventScroll: true });
  }
  graph?.refresh();
}

export function closeLessonGraph(): void {
  if (!graph) return;
  graph.dispose();
  graph = undefined;
  $("lesson-graph").hidden = true;
  $("lesson-graph-toggle").setAttribute("aria-expanded", "false");
}

export function setupLessonGraph(getStage: () => Stage | undefined): void {
  const toggle = $("lesson-graph-toggle");
  toggle.addEventListener("click", () => {
    releaseStageInputs();
    if (graph) return closeLessonGraph();
    const stage = getStage();
    const state = stage?.ros2?.state;
    if (!state) return;
    $("lesson-graph").hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    graph = createGraph(state, stage);
    // The page reserves scroll padding for the sticky scene below this card.
    // Keep the graph header visible even if the full explanation cannot fit.
    const rect = $("lesson-graph").getBoundingClientRect();
    const shift = Math.min(rect.top - 12, rect.bottom - window.innerHeight + 12);
    if (shift > 0) window.scrollBy(0, shift);
  });
  onLangChange(() => graph?.localize());
}
