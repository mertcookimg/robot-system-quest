// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../../i18n";
import { labFinishLabel } from "../lab_stars";
import { IMITATION_SOURCES, MAX_SAMPLES_PER_CATEGORY, countManualActions } from "../imitation_data";
import { IMITATION_TESTS } from "../imitation_model";
import { MIN_TRAINING_SAMPLES } from "./experiment";
import type { Action, ImitationLab } from "./lab";
import { conditionDetails, primary } from "./prompts";

export function hud({ experiment, displayedResult }: ImitationLab) {
  const { data, current } = experiment;
  const selected = displayedResult?.entrants[0].role ?? experiment.selected;
  return [
    `${tx("今回使うデータ", "Selected data")}: ${data.selected.length} / ${MAX_SAMPLES_PER_CATEGORY * IMITATION_SOURCES.length}`,
    `${tx("学習済み", "Trained")}: ${current?.samples ?? 0}`,
    `${tx("比較対象", "Comparison")}: ${selected === "previous" ? tx("前回 → 今回", "Previous → current") : selected === "initial" ? tx("学習前 → 学習後", "Untrained → trained") : tx("操作再生 → 学習", "Replay → learned")}`,
  ];
}

function updateData(root: HTMLElement, lab: ImitationLab) {
  const {
    mode,
    experiment: { current, dirty, data },
  } = lab;
  const { samples, counts, useSources, selectedCounts } = data;
  const editingData = lab.inspector === "editor";
  root.querySelector<HTMLElement>(".il-brief")!.hidden = mode !== "prepare";
  root.querySelector<HTMLElement>(".il-workshop")!.hidden = !editingData || mode === "prepare";
  const recordSummary = root.querySelector<HTMLElement>(".il-record-summary")!;
  recordSummary.hidden = mode !== "idle" || editingData || !useSources.manual || !counts.manual;
  if (!recordSummary.hidden) {
    const actions = countManualActions(samples);
    root.querySelector<HTMLElement>("[data-action-counts]")!.textContent = tx(
      `保存した操作：↑ ${actions.up}・入力なし ${actions.neutral}・↓ ${actions.down}`,
      `Recorded: ↑ ${actions.up} · no input ${actions.neutral} · ↓ ${actions.down}`,
    );
    const recordingNote = root.querySelector<HTMLElement>("[data-recording-note]")!;
    recordingNote.textContent =
      actions.neutral === counts.manual
        ? tx(
            "上下の操作がありません。このままでも学習できます。",
            "No steering was recorded. You can still train on this data.",
          )
        : !actions.up || !actions.down
          ? tx("上下のうち、一方向だけを記録しました。", "Only one direction was recorded.")
          : "";
    recordingNote.hidden = !recordingNote.textContent;
  }
  for (const source of IMITATION_SOURCES) {
    const row = root.querySelector<HTMLElement>(`[data-category=${source}]`)!;
    if (source === "recovery")
      row.querySelector<HTMLElement>(".il-category-description")!.textContent =
        counts.manual < MIN_TRAINING_SAMPLES
          ? tx("操作データを20件集めると追加できます", "Record 20 driving pairs to unlock")
          : tx("ずれから戻る、生成した補助データ", "Generated examples of returning to the lane");
    row.querySelector<HTMLElement>(".il-category-count")!.textContent =
      `${counts[source]} / ${MAX_SAMPLES_PER_CATEGORY} ${tx("件", "pairs")}`;
    row.classList.toggle("is-selected", useSources[source]);
    const toggle = row.querySelector<HTMLButtonElement>("button")!;
    toggle.setAttribute("aria-checked", String(useSources[source]));
    toggle.textContent = useSources[source] ? tx("✓ 使う", "✓ Use") : tx("使わない", "Exclude");
  }
  const selectedSize = data.selected.length;
  root.querySelector<HTMLElement>(".il-selection-summary")!.textContent = selectedSize
    ? `${tx("今回使うデータ", "Selected for training")}: ${conditionDetails(selectedCounts)} · ${tx("計", "Total")} ${selectedSize}${tx("件", " pairs")}`
    : samples.length
      ? tx(
          "学習に使うデータが0件です。データのあるカテゴリを「使う」にしてください。",
          "No training data selected. Enable a category with recorded data.",
        )
      : tx(
          "まだデータがありません。「自分で記録」から操作データを集めましょう。",
          "No data yet. Choose Record yours to collect your driving data.",
        );
  root.querySelector<HTMLElement>(".il-model-state")!.textContent = dirty
    ? tx("● 選択・データの変更は未学習です", "● Selection or data changes are not trained yet")
    : current
      ? `${tx("学習済み", "Trained")} v${current.revision} · ${conditionDetails(current.counts)}`
      : tx(
          "学習前 · 選択したデータが20件以上で学習できます",
          "Not trained · select at least 20 pairs to train",
        );
  root.querySelector<HTMLElement>(".il-model-state")!.classList.toggle("is-dirty", dirty);
}

