// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { stageDisplayName } from "../core/stage_labels";
import { getLang } from "../i18n";
import { starGoalsMarkup } from "../lib/star_goals";
import { getGlossaryTerm, type GlossaryTerm } from "../learning/glossary";
import { channelNote, nodeRole } from "../learning/graph_labels";
import { getLessonLearning } from "../learning/lessons";
import { recommendedInspectionCommand } from "../lib/terminal_commands";
import type { Ros2Concept } from "../types";
import { guideCopyFor } from "./content";
import { escapeHtml } from "./dom";
import { guideText as gt } from "./localization";
import { playLink, stageConcept, videoLink } from "./stage_links";
import type { GuideStage } from "./stages";

function glossary(ids: readonly string[]): GlossaryTerm[] {
  return ids.flatMap((id) => getGlossaryTerm(id, getLang()) ?? []);
}

function termName({ short, full }: GlossaryTerm): string {
  return escapeHtml(short === full ? full : `${short} — ${full}`);
}

function details(section: string, title: string, content: string): string {
  return `<details class="guide-details guide-${section}">
    <summary>${escapeHtml(title)}</summary>${content}
  </details>`;
}

function termList(terms: GlossaryTerm[]): string {
  if (!terms.length) return "";
  const definitions = terms.map(
    (term) => `<dt>${termName(term)}</dt><dd>${escapeHtml(term.meaning)}</dd>`,
  );
  return details(
    "terms",
    gt("用語の意味を確認", "Look up these terms"),
    `<dl>${definitions.join("")}</dl>`,
  );
}

function heading(number: string, label: string, title: string): string {
  return `<div class="article-heading">
    <span>${number}</span>
    <div><small>${label}</small><h3>${escapeHtml(title)}</h3></div>
  </div>`;
}

function communication(stage: GuideStage): string {
  const { topics = [], services = [], actions = [], nodes = [] } = stage.ros2?.state ?? {};
  if (!topics.length && !services.length && !actions.length && !nodes.length) return "";
  const lesson = stage.mode === "lesson";
  function note(name: string, describe: typeof channelNote): string {
    if (!lesson) return "";
    const text = describe(name, getLang());
    return text ? `<small class="graph-note">${escapeHtml(text)}</small>` : "";
  }
  function channel(
    kind: "TOPIC" | "SERVICE" | "ACTION",
    { name, type }: { name: string; type: string },
    endpoints = "",
  ): string {
    return `<div${kind === "ACTION" ? ' class="action-graph-entry"' : ""}>
      <b>${kind}</b>
      <code>${escapeHtml(name)}</code>
      <span>${escapeHtml(type)}</span>
      ${note(name, channelNote)}
      ${endpoints}
    </div>`;
  }
  const nodeList = nodes.map(
    (node) => `<span><i></i>${escapeHtml(node)}${note(node, nodeRole)}</span>`,
  );
  const rows = [
    ...topics.map((topic) => channel("TOPIC", topic)),
    ...services.map((service) => channel("SERVICE", service)),
    ...actions.map((action) =>
      channel(
        "ACTION",
        action,
        `<p><strong>Client</strong> ${escapeHtml(action.clients?.join(", ") || "—")}<br><strong>Server</strong> ${escapeHtml(action.servers?.join(", ") || "—")}</p>`,
      ),
    ),
  ];
  const graph = `<section class="article-section">
    ${heading("04", "ROS 2 GRAPH", gt("通信グラフを読む", "Read the communication graph"))}
    ${nodeList.length ? `<div class="node-strip">${nodeList.join("")}</div>` : ""}
    <div class="topic-list">${rows.join("")}</div>
  </section>`;
  return lesson
    ? details("communication", gt("通信の中身を見る", "Inspect the communication"), graph)
    : graph;
}

function reference(ros: Ros2Concept, command: string): string {
  const cards: string[] = [];
  if (ros.msgTypes.length)
    cards.push(`
    <div class="rail-card">
      <span class="dialog-label">INTERFACES</span>
      <div class="dialog-chips">${ros.msgTypes.map((type) => `<code>${escapeHtml(type)}</code>`).join("")}</div>
    </div>`);
  if (ros.cli.length)
    cards.push(`
    <div class="rail-card">
      <span class="dialog-label">TRY THIS COMMAND</span>
      <pre class="command-block"><span>$</span> ${escapeHtml(command)}</pre>
    </div>`);
  if (ros.realWorld)
    cards.push(`
    <div class="dialog-real">
      <span>REAL ROBOT CONNECTION</span>
      <p>${escapeHtml(ros.realWorld)}</p>
      <a href="https://mertcookimg.github.io/ros2_lecture/" target="_blank" rel="noopener noreferrer">${gt("実機向け講義を見る", "Open the real-robot course")} ↗</a>
    </div>`);
  return cards.join("");
}

