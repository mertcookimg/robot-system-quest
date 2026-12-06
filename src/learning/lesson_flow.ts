// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getLang } from "../i18n";
import type { Bilingual } from "../core/stage_def";

const icons = {
  connect:
    '<rect x="3" y="8" width="10" height="16" rx="3"/><rect x="27" y="8" width="10" height="16" rx="3"/><path d="M13 13h14m-14 6h14m-4-10 4 4-4 4m-6-2-4 4 4 4"/>',
  settings:
    '<path d="M8 4v24M20 4v24M32 4v24"/><rect x="4" y="9" width="8" height="6" rx="2"/><rect x="16" y="19" width="8" height="6" rx="2"/><rect x="28" y="6" width="8" height="6" rx="2"/>',
  move: '<path d="M4 26h10V8h20m-6-6 6 6-6 6"/><circle cx="7" cy="26" r="3"/><path d="M20 26h14" stroke-dasharray="2 4"/>',
  sense:
    '<circle cx="8" cy="24" r="3"/><path d="M8 17a7 7 0 0 1 7 7m-7-14a14 14 0 0 1 14 14M8 3a21 21 0 0 1 21 21M8 24 32 6"/>',
  map: '<path d="m3 6 11-3 12 4 11-3v23l-11 3-12-4-11 3ZM14 3v23M26 7v23"/><path d="m7 20 12-9 12 7" stroke-dasharray="2 3"/>',
  image:
    '<rect x="3" y="3" width="34" height="26" rx="3"/><circle cx="12" cy="11" r="3"/><path d="m5 25 11-10 6 6 5-7 8 11"/>',
  arm: '<path d="M4 29h12m-6-1V18l13-9 8 8m-3-1 5 6 4-3m-8 8-5-6"/><circle cx="10" cy="18" r="3"/><circle cx="23" cy="9" r="3"/>',
  learn:
    '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="25" r="3"/><circle cx="20" cy="7" r="3"/><circle cx="20" cy="25" r="3"/><circle cx="34" cy="16" r="3"/><path d="m9 7 8 0M9 9l8 14M9 23l8-14m6 0 8 5m-8 9 8-5M9 25h8"/>',
  compare:
    '<rect x="3" y="4" width="14" height="24" rx="3"/><rect x="23" y="4" width="14" height="24" rx="3"/><path d="M7 22v-7m6 7V9m14 13V9m6 13v-5"/>',
  goal: '<circle cx="20" cy="16" r="13"/><circle cx="20" cy="16" r="7"/><path d="m15 16 4 4 8-9"/>',
} as const;

interface FlowStep {
  icon: keyof typeof icons;
  title: Bilingual;
  text: Bilingual;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );
}

/** Real text reflows on phones and remains readable without shrinking an SVG. */
export function lessonFlow(flow: {
  caption: Bilingual;
  steps: readonly [FlowStep, FlowStep, FlowStep];
}): string {
  const lang = getLang();
  return `<figure class="lesson-flow">
    <figcaption class="lesson-flow-caption">${escapeHtml(flow.caption[lang])}</figcaption>
    <ol class="lesson-flow-steps">${flow.steps
      .map(
        (step, index) => `<li class="lesson-flow-step">
          <div class="lesson-flow-symbol" aria-hidden="true">
            <svg viewBox="0 0 40 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[step.icon]}</svg>
            <span class="lesson-flow-number">${String(index + 1).padStart(2, "0")}</span>
          </div>
          <strong class="lesson-flow-title">${escapeHtml(step.title[lang])}</strong>
          <p class="lesson-flow-text">${escapeHtml(step.text[lang])}</p>
        </li>`,
      )
      .join("")}</ol>
  </figure>`;
}