function updateSettings(root: HTMLElement, lab: ImitationLab) {
  const {
    mode,
    active,
    currentResult,
    cleared,
    showTestOptions,
    experiment: { current, previous, selected, recorded, dirty },
  } = lab;
  root.querySelector<HTMLElement>(".il-test-setup")!.hidden = !current || dirty || cleared;
  root.querySelector<HTMLElement>(".il-test-options")!.hidden = !showTestOptions;
  root
    .querySelector<HTMLButtonElement>('[data-action="toggle-test-options"]')!
    .setAttribute("aria-expanded", String(showTestOptions));
  const evaluationState = root.querySelector<HTMLElement>(".il-test-setup > p")!;
  evaluationState.textContent = !current
    ? tx(
        "まず記録を用意して学習しましょう。学習後に3条件で走行を比べます。",
        "Prepare examples and train first, then compare driving in 3 conditions.",
      )
    : dirty
      ? tx(
          "データの変更はまだ学習していません。再学習してから比較しましょう。",
          "Data changes are not trained yet. Retrain before comparing.",
        )
      : !currentResult
        ? tx(
            `v${current.revision} はまだ走行テスト前です。学習に使わない3コースを、同じ開始位置で比べます。`,
            `v${current.revision} has not been tested yet. Compare on 3 courses excluded from training, using identical starts.`,
          )
        : tx(
            `v${current.revision} の結果を表示中。条件を変えて再比較できます。`,
            `Showing results for v${current.revision}. You can change the baseline and compare again.`,
          );
  const target = root.querySelector<HTMLSelectElement>("[data-comparison]")!;
  target.value = selected;
  target.disabled = active || cleared;
  target.querySelector<HTMLOptionElement>("option[value=previous]")!.disabled = !previous;
  target.querySelector<HTMLOptionElement>("option[value=replay]")!.disabled = !recorded.length;
  root.querySelector<HTMLSelectElement>("[data-speed]")!.disabled =
    mode === "manual" ||
    mode === "prepare" ||
    mode === "countdown" ||
    mode === "training" ||
    cleared;
}

function updateLive(root: HTMLElement, lab: ImitationLab) {
  const {
    mode,
    running,
    countdown,
    drive: { view, testIndex, progress },
  } = lab;
  const live = root.querySelector<HTMLElement>(".il-live")!;
  live.hidden = !running;
  live.querySelector("span")!.textContent =
    mode === "paused"
      ? tx("一時停止中", "Paused")
      : view === "compare"
        ? `${tx("テスト", "Test")} ${testIndex + 1} / ${IMITATION_TESTS.length}`
        : mode === "countdown"
          ? `${tx("開始まで", "Starting in")} ${Math.ceil(countdown)}`
          : tx("操作を記録中", "Recording");

  live.querySelector("progress")!.value = Math.min(100, progress * 100);
}

