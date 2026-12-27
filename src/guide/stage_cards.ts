// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { stageDisplayName } from "../core/stage_labels";
import { cardPreviewFor, guideCopyFor } from "./content";
import { byId, escapeHtml } from "./dom";
import { guideText as gt } from "./localization";
import { playLink, stageConcept, videoLink } from "./stage_links";
import type { GuideStage } from "./stages";

function stageCard(stage: GuideStage): string {
  const { mode, code } = stage;
  const concept = stageConcept(stage);
  const displayName = stageDisplayName(stage);
  const preview = cardPreviewFor(stage);
  const messageTypes = stage.ros2?.msgTypes.slice(0, 2) ?? [];

  return `
    <article class="stage-card stage-card--${mode}">
      <div class="stage-card-top">
        <span class="stage-code">${code}</span>
        <span class="stage-mode">${mode.toUpperCase()}</span>
      </div>
      <p class="stage-concept">${escapeHtml(concept)}</p>
      <h3>${escapeHtml(displayName)}</h3>
      <div class="stage-card-preview" aria-hidden="true">
        <canvas class="card-demo card-demo--${mode}" width="320" height="160" data-stage-demo="${escapeHtml(stage.id)}"></canvas>
      </div>
      <div class="stage-at-glance">
        <div>
          <span>${mode === "game" ? gt("やること", "MISSION") : gt("操作すること", "WHAT YOU CONTROL")}</span>
          <strong>${escapeHtml(preview.action)}</strong>
        </div>
        ${
          mode === "lesson"
            ? `<div>
          <span>${gt("身につくこと", "WHAT YOU WILL LEARN")}</span>
          <strong>${escapeHtml(guideCopyFor(stage).goals[0])}</strong>
        </div>`
            : ""
        }
      </div>
      <div class="stage-tags">
        ${messageTypes.map((type) => `<span>${escapeHtml(type.split("/").at(-1) ?? type)}</span>`).join("")}
      </div>
      <div class="stage-card-actions">
        <button class="stage-detail-button" type="button" data-stage-id="${escapeHtml(stage.id)}" aria-label="${escapeHtml(gt(`${displayName}の説明を読む`, `Read guide: ${displayName}`))}">
          ${gt("説明を読む", "Read guide")} <span>→</span>
        </button>
        ${playLink(stage, "card")}
      </div>
      ${videoLink(stage, "card")}
    </article>
  `;
}

export function renderStageGrid(mode: GuideStage["mode"], stages: readonly GuideStage[]): void {
  byId(`${mode}-grid`).innerHTML = stages.map(stageCard).join("");
  for (const id of [`${mode}-count`, `nav-${mode}-count`]) {
    byId(id).textContent = String(stages.length);
  }
}
