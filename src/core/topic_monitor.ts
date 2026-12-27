// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Pseudo "ROS topic monitor" — a fixed-size in-memory log of recent
// publications, rendered in the right-side panel. Stages call `publish()`,
// the terminal queries `recentMessages()`, the main loop calls `render()`.

import { updateText } from "../lib/update_text";
import { getLang } from "../i18n";
import type { TopicReading } from "../types";

export interface TopicEntry {
  ts: number;
  topic: string;
  msg: string;
  reading?: TopicReading;
}

const MAX_ENTRIES = 14;
const MAX_TOPIC_ENTRIES = 30;
const log: TopicEntry[] = [];
// Frequent telemetry must not evict a different topic's one-off result.
// Topics are stage-defined; both histories are cleared on stage load/restart.
const topicLogs = new Map<string, TopicEntry[]>();

export function publish(topic: string, msg: string, reading?: TopicReading): void {
  const entry = { ts: performance.now() / 1000, topic, msg, reading };
  log.push(entry);
  if (log.length > MAX_ENTRIES) log.shift();
  const entries = topicLogs.get(topic) ?? [];
  entries.push(entry);
  if (entries.length > MAX_TOPIC_ENTRIES) entries.shift();
  topicLogs.set(topic, entries);
}

export function clearLog(): void {
  log.length = 0;
  topicLogs.clear();
}

export function recentMessages(topic?: string, n = 10): TopicEntry[] {
  const filtered = topic ? (topicLogs.get(topic) ?? []) : log;
  return filtered.slice(-n);
}

/** Look up graph activity without copying each topic's history on every frame. */
export function latestMessage(topic: string): TopicEntry | undefined {
  return topicLogs.get(topic)?.at(-1);
}

function topicColor(topic: string): string {
  if (topic.includes("cmd_vel")) return "var(--accent)";
  if (topic.includes("scan")) return "var(--accent-2)";
  if (topic.includes("pose")) return "var(--warn)";
  if (topic.includes("data_collected")) return "var(--ok)";
  return "var(--fg-dim)";
}

function appendRow(el: HTMLElement) {
  const time = el.ownerDocument.createElement("span");
  const topic = el.ownerDocument.createElement("span");
  const message = el.ownerDocument.createTextNode("");
  time.className = "dim";
  el.append(time, topic, message);
  return { time, topic, message };
}

// Keep the same nodes as new messages roll through the bounded log.
const rendered = new WeakMap<
  HTMLElement,
  {
    latest?: TopicEntry;
    lang: string;
    rows: ReturnType<typeof appendRow>[];
  }
>();

export function render(el: HTMLElement): void {
  const latest = log.at(-1);
  const lang = getLang();
  const previous = rendered.get(el);
  if (previous && previous.latest === latest && previous.lang === lang) return;
  const rows = previous?.rows ?? [];
  rendered.set(el, { latest, lang, rows });
  if (!rows.length || rows.length > log.length) {
    el.replaceChildren();
    rows.length = 0;
  }
  if (!latest) {
    const wait =
      lang === "ja"
        ? "// 待機中... ステージで操作するとメッセージが流れます"
        : "// idle... move on a stage to see messages";
    const idle = el.ownerDocument.createElement("span");
    idle.className = "dim";
    idle.textContent = `$ ros2 topic echo <topic>\n${wait}`;
    el.append(idle);
    return;
  }

  const t0 = log[0].ts;
  for (let i = 0; i < log.length; i++) {
    const entry = log[log.length - 1 - i];
    const row = (rows[i] ??= appendRow(el));
    const seconds = (entry.ts - t0).toFixed(2).padStart(6, " ");
    updateText(row.time, `${i ? "\n---\n" : ""}[${seconds}]`);
    updateText(row.topic, entry.topic.padEnd(18, " "));
    const color = topicColor(entry.topic);
    if (row.topic.style.color !== color) row.topic.style.color = color;
    if (row.message.data !== entry.msg) row.message.data = entry.msg;
  }
}
