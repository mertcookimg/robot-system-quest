// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { TrainingMilestones } from "../lab_stars";
import {
  appendCategoryData,
  countImitationData,
  defaultImitationSelection,
  emptyImitationCounts,
  imitationTrainingKey,
  selectImitationData,
  type CategorizedDemonstration,
  type ImitationCounts,
  type ImitationSource,
  type ImitationSelection,
} from "../imitation_data";
import {
  createCloningTrainer,
  type ClonedPolicy,
  type Demonstration,
  type LearnerRobot,
} from "../imitation_model";

export const MIN_TRAINING_SAMPLES = 20;

export interface Fit {
  policy: ClonedPolicy;
  initialPolicy: ClonedPolicy;
  dataKey: string;
  counts: ImitationCounts;
  versions: ImitationCounts;
  samples: number;
}

export interface Model extends Fit {
  revision: number;
}

type Baseline =
  { role: "initial" | "previous"; model: Model } | { role: "replay"; actions: readonly number[] };
export type ComparisonTarget = Baseline["role"];
export type Entrants = [Baseline, { role: "current"; model: Model }];
export type Entrant = Entrants[number];
export interface Comparison {
  entrants: Entrants;
  runs: [LearnerRobot[], LearnerRobot[]];
  // Keep the final course with its report, independently of the next trial.
  speed: number;
  course: number;
  testIndex: number;
  robots: LearnerRobot[];
  trails: [number, number][][];
}

// A selection is recomputed when the inputs change, never in the draw loop.
// Fitting, evaluation and undo can retain this version without copying all records.
class Dataset {
  readonly counts: ImitationCounts;
  readonly selected: readonly CategorizedDemonstration[];
  readonly selectedCounts: ImitationCounts;
  readonly key: string;

  constructor(
    readonly samples: readonly CategorizedDemonstration[] = [],
    readonly versions = emptyImitationCounts(),
    readonly useSources: ImitationSelection = defaultImitationSelection(),
  ) {
    this.counts = countImitationData(samples);
    this.selected = selectImitationData(samples, useSources);
    this.selectedCounts = countImitationData(this.selected);
    this.key = imitationTrainingKey(this.counts, versions, useSources);
  }

  append(data: Demonstration[], source: ImitationSource) {
    const samples = appendCategoryData(this.samples, data, source);
    const versions = { ...this.versions, [source]: this.versions[source] + 1 };
    return new Dataset(samples, versions, this.useSources);
  }

  select(source: ImitationSource, enabled: boolean) {
    if (this.useSources[source] === enabled) return this;
    return new Dataset(this.samples, this.versions, { ...this.useSources, [source]: enabled });
  }
}

export function startFit(data: Dataset) {
  const trainer = createCloningTrainer(data.selected);
  const initialPolicy = trainer.snapshot();
  const fit: Fit = {
    dataKey: data.key,
    counts: data.selectedCounts,
    versions: data.versions,
    samples: data.selected.length,
    initialPolicy,
    policy: initialPolicy,
  };
  return { trainer, fit };
}

/** Only completed work belongs in a reset snapshot. */
export class Experiment {
  readonly milestones = new TrainingMilestones();
  data = new Dataset();
  recorded: readonly number[] = [];
  current?: Model;
  previous?: Model;
  result?: Comparison;
  selected: ComparisonTarget = "initial";
  reflection?: "always" | "depends";

  get dirty() {
    return !!this.current && this.current.dataKey !== this.data.key;
  }

  get evaluated() {
    // Each successful fit produces a new model. Only the latest result can match it.
    return !!this.current && this.result?.entrants[1].model === this.current;
  }

  get canTrain() {
    return this.data.selected.length >= MIN_TRAINING_SAMPLES && (!this.current || this.dirty);
  }

  get canCompare() {
    if (!this.current || this.dirty) return false;
    if (this.selected === "previous") return !!this.previous;
    if (this.selected === "replay") return this.recorded.length > 0;
    return true;
  }

  withoutLearning() {
    const experiment = new Experiment();
    experiment.data = this.data;
    experiment.recorded = this.recorded;
    return experiment;
  }

  completeFit(fit: Fit): Model {
    this.previous = this.current;
    this.current = { ...fit, revision: (this.previous?.revision ?? 0) + 1 };
    this.selected = this.previous ? "previous" : "initial";
    return this.current;
  }

  entrants(): Entrants {
    if (!this.current || !this.canCompare) throw new Error("No trained comparison available");
    const baseline: Baseline =
      this.selected === "previous"
        ? { model: this.previous!, role: "previous" }
        : this.selected === "initial"
          ? { model: this.current, role: "initial" }
          : { actions: this.recorded, role: "replay" };
    return [baseline, { model: this.current, role: "current" }];
  }
}