function visual(stage: GuideStage, command: string): string {
  const game = stage.mode === "game";
  // The static diagram comes from the generated stage catalog and contains markup.
  const art = game
    ? `<canvas id="lesson-demo-canvas" width="760" height="380" aria-label="${escapeHtml(stageDisplayName(stage))} gameplay animation"></canvas>`
    : `<div class="guide-diagram">${
        stage.diagram ||
        `
      <div class="generic-flow">
        <span>INPUT</span><i></i><span>ROS 2 NODE</span><i></i><span>OUTPUT</span>
      </div>
    `
      }</div>`;
  return `<div class="lesson-visual">
    <div class="lesson-visual-bar">
      <span><i></i> ${game ? gt("プレイ例", "PLAY DEMO") : gt("しくみ図", "SYSTEM DIAGRAM")}</span>
      <span>${game ? gt("デモアニメーション", "DEMO ANIMATION") : gt("教材の説明図", "CONCEPT DIAGRAM")}</span>
    </div>
    <div class="lesson-visual-stage">
      ${art}
      <div class="visual-scanline"></div>
    </div>
    <div class="lesson-visual-status">
      <span>&gt;_ ${escapeHtml(command)}</span>
      <b>${gt("コマンド例", "COMMAND EXAMPLE")}</b>
    </div>
  </div>`;
}

function lessonBody(stage: GuideStage): string {
  const copy = guideCopyFor(stage);
  const stepsTitle =
    stage.id === "image_processing"
      ? gt("操作して確かめる", "Explore through interaction")
      : gt("ロボットが動く仕組み", "How the robot system works");
  const extra = copy.details?.map((text) => `<p>${escapeHtml(text)}</p>`).join("");
  return `
    <section class="article-section article-intro">
      ${heading("01", "OVERVIEW", gt("このステージで学ぶこと", "What you will learn"))}
      <p class="article-lead">${escapeHtml(copy.overview)}</p>
      <aside class="insight-box">
        <span>KEY INSIGHT</span>
        <p>${escapeHtml(copy.insight)}</p>
      </aside>
    </section>
    <section class="article-section">
      ${heading("02", "LEARNING GOALS", gt("学習目標", "Learning goals"))}
      <div class="goal-grid">
        ${copy.goals.map((goal, index) => `<div><b>0${index + 1}</b><p>${escapeHtml(goal)}</p></div>`).join("")}
      </div>
    </section>
    <section class="article-section">
      ${heading("03", "HOW IT WORKS", stepsTitle)}
      <div class="mechanism-steps${copy.steps.length === 4 ? " mechanism-steps--four" : ""}">
        ${copy.steps.map((step, index) => `<div><span>${index + 1}</span><i></i><p>${escapeHtml(step)}</p></div>`).join("")}
      </div>
      <p class="article-body">${gt("図はブラウザ内の教材を表しています。通信の名前や、教材内で試せるコマンドは補足で確認できます。", "The diagram represents this browser simulation. The reference sections show communication names and commands you can try in the simulated terminal.")}</p>
    </section>
    ${communication(stage)}
    <section class="article-section exercise-section">
      ${heading("05", "EXERCISE", gt("観察して考えてみよう", "Observe, test, and explain"))}
      <div class="exercise-card">
        <span>TRY IT</span>
        <p>${escapeHtml(copy.exercise)}</p>
      </div>
    </section>
    ${extra ? details("deepening", gt("もう少し詳しく", "A closer look"), extra) : ""}
  `;
}

export function stageArticle(stage: GuideStage): string {
  const learning = getLessonLearning(stage.id, getLang());
  const terms = glossary(learning?.terms ?? []);
  // An explicit empty list postpones technical names until the learner opens the glossary.
  const intro = learning?.introTerms ? glossary(learning.introTerms) : terms;
  const command = recommendedInspectionCommand(stage.ros2);
  const cards = stage.ros2 ? reference(stage.ros2, command) : "";
  const play = playLink(stage, "dialog");
  return `
    <article class="lesson-page">
      <header class="lesson-page-header">
        <div>
          <div class="dialog-kicker">${stage.mode.toUpperCase()} ${stage.number}</div>
          <h2 id="dialog-stage-title" tabindex="-1">${escapeHtml(stageDisplayName(stage))}</h2>
          <p class="dialog-lead">${escapeHtml(learning?.purpose ?? stageConcept(stage))}</p>
          <div class="dialog-actions">
            ${play}
            ${videoLink(stage, "dialog")}
          </div>
          ${intro.length ? `<p class="lesson-term-names">${intro.map(termName).join("<br>")}</p>` : ""}
        </div>
      </header>
      ${visual(stage, command)}
      ${starGoalsMarkup(stage.id, stage.mode === "game")}
      <div class="lesson-layout">
        <div class="lesson-main">${lessonBody(stage)}</div>
        <aside class="lesson-rail">
          ${termList(terms)}
          ${stage.mode === "lesson" && stage.ros2 ? details("reference", gt("ROS 2・実機での補足", "ROS 2 and real robots"), cards) : cards}
          ${play}
        </aside>
      </div>
    </article>
  `;
}
