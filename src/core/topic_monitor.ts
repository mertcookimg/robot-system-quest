// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Pseudo "ROS topic monitor" — a fixed-size in-memory log of recent
// publications, rendered in the right-side panel. Stages call `publish()`,
// the terminal queries `recentMessages()`, the main loop calls `render()`.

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

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// The loop visits the monitor every frame. Keep the DOM stable between messages.
const rendered = new WeakMap<HTMLElement, { latest?: TopicEntry; lang: string }>();

export function render(el: HTMLElement): void {
  const latest = log.at(-1);
  const lang = getLang();
  const previous = rendered.get(el);
  if (previous && previous.latest === latest && previous.lang === lang) return;
  rendered.set(el, { latest, lang });
  if (log.length === 0) {
    const wait =
      lang === "ja"
        ? "// 待機中... ステージで操作するとメッセージが流れます"
        : "// idle... move on a stage to see messages";
    el.innerHTML = `<span class="dim">$ ros2 topic echo &lt;topic&gt;\n${wait}</span>`;
    return;
  }
  const t0 = log[0].ts;
  const lines: string[] = [];
  const recent = log.slice().reverse();
  recent.forEach((e, i) => {
    const t = (e.ts - t0).toFixed(2).padStart(6, " ");
    const tp = e.topic.padEnd(18, " ");
    lines.push(
      `<span class="dim">[${t}]</span> <span style="color:${topicColor(e.topic)}">${tp}</span><span>${escapeHtml(e.msg)}</span>`,
    );
    if (i < recent.length - 1) lines.push(`<span class="dim">---</span>`);
  });
  el.innerHTML = lines.join("\n");
}
