// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Stage manifest helper. Each stage file calls `defineStage(...)` once to
// register itself with the runtime: i18n strings, lesson modal content, and
// the SVG diagram are declared in the manifest, while the stage's runtime
// methods come from the existing `make*()` factory passed as `build`.
//
// stage_catalog.ts registers lightweight menu handles; each selected module
// fills its handle when defineStage() runs. stage_collect.ts evaluates all
// manifests for catalog generation and standalone tests.

import type { Stage } from "../types";
import { getLang, registerLang } from "../i18n";

export type Mode = "game" | "lesson";

export interface Bilingual {
  ja: string;
  en: string;
}

export interface LessonModalContent {
  title: Bilingual;
  learn: Bilingual;
  goal: Bilingual;
  first: Bilingual;
  /** Optional explanation shown inside the Lesson's on-demand support. */
  details?: Bilingual;
}

/** Menu fields shared by eager definitions and the generated lazy catalog. */
interface StageMenuMetadata {
  /** Mode tab the stage belongs to. */
  mode: Mode;
  /** Sort key within the mode. Smaller values appear first. */
  order: number;
  /** Show the local two-player badge before loading the stage implementation. */
  localMultiplayer?: boolean;
}

export interface StageDefinition extends StageMenuMetadata {
  /** Diagram markup; a function localizes its labels whenever the guide opens. */
  diagram?: string | (() => string);

  /**
   * Optional lesson modal content. When provided, the modal auto-opens on
   * the first visit to a stage. Strings are registered as
   * `${stage.id}.lesson.title`, `${stage.id}.lesson.learn`, etc.
   */
  lessonModal?: LessonModalContent;

  /**
   * Additional bilingual strings used by the stage. Keys are registered with
   * the prefix `${stage.id}.`, so `strings.ja["status.go"]` becomes the JA
   * value of `t(\`${stage.id}.status.go\`)` at runtime.
   */
  strings?: { ja: Record<string, string>; en: Record<string, string> };

  /**
   * Build the full Stage (including id, name, lesson, lessonCmd, ros2 and
   * the runtime methods init/update/draw/reset/dispose). Called once at
   * registration time.
   */
  build(): Stage;
}

interface StageRecord {
  def: StageMenuMetadata;
  stage: Stage;
  setImplementation?: (stage: Stage) => void;
  prepare?: () => Promise<void> | undefined;
}

const records = new Map<string, StageRecord>();
const diagrams = new Map<string, string | (() => string)>();
let order: { ids: Record<Mode, readonly string[]>; codes: ReadonlyMap<string, string> } | undefined;

function register(record: StageRecord): void {
  records.set(record.stage.id, record);
  order = undefined;
}

/** Menu order and display numbers change only when a new manifest is registered.
 * Loading a catalog handle fills its implementation without changing its position. */
function stageOrder() {
  if (!order) {
    const ids: Record<Mode, string[]> = { game: [], lesson: [] };
    const codes = new Map<string, string>();
    const sorted = [...records.values()].sort((a, b) => a.def.order - b.def.order);
    for (const {
      stage,
      def: { mode },
    } of sorted) {
      const number = ids[mode].push(stage.id);
      codes.set(stage.id, `${mode === "game" ? "G" : "L"}${number}`);
    }
    order = { ids, codes };
  }
  return order;
}

export function modeIds(mode: Mode): readonly string[] {
  return stageOrder().ids[mode];
}

export function getStageMode(id: string): Mode | undefined {
  return records.get(id)?.def.mode;
}

export function supportsLocalMultiplayer(id: string): boolean {
  return records.get(id)?.def.localMultiplayer === true;
}

export function getStageCode(id: string): string {
  return stageOrder().codes.get(id) ?? "";
}

export function getStage(id: string): Stage | undefined {
  return records.get(id)?.stage;
}

/** Both the result card and its Next action must follow the active stage list.
 * A missing successor means the end of this mode. Standalone stages wrap around. */
export function nextStageId(stages: readonly Stage[], currentId: string): string | undefined {
  const mode = getStageMode(currentId);
  const index = stages.findIndex((stage) => stage.id === currentId);
  if (!mode) return stages[index + 1]?.id ?? stages[0]?.id;
  return stages.find((stage, i) => i > index && getStageMode(stage.id) === mode)?.id;
}

