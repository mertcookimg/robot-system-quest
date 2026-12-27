// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import catalog from "./stages.generated.json";
import { getLang, withLang } from "../i18n";
import type { StageMeta } from "../types";

// Generated from the executable manifests by npm run gen:guide. This module
// intentionally has no imports of stage factories, controllers or model weights.
interface GuideEntry {
  id: string;
  mode: "game" | "lesson";
  lessonNumber?: number;
  diagram: string | { ja: string; en: string };
  ja: StageMeta;
  en: StageMeta;
}
export interface GuideStage extends StageMeta {
  readonly mode: GuideEntry["mode"];
  readonly number: number;
  readonly code: string;
  readonly diagram: string;
}

// Assign numbers in catalog order once, before e.g. the video player filters
// stages or sorts them by chapter time. Translated fields remain live.
const entries = catalog as GuideEntry[];
const counts = { game: 0, lesson: 0 };
const stages: GuideStage[] = entries.map((entry) => {
  const position = ++counts[entry.mode];
  const number = entry.lessonNumber ?? position;
  return {
    id: entry.id,
    mode: entry.mode,
    number,
    code: `${entry.mode === "lesson" ? "L" : "G"}${String(number).padStart(2, "0")}`,
    get diagram() {
      return typeof entry.diagram === "string" ? entry.diagram : entry.diagram[getLang()];
    },
    get name() {
      return entry[getLang()].name;
    },
    get lesson() {
      return entry[getLang()].lesson;
    },
    get lessonCmd() {
      return entry[getLang()].lessonCmd;
    },
    get ros2() {
      return entry[getLang()].ros2;
    },
  };
});
const byId = new Map(stages.map((stage) => [stage.id, stage]));

export const getStages = (): readonly GuideStage[] => stages;
export const getStage = (id: string): GuideStage | undefined => byId.get(id);
export const playHref = (id: string): string =>
  withLang(`../?direct=stage#${encodeURIComponent(id)}`);
export const getStageModes = (): Map<string, "game" | "lesson"> =>
  new Map(entries.map((entry) => [entry.id, entry.mode]));
export const getLessonNumbers = (): Map<string, number> =>
  new Map(
    stages.filter((stage) => stage.mode === "lesson").map((stage) => [stage.id, stage.number]),
  );
export const getDiagram = (id: string): string => getStage(id)?.diagram ?? "";
