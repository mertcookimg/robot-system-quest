// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { countManualActions, type ImitationSource as Source } from "../imitation_data";
import { Drive } from "./drive";
import { Experiment, MIN_TRAINING_SAMPLES, startFit, type Model } from "./experiment";

export type Action =
  | `toggle-${Source}`
  | "answer-a"
  | "answer-b"
  | "answer-c"
  | "toggle-details"
  | "toggle-results"
  | "toggle-test-options"
  | "edit-data"
  | "close-editor"
  | "toggle-help"
  | "toggle-management"
  | "undo-reset"
  | "view-results"
  | "view-learning"
  | "add-recovery"
  | "manual"
  | "start"
  | "cancel"
  | "recovery"
  | "train"
  | "compare"
  | "pause"
  | "stop"
  | "reset-data"
  | "reset-learning"
  | "restart"
  | "finish";
type Mode = "idle" | "prepare" | "countdown" | "manual" | "training" | "compare" | "paused";
export type Panel = "data" | "learn" | "test" | "help";

type Inspector = "editor" | "management" | "help" | "review";
type Note =
  | "ready"
  | "added"
  | "trained"
  | "collected"
  | "stopped"
  | "done"
  | "data-reset"
  | "learning-reset"
  | "restored";

interface ResetSnapshot {
  experiment: Experiment;
  inspector?: Inspector;
  showDetails: boolean;
}

/** The lab has a single active task. Optional panels only override the normal workflow. */
export class ImitationLab {
  experiment = new Experiment();
  inspector?: Inspector;
  showDetails = false;
  showResultDetails = false;
  showTestOptions = false;
  completionActive = false;
  cleared = false;
  speed = 1;
  countdown = 3;
  mode: Mode = "idle";
  note: Note = "ready";
  drive = new Drive();
  training?: ReturnType<typeof startFit>;
  private saved?: ResetSnapshot;

  get active() {
    return this.mode !== "idle";
  }
  get running() {
    return (
      this.mode === "countdown" ||
      this.mode === "manual" ||
      this.mode === "compare" ||
      this.mode === "paused"
    );
  }
  get currentResult() {
    return this.experiment.evaluated && !this.experiment.dirty;
  }
  get displayedResult() {
    return !this.active && this.panel === "test" ? this.experiment.result : undefined;
  }
  get canUndo() {
    return !!this.saved;
  }

  get panel(): Panel {
    if (this.inspector === "help") return "help";
    if (this.mode === "prepare" || this.inspector === "editor") return "data";
    if (this.mode === "training") return "learn";
    if (this.running) return "test";
    const { current, dirty, data } = this.experiment;
    if (!current || dirty || data.selected.length < MIN_TRAINING_SAMPLES) return "data";
    return this.currentResult && this.inspector !== "review" ? "test" : "learn";
  }

  get workflowStep() {
    if (
      this.mode === "prepare" ||
      (this.running && this.drive.view === "manual") ||
      this.inspector === "editor"
    )
      return 0;
    if (this.mode === "training" || this.inspector === "review") return 1;
    if (this.running || this.currentResult) return 2;
    return this.experiment.current && !this.experiment.dirty ? 1 : 0;
  }

  allowed(action: Action): boolean {
    if (this.completionActive) return false;
    if (this.cleared)
      return [
        "restart",
        "toggle-help",
        "toggle-details",
        "toggle-results",
        "view-learning",
        "view-results",
      ].includes(action);
    const { current, result, dirty, canCompare, canTrain, data } = this.experiment;
    switch (action) {
      case "edit-data":
      case "close-editor":
      case "toggle-help":
      case "toggle-management":
      case "toggle-test-options":
      case "manual":
      case "toggle-manual":
        return !this.active;
      case "toggle-details":
      case "reset-learning":
        return !!current || !!this.training;
      case "toggle-results":
        return !!result;
      case "undo-reset":
        return this.canUndo && !this.active;
      case "view-results":
      case "answer-a":
      case "answer-b":
      case "answer-c":
        return !!result && !this.active;
      case "view-learning":
        return !!current && !dirty && !this.active;
      case "reset-data":
        return data.samples.length > 0 || !!current || this.active;
      case "start":
      case "cancel":
        return this.mode === "prepare";
      case "stop":
        return this.running || this.mode === "training";
      case "pause":
        return this.running && this.mode !== "countdown";
      case "recovery":
      case "add-recovery":
      case "toggle-recovery":
        return !this.active && data.counts.manual >= MIN_TRAINING_SAMPLES;
      case "train":
        return !this.active && canTrain;
      case "compare":
        return !this.active && canCompare;
      case "finish":
        return !this.active && this.currentResult;
      case "restart":
        return !this.active;
    }
  }

  /** A reset preserves only completed work for undo. Never keep a live fit or partial trial. */
  reset(keepData: boolean) {
    this.saved = {
      experiment: this.experiment,
      inspector: this.inspector,
      showDetails: this.showDetails,
    };
    this.experiment = keepData ? this.experiment.withoutLearning() : new Experiment();
    this.inspector = undefined;
    this.showDetails = false;
    this.showResultDetails = false;
    this.showTestOptions = false;
    this.mode = "idle";
    this.drive = new Drive();
    this.countdown = 3;
    this.training = undefined;
    this.note = keepData ? "learning-reset" : "data-reset";
  }

  undoReset() {
    if (!this.saved) return;
    this.experiment = this.saved.experiment;
    this.inspector = this.saved.inspector;
    this.showDetails = this.saved.showDetails;
    this.saved = undefined;
    this.note = "restored";
  }

  discardUndo() {
    this.saved = undefined;
  }

  startTraining() {
    this.inspector = undefined;
    this.training = startFit(this.experiment.data);
    this.mode = "training";
    return this.training.fit;
  }

  stepTraining(): Model | undefined {
    if (!this.training) return;
    const { trainer, fit } = this.training;
    trainer.step(2);
    if (!trainer.done) return;
    const model = this.experiment.completeFit({ ...fit, policy: trainer.snapshot() });
    this.training = undefined;
    this.mode = "idle";
    this.note = "trained";
    return model;
  }

  startComparison() {
    this.inspector = undefined;
    this.drive = new Drive(this.experiment.entrants());
    this.mode = "compare";
  }

  completeComparison() {
    const { entrants, runs, course, testIndex, robots, trails } = this.drive;
    if (!entrants) throw new Error("Missing comparison entrants");
    const [baseline, trained] = entrants;
    if (
      baseline.role === "previous" &&
      Boolean(baseline.model.counts.recovery) !== Boolean(trained.model.counts.recovery)
    ) {
      const before = baseline.model;
      const after = trained.model;
      // The selected samples still match the fitted model while a comparison runs.
      const { up, down } = countManualActions(this.experiment.data.selected);
      this.experiment.milestones.compare(
        up > 0 &&
          down > 0 &&
          before.counts.manual === after.counts.manual &&
          before.versions.manual === after.versions.manual,
      );
    }
    this.experiment.result = {
      entrants,
      runs,
      course,
      testIndex,
      robots,
      trails,
      speed: this.speed,
    };
    this.showResultDetails = false;
    this.showTestOptions = false;
    this.mode = "idle";
    this.note = "done";
  }

  stop() {
    this.training = undefined;
    this.mode = "idle";
    this.note = "stopped";
    this.drive = new Drive();
  }
}
