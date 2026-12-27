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

export function starGoalsMarkup(id: string, game: boolean, earned = 0): string {
  const goals = starGoals(id);
  if (!goals || earned >= goals.length) return "";
  const title = earned
    ? tx("次の目標", "Goals for your next try")
    : game
      ? tx("星の獲得条件（1人プレイ）", "Star goals · Single player")
      : tx("星の獲得条件（★1でクリア）", "Star goals · 1 star clears the lesson");
  const rows = goals
    .slice(earned)
    .map((goal, i) => {
      const n = earned + i + 1;
      const label = tx(`星${n}つ`, `${n} ${n === 1 ? "star" : "stars"}`);
      return `<div><dt aria-label="${label}">${game ? "★".repeat(n) : `★${n}`}</dt><dd>${escapeHtml(goal)}</dd></div>`;
    })
    .join("");
  return `<div class="star-goals${game ? "" : " lesson-star-goals"}"><strong>${title}</strong><dl>${rows}</dl></div>`;
}