function updateButtons(root: HTMLElement, lab: ImitationLab, recordAgain: string) {
  const { cleared, active, inspector, running, mode, panel, currentResult } = lab;
  const { counts } = lab.experiment.data;
  const next = primary(lab);
  const nextButton = root.querySelector<HTMLButtonElement>(".il-flow")!;
  const again = root.querySelector<HTMLButtonElement>(".il-record-again")!;
  const secondary = root.querySelector<HTMLElement>(".il-secondary")!;
  // Keep keyboard and gamepad order aligned with the recommended action.
  if (recordAgain && again.parentElement === secondary) {
    nextButton.before(again);
    again.hidden = false;
  } else if (!recordAgain && again.parentElement !== secondary) {
    secondary.prepend(again);
  }
  again.classList.toggle("il-primary", !!recordAgain);
  nextButton.classList.toggle("il-primary", !recordAgain);
  nextButton.dataset.action = next.action;
  nextButton.textContent = next.label;
  root.querySelector<HTMLElement>("[data-next-hint]")!.textContent = recordAgain || next.hint;
  root.querySelector<HTMLElement>(".il-undo")!.hidden = !lab.canUndo;
  root.querySelector<HTMLElement>(".il-utilities")!.hidden = active;
  root.querySelectorAll<HTMLButtonElement>(".il-utilities button").forEach((button) => {
    button.hidden = cleared && button.dataset.action !== "toggle-help";
  });
  secondary.hidden = !!inspector || cleared;

  const visible: Partial<Record<Action, boolean>> = {
    manual: mode === "idle" && panel === "data" && !!counts.manual && next.action !== "manual",
    cancel: mode === "prepare",
    stop: running && next.action !== "stop",
    finish: currentResult && !active && next.action !== "finish",
    compare: currentResult && !active,
  };
  root.querySelectorAll<HTMLButtonElement>(".il-secondary button").forEach((b) => {
    b.hidden = !visible[b.dataset.action as Action];
  });
  root.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((b) => {
    b.disabled = !lab.allowed(b.dataset.action as Action);
    if (b.dataset.action === "finish") {
      const label = b === nextButton ? next.label : tx("ここでLessonを完了", "Finish this lesson");
      b.textContent = labFinishLabel(lab.experiment.milestones.stars, label);
    }
  });
}

export function refreshPanel(root: HTMLElement, lab: ImitationLab, recordAgain: string) {
  const { mode, active, cleared, running, currentResult, inspector, panel, showDetails } = lab;
  const { current, data } = lab.experiment;
  const step = lab.workflowStep;
  const editingData = inspector === "editor";
  const manageOpen = inspector === "management";
  root.querySelectorAll<HTMLElement>(".il-workflow li").forEach((item, i) => {
    if (i === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  root.inert = lab.completionActive;
  root.dataset.panel = panel;
  root.dataset.running = String(running);
  root.dataset.recording = String(running && lab.drive.view === "manual");
  root.dataset.hasResults = String(currentResult);
  root.dataset.editing = String(editingData);
  root.dataset.intro = String(!data.samples.length && !active && !inspector && !cleared);
  root.querySelector<HTMLElement>(".il-body")!.hidden = manageOpen;
  root.querySelector<HTMLElement>(".il-management")!.hidden = !manageOpen;
  root.querySelectorAll<HTMLElement>("[data-pane]").forEach((pane) => {
    pane.hidden = pane.dataset.pane !== panel || running;
  });
  root.querySelector<HTMLElement>(".il-results")!.hidden = !currentResult;
  const detailsToggle = root.querySelector<HTMLButtonElement>("[data-action=toggle-details]")!;
  detailsToggle.hidden = !current && !lab.training;
  detailsToggle.setAttribute("aria-expanded", String(showDetails));
  root.querySelector<HTMLElement>(".il-fit-details")!.hidden = !showDetails || detailsToggle.hidden;
  root.dataset.mode = mode;
  root.dataset.cleared = String(cleared);

  updateButtons(root, lab, recordAgain);
  updateData(root, lab);
  updateSettings(root, lab);
  updateLive(root, lab);
}
