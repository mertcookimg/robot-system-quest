// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";
import { escapeHtml } from "./escape_html";
import { gameStarGoals } from "./game_stars";
import { guidedStarGoals } from "./guided_stars";
import { labStarGoals } from "./lab_stars";
import { lessonStarGoals } from "./lesson_stars";

// The Guide and the player must agree without loading the executable stages.
export function starGoals(id: string) {
  return gameStarGoals(id) ?? guidedStarGoals(id) ?? lessonStarGoals(id) ?? labStarGoals(id);
}

export function starGoalsMarkup(id: string, game: boolean): string {
  const goals = starGoals(id);
  if (!goals) return "";
  const title = game
    ? tx("星の獲得条件（1人プレイ）", "Star goals · Single player")
    : tx("星の獲得条件", "Star goals");
  const rows = goals
    .map(
      (goal, i) =>
        `<div><dt aria-label="${tx(`星${i + 1}つ`, `${i + 1} ${i ? "stars" : "star"}`)}">${"★".repeat(i + 1)}</dt><dd>${escapeHtml(goal)}</dd></div>`,
    )
    .join("");
  return `<div class="star-goals"><strong>${title}</strong><dl>${rows}</dl></div>`;
}
