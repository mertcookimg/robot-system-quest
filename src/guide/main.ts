// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { setupAnalytics } from "../core/analytics";
import { setupThemeSwitchers } from "../core/theme_switcher";
import { onLangChange } from "../i18n";
import { setupLanguageSwitchers } from "../i18n/language_switcher";
import { setupCardDemos } from "./card_demos";
import { byId } from "./dom";
import { setupGameVideos } from "./game_videos";
import { setupHeroShowcase } from "./hero_showcase";
import { setupLessonVideos } from "./lesson_videos";
import { localizeStaticGuide } from "./localization";
import { setupGuideMenu, setupSectionNavigation } from "./navigation";
import { renderStageGrid } from "./stage_cards";
import { setupStageDialog } from "./stage_dialog";
import { getStages } from "./stages";

setupAnalytics();
localizeStaticGuide();
setupThemeSwitchers();

const stages = getStages();
const games = stages.filter((stage) => stage.mode === "game");
const lessons = stages.filter((stage) => stage.mode === "lesson");
byId("stage-count").textContent = String(stages.length);
function renderCards(): () => void {
  renderStageGrid("game", games);
  renderStageGrid("lesson", lessons);
  return setupCardDemos();
}

let stopDemos = renderCards();
onLangChange(() => {
  stopDemos();
  stopDemos = renderCards();
});
setupLessonVideos(lessons);
setupGameVideos(games);
setupHeroShowcase();

const dialog = byId<HTMLDialogElement>("stage-dialog");
setupStageDialog(dialog);
setupGuideMenu();
setupSectionNavigation(dialog);

setupLanguageSwitchers();