/**
 * Declare a stage. Side effects: builds the stage instance once, registers
 * its i18n entries (prefixed by `${stage.id}.`) and its diagram into runtime
 * registries. Expose the actual ID on the default export so build tools can
 * validate the source file without invoking the stage factory twice.
 */
export function defineStage(def: StageDefinition): StageDefinition & { readonly id: string } {
  const stage = def.build();
  const id = stage.id;

  const ja: Record<string, string> = {};
  const en: Record<string, string> = {};
  if (def.lessonModal) {
    for (const k of ["title", "learn", "goal", "first"] as const) {
      ja[`${id}.lesson.${k}`] = def.lessonModal[k].ja;
      en[`${id}.lesson.${k}`] = def.lessonModal[k].en;
    }
    ja[`${id}.lesson.details`] = def.lessonModal.details?.ja ?? "";
    en[`${id}.lesson.details`] = def.lessonModal.details?.en ?? "";
  }
  if (def.strings) {
    for (const [k, v] of Object.entries(def.strings.ja)) ja[`${id}.${k}`] = v;
    for (const [k, v] of Object.entries(def.strings.en)) en[`${id}.${k}`] = v;
  }
  if (Object.keys(ja).length || Object.keys(en).length) {
    registerLang({ ja, en });
  }

  if (def.diagram) diagrams.set(id, def.diagram);

  const existing = records.get(id);
  if (existing?.setImplementation) {
    // Keep the generated ordering stable as individual modules arrive.
    existing.setImplementation(stage);
  } else {
    register({ def, stage });
  }
  return { ...def, id };
}

/** Lightweight menu data; executable manifests remain the source of truth. */
export interface StageListing extends StageMenuMetadata {
  id: string;
  ja: { name: string; lesson: string };
  en: { name: string; lesson: string };
}

/** Register a stable stage handle without evaluating its implementation. */
export function registerStageLoader(listing: StageListing, load: () => Promise<unknown>): void {
  // An eagerly imported module will not execute defineStage a second time.
  if (records.has(listing.id)) return;
  let implementation: Stage | undefined;
  let pending: Promise<void> | undefined;
  const stage: Stage = {
    id: listing.id,
    get name() {
      return implementation?.name ?? listing[getLang()].name;
    },
    get lesson() {
      return implementation?.lesson ?? listing[getLang()].lesson;
    },
    get lessonCmd() {
      return implementation?.lessonCmd ?? "";
    },
    get ros2() {
      return implementation?.ros2;
    },
    get learningHint() {
      return implementation?.learningHint?.bind(implementation);
    },
    init(context) {
      if (!implementation) throw new Error(`Stage ${listing.id} has not loaded`);
      implementation.init(context);
    },
    update(dt) {
      implementation?.update(dt);
    },
    draw() {
      implementation?.draw();
    },
    reset() {
      implementation?.reset();
    },
    dispose() {
      implementation?.dispose();
    },
  };
  register({
    def: listing,
    stage,
    setImplementation(value) {
      implementation = value;
    },
    prepare() {
      // Registration can run before import() settles. All concurrent callers
      // must observe the same success or failure, even after defineStage().
      if (pending || implementation) return pending;
      pending = load()
        .then(() => {
          if (!implementation) throw new Error(`Stage ${listing.id} did not register`);
          pending = undefined;
        })
        .catch((error: unknown) => {
          implementation = undefined;
          pending = undefined;
          throw error;
        });
      return pending;
    },
  });
}

/** Already loaded stages and standalone test stages need no asynchronous work. */
export function prepareStage(stage: Stage): Promise<void> | undefined {
  const record = records.get(stage.id);
  return record?.stage === stage ? record.prepare?.() : undefined;
}

/**
 * All registered stage instances, sorted by mode (game before lesson) then
 * by `order`. Both eager registration and lazy catalog handles use this order.
 */
export function getStages(): Stage[] {
  return [...modeIds("game"), ...modeIds("lesson")].map((id) => records.get(id)!.stage);
}

/** Catalog generators receive snapshots, never a mutable reference to the registry. */
export function getLessonNumbers(): Map<string, number> {
  return new Map(modeIds("lesson").map((id, i) => [id, i + 1]));
}

export function getStageModes(): Map<string, Mode> {
  return new Map([...records].map(([id, { def }]) => [id, def.mode]));
}

/** Lesson modal looks up the diagram in the currently selected language. */
export function getDiagram(stageId: string): string {
  const diagram = diagrams.get(stageId);
  return typeof diagram === "function" ? diagram() : (diagram ?? "");
}
