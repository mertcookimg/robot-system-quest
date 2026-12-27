// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { lessonFlow } from "../../learning/lesson_flow";
import { labFinishLabel, worldStars } from "../../lib/lab_stars";
import { setLessonProgress } from "../../lib/lesson_progress";
import { stageColor } from "../../lib/stage_colors";
import type { GameContext, Stage } from "../../types";
import { defineStage } from "../../core/stage_def";
import { theme, themeColor, withA } from "../../core/theme";
import { tx, onLangChange } from "../../i18n";
import { clearBackground, drawRobotBody } from "../../lib/draw";
import { registerOverlayPad, unregisterOverlayPad } from "../../lib/overlaypad";
import {
  WORLD_INITIAL,
  WORLD_HORIZON,
  WORLD_PUSH_SECONDS,
  WORLD_VIEW_MIN,
  WORLD_VIEW_MAX,
  WORLD_TARGET_X,
  WORLD_MODEL_INFO,
  predictWorldCandidates,
  planWorldAction,
  simulateWorldTrajectory,
  type WorldAction,
  type WorldGoal,
  type WorldState,
  type WorldTrajectory,
} from "../../lib/world_model";
import "../../styles/30-world-model.css";

type Rollout = WorldTrajectory;
type Selection = "plan" | "manual";
const EXPERIMENTS = ["near", "far", "moving"] as const;
type Experiment = (typeof EXPERIMENTS)[number];
type Candidates = ReturnType<typeof predictWorldCandidates>;
type Comparison = {
  experiment: Experiment;
  goal: WorldGoal;
  initial: WorldState;
  candidates: Candidates;
  action: WorldAction;
  source: Selection;
  prediction: Rollout;
  actual: Rollout;
  error: number;
};
const ACTIONS: readonly WorldAction[] = ["weak", "strong", "none"];
const TOPIC_OBSERVATION = "/world_model/observation";
const TOPIC_GOAL = "/world_model/goal";
const TOPIC_FORECASTS = "/world_model/forecasts";
const TOPIC_TRIAL = "/world_model/trial";
const TOPIC_MEASUREMENT = "/world_model/measurement";
const TOPIC_RESULT = "/world_model/result";
const goalName = (goal: WorldGoal) =>
  goal === "near" ? tx("近い目標", "Near target") : tx("遠い目標", "Far target");
const goalFor = (experiment: Experiment): WorldGoal => (experiment === "near" ? "near" : "far");
const initialFor = (experiment: Experiment): WorldState => ({
  ...WORLD_INITIAL,
  velocity: experiment === "moving" ? 1.2 : 0,
});
const experimentName = (experiment: Experiment) =>
  experiment === "near"
    ? tx("止まっている箱を押す", "Push a stationary box")
    : experiment === "far"
      ? tx("目標を遠くする", "Move the target farther away")
      : tx("動いている箱を押す", "Push a box already moving");
const initialName = (initial: WorldState) =>
  initial.velocity === 0
    ? tx("開始時：止まっている", "Initially: at rest")
    : tx(
        `開始時：右へ動いている（${initial.velocity.toFixed(1)} m/s）`,
        `Initially: ${initial.velocity.toFixed(1)} m/s right`,
      );
const experimentHint = (experiment: Experiment) =>
  experiment === "near"
    ? tx(
        "3つの押し方で、2秒後の場所を予想します。",
        "Predict the position after 2 s for three pushes.",
      )
    : experiment === "far"
      ? tx(
          "目標だけ遠くしました。同じ押し方の予想は変わる？",
          "Only the target changed. Will the same push's prediction change?",
        )
      : tx(
          "目標は同じ。最初から動いている箱なら、予想は変わる？",
          "Same target, but the box starts moving. Will predictions change?",
        );
const pushes = {
  weak: { ja: "弱く押す", en: "Push gently" },
  strong: { ja: "強く押す", en: "Push firmly" },
  none: { ja: "押さない", en: "Do not push" },
};
const actionName = (action: WorldAction) => tx(pushes[action].ja, pushes[action].en);
const distance = (meters: number) =>
  meters > 0 && meters < 0.001 ? tx("0.001 m未満", "less than 0.001 m") : `${meters.toFixed(3)} m`;
const position = (x: number) => {
  const delta = x - WORLD_INITIAL.x;
  return Math.abs(delta) < 0.001
    ? tx("ほぼ開始位置（移動0.001 m未満）", "At the start (less than 0.001 m moved)")
    : delta >= 0
      ? tx(`開始位置から右へ ${distance(delta)}`, `${distance(delta)} right of the start`)
      : tx(`開始位置から左へ ${distance(-delta)}`, `${distance(-delta)} left of the start`);
};
const formatMeters = (meters: number) =>
  meters > 0 && meters < 0.001 ? "< 0.001 m" : `${meters.toFixed(3)} m`;
const movement = (x: number) => formatMeters(Math.abs(x - WORLD_INITIAL.x));

export function makeWorldModel(): Stage {
  let g: GameContext;
  let originalCanvasHeight = 500;
  let root: HTMLElement | undefined, dock: HTMLElement;
  let workbench: HTMLElement | undefined;
  let layoutSlots: Array<{ node: HTMLElement; marker: Comment }> = [];
  let completionSlot: { node: HTMLElement; marker: Comment } | undefined;
  let offLang = () => {};
  let experiment: Experiment = "near";
  let initial = initialFor(experiment);
  let goal: WorldGoal = "near";
  let action: WorldAction = "weak";
  let selection: Selection | undefined;
  let candidates: Candidates;
  let prediction: Rollout;
  let actual: Rollout | undefined;
  // Keep the latest completed run per action, newest first for the Review button.
  let records: Partial<Record<Experiment, Comparison[]>> = {};
  const variedTrials = () => Object.values(records).filter((runs) => runs.length > 1);
  const trialsWithBaseline = () =>
    variedTrials().filter((runs) => runs.some((run) => run.action === "none")).length;
  const stars = () => worldStars(variedTrials().length, trialsWithBaseline());
  let running = false,
    paused = false,
    details = false,
    cleared = false,
    completionActive = false;
  let note: "ready" | "done" | "stopped" = "ready";
  let playback = 0,
    elapsed = 0;
  let runNumber = 0;
  const count = () => Object.keys(records).length;
  const complete = () => count() === EXPERIMENTS.length;
  const nextExperiment = () => EXPERIMENTS.find((choice) => !records[choice]);
  const phase = () => (running ? 2 : note === "done" ? 3 : selection ? 1 : 0);
  const intent = () =>
    cleared
      ? "reset"
      : running
        ? "pause"
        : note === "done"
          ? complete()
            ? "finish"
            : "next"
          : selection
            ? "run"
            : "plan";
  const el = <T extends HTMLElement = HTMLElement>(key: string) =>
    root!.querySelector<T>(`[data-world="${key}"]`)!;
  const btn = (key: string) =>
    root!.querySelector<HTMLButtonElement>(`button[data-action="${key}"]`)!;
  const focus = (key: string) => btn(key).focus({ preventScroll: true });
  const button = (key: string, label: string, primary = false) =>
    `<button type="button" data-action="${key}" class="world-button${primary ? " world-primary" : ""}">${label}</button>`;
  function forecastComparison(from: Comparison, to: Experiment, forecasts: Candidates): string {
    const fromNumber = EXPERIMENTS.indexOf(from.experiment) + 1;
    const toNumber = EXPERIMENTS.indexOf(to) + 1;
    return tx(
      `弱く押す予想（${fromNumber}→${toNumber}回目）：${movement(from.candidates.weak.finalX)} → ${movement(forecasts.weak.finalX)}`,
      `Gentle push (${fromNumber}→${toNumber}): ${movement(from.candidates.weak.finalX)} → ${movement(forecasts.weak.finalX)}. Both predictions.`,
    );
  }
  function mountLayout(): void {
    // The completion lifecycle also applies when the controls use the fallback dock.
    const completion = document.getElementById("clear-overlay");
    if (completion?.parentElement) {
      const marker = document.createComment("world-model-completion-slot");
      completion.before(marker);
      completionSlot = { node: completion, marker };
      completion.classList.add("world-completion-layer");
      document.body.append(completion);
      completion.addEventListener("clear-overlay-close", onCompletionClose);
    }
    const scene = g.canvas.parentElement;
    const controls = document.getElementById("stage-controls-dock");
    // The fallback overlay may live inside the scene; never create a DOM cycle.
    if (
      !scene ||
      scene === document.body ||
      !controls ||
      !scene.parentElement ||
      !controls.parentElement ||
      scene.contains(controls) ||
      controls.contains(scene)
    )
      return;
    layoutSlots = [scene, controls].map((node) => {
      const marker = document.createComment("world-model-layout-slot");
      node.before(marker);
      return { node, marker };
    });
    workbench = document.createElement("div");
    workbench.className = "world-workbench";
    layoutSlots[0].marker.after(workbench);
    workbench.append(scene, controls);
  }
  function restoreLayout(): void {
    if (completionSlot) {
      const { node, marker } = completionSlot;
      node.removeEventListener("clear-overlay-close", onCompletionClose);
      node.classList.remove("world-completion-layer");
      marker.replaceWith(node);
      completionSlot = undefined;
    }
    for (const { node, marker } of layoutSlots) marker.replaceWith(node);
    layoutSlots = [];
    workbench?.remove();
    workbench = undefined;
  }
  function clearTrial(): void {
    paused = false;
    actual = undefined;
    playback = 0;
    note = "ready";
  }
  // Report the shared snapshot when the predictions are revealed. Changing a
  // manual choice reuses the same predictions, as does changing only the goal.
  function publishPlanningInputs(): void {
    const target = WORLD_TARGET_X[goal];
    g.publish(
      TOPIC_OBSERVATION,
      `data: ${JSON.stringify(`initial_x=${initial.x} initial_velocity=${initial.velocity}`)}`,
      {
        ja: `箱の開始位置は x = ${initial.x} m、初速は ${initial.velocity} m/s です。`,
        en: `The box starts at x = ${initial.x} m with a velocity of ${initial.velocity} m/s.`,
      },
    );
    g.publish(TOPIC_GOAL, `data: ${target}`, {
      ja: `目標位置は x = ${target} m。開始位置から右へ ${movement(target)} です。`,
      en: `The target is at x = ${target} m, ${movement(target)} right of the start.`,
    });
    const { weak, strong, none } = candidates;
    const forecasts = `horizon_s=${WORLD_HORIZON} weak_x=${weak.finalX} strong_x=${strong.finalX} none_x=${none.finalX}`;
    g.publish(TOPIC_FORECASTS, `data: ${JSON.stringify(forecasts)}`, {
      ja: `${WORLD_HORIZON}秒後の予測移動量は、弱く押すと ${movement(weak.finalX)}、強く押すと ${movement(strong.finalX)}、押さなければ ${movement(none.finalX)} です。`,
      en: `Predicted travel after ${WORLD_HORIZON} s is ${movement(weak.finalX)} for a gentle push, ${movement(strong.finalX)} for a firm push and ${movement(none.finalX)} for no push.`,
    });
  }
  function prepare(manual?: WorldAction): void {
    if (!selection) publishPlanningInputs();
    action = manual ?? planWorldAction(candidates, WORLD_TARGET_X[goal]).action;
    selection = manual ? "manual" : "plan";
    prediction = candidates[action];
    clearTrial();
  }
  function changeExperiment(next: Experiment): void {
    const nextInitial = initialFor(next);
    // Goals affect only the planner. Recompute forecasts only when the state changes.
    if (
      initial.x !== nextInitial.x ||
      initial.velocity !== nextInitial.velocity ||
      initial.time !== nextInitial.time
    )
      candidates = predictWorldCandidates(nextInitial);
    experiment = next;
    initial = nextInitial;
    goal = goalFor(next);
    selection = undefined;
    prediction = candidates[action];
    clearTrial();
  }
  // Offer the other half of this comparison. Once all trials have a result,
  // also let the learner revisit comparisons skipped in earlier trials.
  function nextComparison(): { trial: Experiment; choice: WorldAction } | undefined {
    if (cleared || running || note !== "done") return;
    for (const trial of [experiment, ...(complete() ? EXPERIMENTS : [])]) {
      const runs = records[trial];
      if (!runs) continue;
      if (!runs.some((run) => run.action === "none")) return { trial, choice: "none" };
      if (runs.length === 1) return { trial, choice: "weak" };
    }
  }
  function status(): string {
    if (cleared)
      return tx(
        "Lessonは完了しました。補足で結果を見返すか、最初から試せます。",
        "Lesson complete. Review the results in More, or start again.",
      );
    if (paused)
      return tx("一時停止中。再開して確かめましょう。", "Paused. Resume to check the motion.");
    if (running)
      return tx(
        "青い破線＝予想、黄色い箱＝実際。",
        "Blue outline: prediction. Yellow box: actual.",
      );
    if (note === "stopped")
      return records[experiment]
        ? tx(
            "再生を中止しました。前回の比較結果は残っています。",
            "Playback stopped. Your previous comparison is preserved.",
          )
        : tx(
            "途中で中止しました。この実行は比較に数えません。",
            "Stopped early. This run does not count as a comparison.",
          );
    if (note === "done")
      return complete()
        ? tx(
            `3実験完了。押す・押さないの比較は${trialsWithBaseline()}/3件。「補足」で実験と押し方を選べます。`,
            `All 3 trials complete. Push versus no push compared in ${trialsWithBaseline()}/3 trials. Choose a trial and another action in More.`,
          )
        : tx(
            "表の同じ行で、予想と実際を見比べましょう。",
            "Compare prediction and actual result in the same table row.",
          );
    return selection
      ? selection === "plan"
        ? tx(
            `「${actionName(action)}」の予想が目標に最も近いです。`,
            `Suggested: ${actionName(action)}. Closest to the target in prediction.`,
          )
        : tx(
            `自分で選択：「${actionName(action)}」。予想を確かめます。`,
            `Your choice: ${actionName(action)}. Check its prediction.`,
          )
      : experimentHint(experiment);
  }
  function build(): void {
    const active = document.activeElement as HTMLElement | null;
    const focusedAction = active && root?.contains(active) ? active.dataset.action : undefined;
    if (root) {
      unregisterOverlayPad(root);
      root.remove();
    }
    dock = document.getElementById("stage-controls-dock") ?? g.overlay;
    dock.hidden = false;
    root = document.createElement("section");
    root.className = "world-lab";
    root.setAttribute("aria-label", tx("世界モデルミニラボ", "World Model Mini Lab"));
    root.innerHTML = `
      <div class="world-heading"><h3 data-world="experiment"></h3><span data-world="progress" class="world-badge"></span></div>
      <p data-world="conditions" class="world-conditions"></p>
      <div class="world-next"><div class="world-actions">${button("continue", tx("予想を見る", "See predictions"), true)}${button("details", tx("補足", "More"))}</div></div>
      <p data-world="status" class="world-status" role="status" aria-live="polite"></p>
      <table data-world="candidates" class="world-candidates"><caption>${tx("開始位置から進む距離 · 2秒後", "Distance from the start · after 2 s")}</caption><thead><tr><th scope="col">${tx("押し方", "Push")}</th><th scope="col">${tx("予想", "Prediction")}</th><th scope="col">${tx("実際", "Actual")}</th></tr></thead><tbody>${ACTIONS.map((a) => `<tr data-candidate="${a}" data-selected="false"><th scope="row"><span data-pick aria-hidden="true"></span>${actionName(a)}</th><td><strong data-forecast></strong></td><td><strong data-actual></strong></td></tr>`).join("")}</tbody></table>
      <div data-world="compare" class="world-next" hidden>${button("compare", "")}</div>
      <p data-world="forecast-comparison" class="world-comparison" hidden></p>
      <p data-world="insight" class="world-insight" hidden></p>
      <section data-world="details" id="world-details" class="world-details" hidden>
        <p class="world-intro">${tx("ボールを押すとき、動く先を想像しますね。ロボットにも、動きの記録から学んだしくみで、押した結果を予想させてみましょう。", "Before pushing a ball, you imagine where it will go. Let a robot predict a push using a mechanism learned from motion records.")}</p>
        <p data-world="experiment-hint"></p><p data-world="selection"></p>
        <h4>${tx("操作", "Controls")}</h4>
        <div class="world-actions world-utilities">${button("stop", tx("再生を中止", "Stop playback"))}${button("skip", tx("結果へ進む", "Skip to result"))}${button("retry", tx("この条件でもう一度", "Try this setup again"))}${button("review", tx("保存した結果を見る", "View saved result"))}${button("reset", tx("最初から", "Start over"))}</div>
        <section data-world="results" class="world-results"><h4>${tx("これまでの記録", "Saved results")}</h4><p class="world-scope">${tx("2秒時点の比較です。停止位置ではありません。実際の動きもシミュレーションです。", "Compared at 2 s, not the stopping position. Actual motion is simulated too.")}</p><div data-world="records" class="world-records"></div><p data-world="result-comparison" class="world-comparison"></p></section>
        <div data-world="model" class="world-model"><h4>${tx("世界モデルは学習済み", "The world model is pretrained")}</h4><p>${tx(`${WORLD_MODEL_INFO.samples.toLocaleString()}件の記録で「今の位置・速度 ＋ 力 → 次の位置・速度」を学んでいます。学習待ちはありません。`, `Trained on ${WORLD_MODEL_INFO.samples.toLocaleString()} records of position, velocity and force → next position and velocity. No training wait.`)}</p></div>
        <h4>${tx("任意：実験を選んで試す", "Optional: choose a trial")}</h4>
        <div class="world-choices" role="group" aria-label="${tx("実験の条件", "Trial setup")}">${EXPERIMENTS.map((key) => button(`experiment-${key}`, experimentName(key))).join("")}</div>
        <h4>${tx("任意：押し方を自分で選ぶ", "Optional: choose a push yourself")}</h4>
        <div class="world-choices" role="group" aria-label="${tx("押し方を手動で選ぶ", "Select a push manually")}">${ACTIONS.map((a) => button(a, actionName(a))).join("")}</div>
        <p>${tx("計画器の選択と違う押し方も試せます。目標から離れる結果でも、予測と実際の比較として記録します。", "You can try a different push from the planner's choice. A result far from the target still counts as a forecast comparison.")}</p>
        <h4 class="world-step">${tx("モデル・予測・計画は別の役割", "Model, forecast and planner have different roles")}</h4>
        <p>${tx("世界モデルは、環境の状態変化を表す内部モデルです。このLessonは数値状態の変化を学んだ小さな順モデルを使います。モデルが各候補の未来を予測し、別の計画器が予測位置と目標の距離で候補を選びます。目標はモデルの入力に含めず、選択の基準にだけ使います。", "A world model is an internal model of how the environment changes. This lesson uses a small learned forward model of numerical states. It predicts each candidate's future; a separate planner selects a candidate using the distance between forecast and target. The goal is a selection criterion, not a model input.")}</p>
        <p>${tx("この小型モデルは、シミュレーションで得た『今の位置・速度・力 → 次の位置・速度』のデータから事前学習しています。予測では学習したモデルを繰り返し使います。実際の動きを計算する物理シミュレータは別で、予測を正解に合わせ直すことはしません。", "This small model was trained on simulated transitions: current position, velocity and force → next position and velocity. Prediction repeatedly uses the learned model. The physical simulator that produces the actual motion is separate; predictions are not corrected to match its answer.")}</p>
        <p>${tx(`全実験の開始位置は同じ。実験1・2は静止、実験3は右へ1.2 m/sで動いている状態から始めます。全候補を同じ初期状態から予測し、選んだ1候補だけをその初期状態で実行します。押す場合は最初の${WORLD_PUSH_SECONDS}秒だけ力を加え、その後は滑って減速します。予測にも、この力を加える予定を使います。破線は実行前に予測した${WORLD_HORIZON}秒後の位置で、実行中も固定です。実際の同時刻の位置との差が予測誤差です。`, `All trials start at the same position. Trials 1–2 start at rest; trial 3 starts moving right at 1.2 m/s. Predict all candidates from the same initial state, then execute only the selected candidate from that state. Force is applied only during the first ${WORLD_PUSH_SECONDS} seconds, then the box coasts and slows. Prediction uses this force schedule too. The dashed box is the forecast at ${WORLD_HORIZON} seconds, saved before execution and held fixed. Its difference from the actual position at that time is prediction error.`)}</p>
        <p>${tx("これは3候補を比べる簡単な計画です。実行中に観測を使って計画を更新するMPCや、報酬で方策を学ぶ強化学習は行いません。実行後もモデルは更新しません。箱は2秒後に停止するとは限らず、計画器が評価するのはその時点の位置だけです。", "This is simple planning over three candidates. It does not replan from observations during execution as MPC does, or learn a policy from rewards. The model is not updated after a run. The box may still be moving after two seconds; only its position at that instant is scored.")}</p>
        <p>${tx("先の状態を繰り返し予測すると、誤差が積み重なって大きくなることがあります。今回選ばなかった候補は、この実行では確認していません。3つの実験で比較すれば完了でき、目標への到達や予測精度は完了条件にしません。各実験で押し方ごとに最新の結果を残します。", "Repeated forecasts can accumulate error. Candidates not selected in this run have not been verified by this execution. Compare all three trials to finish; reaching a target or achieving a particular prediction accuracy is not required. Each trial keeps its latest result for each action.")}</p>
        <p>${tx("自由に試すなら、実験3で『押さない』も選んでみましょう。最初から動いている箱は、押さなくても進みます。予測が実際に近いことと、目標に近いことは別です。", "For an extra comparison, select ‘Do not push’ in trial 3. A box already moving continues without a push. Predicting the result accurately and reaching the target are different things.")}</p>
        <p>${tx("位置と速度は数値で与え、画像から推定しません。破線は1つの予測位置で、不確実性の幅ではありません。VLAが動作を出す役割と、世界モデルが結果を予測する役割は組み合わせられます。本教材はDreamer全体や画像・動画生成モデル、実機の再現ではなく、ロボットの接触も簡略化しています。", "Position and velocity are given numerically, not estimated from images. A dashed box is a point prediction, not an uncertainty interval. VLA action generation and world-model prediction can be combined. This lesson does not reproduce Dreamer, image/video generation or physical hardware, and robot contact is simplified.")}</p>
        <h4>${tx("研究とのつながり", "Connection to research")}</h4>
        <p>${tx("世界モデルには数値状態・潜在表現・画像や動画を予測するものがあり、計画や方策学習などに使われます。", "World models predict numerical states, latent representations, or images/video, and can support planning or policy learning.")} <a href="https://www.nature.com/articles/s41586-025-08744-2" target="_blank" rel="noopener noreferrer">DreamerV3 (2025)</a> · <a href="https://arxiv.org/abs/2603.19312" target="_blank" rel="noopener noreferrer">LeWorldModel (2026)</a> ${tx("などが発展例です。このLessonは、学んだ状態変化から行動の結果を予測する基礎を扱います。", "are examples of more advanced systems. This lesson introduces prediction of action outcomes using learned state transitions.")}</p>
        <p>${tx("Tab / Enterで操作。ゲームパッドのAで設定へ。Rで最初から。Lessonを離れると比較記録は消えます。", "Use Tab / Enter. Gamepad A opens controls; R starts over. Comparison records are cleared when leaving this lesson.")}</p>
      </section>`;
    root.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>(
        "button[data-action]",
      );
      if (target && !target.disabled && !target.hidden) act(target.dataset.action!);
    });
    dock.replaceChildren(root);
    registerOverlayPad(root, false);
    renderResults();
    refresh();
    if (focusedAction && !btn(focusedAction).disabled) focus(focusedAction);
  }
  function refresh(): void {
    if (!root) return;
    root.inert = completionActive;
    const step = phase();
    root.dataset.phase = String(step);
    root.dataset.experiment = experiment;
    el("experiment").textContent = experimentName(experiment);
    const startLabel =
      initial.velocity === 0
        ? tx("開始：静止", "Start: at rest")
        : tx(
            `開始：右へ ${initial.velocity.toFixed(1)} m/s`,
            `Start: ${initial.velocity.toFixed(1)} m/s right`,
          );
    el("conditions").textContent =
      `${startLabel} · ${tx("目標", "Target")}: +${distance(WORLD_TARGET_X[goal] - initial.x)}`;
    el("experiment-hint").textContent = experimentHint(experiment);
    const baseline =
      experiment === "far"
        ? records.near?.[0]
        : experiment === "moving"
          ? records.far?.[0]
          : undefined;
    el("forecast-comparison").hidden = !baseline || !selection;
    el("forecast-comparison").textContent =
      baseline && selection ? forecastComparison(baseline, experiment, candidates) : "";
    for (const choice of ACTIONS) {
      const selected = !!selection && choice === action;
      btn(choice).setAttribute("aria-pressed", String(selected));
      btn(choice).disabled = running || cleared;
      const card = root.querySelector<HTMLElement>(`[data-candidate="${choice}"]`)!;
      card.dataset.selected = String(selected);
      card.querySelector<HTMLElement>("[data-forecast]")!.textContent = selection
        ? movement(candidates[choice].finalX)
        : "—";
      card.querySelector<HTMLElement>("[data-actual]")!.textContent =
        selected && note === "done" && actual
          ? movement(actual.finalX)
          : selected && running
            ? tx("確認中", "Checking")
            : tx("未確認", "Unchecked");
      card.querySelector<HTMLElement>("[data-pick]")!.textContent = selected ? "✓" : "";
      card
        .querySelector("th")!
        .setAttribute(
          "aria-label",
          selected
            ? `${actionName(choice)} · ${selection === "plan" ? tx("予想が目標に近い", "Closest prediction") : tx("自分で選択", "Your choice")}`
            : actionName(choice),
        );
    }
    for (const choice of EXPERIMENTS) {
      btn(`experiment-${choice}`).setAttribute("aria-pressed", String(choice === experiment));
      btn(`experiment-${choice}`).disabled = running || cleared;
    }
    el("selection").textContent = selection
      ? `${selection === "plan" ? tx("予想を比べて選択", "Suggested") : tx("自分で選択", "Your choice")}: ${actionName(action)}`
      : tx(
          "動く前の予想と、動かして確かめた結果を並べます。",
          "Keep the prediction and the checked result side by side.",
        );
    const message = status();
    if (el("status").textContent !== message) el("status").textContent = message;
    btn("continue").dataset.intent = intent();
    btn("continue").textContent = cleared
      ? tx("最初から試す", "Start again")
      : running
        ? paused
          ? tx("再開する", "Resume")
          : tx("一時停止", "Pause")
        : note === "done"
          ? complete()
            ? labFinishLabel(stars())
            : tx("次の条件を試す", "Try the next setup")
          : selection
            ? action === "none"
              ? tx("2秒待って確かめる", "Wait 2 s & check")
              : tx("2秒動かして確かめる", "Run for 2 s & check")
            : tx("予想を見る", "See predictions");
    btn("continue").disabled = completionActive;
    const comparison = nextComparison();
    el("compare").hidden = !comparison;
    if (comparison) {
      const number = EXPERIMENTS.indexOf(comparison.trial) + 1;
      const choice = actionName(comparison.choice);
      btn("compare").textContent = tx(
        `実験${number}で${choice}場合を試す`,
        `Try “${choice}” in trial ${number}`,
      );
    }
    const next = btn(comparison ? "compare" : "continue").textContent;
    setLessonProgress(
      [
        tx(`予想と結果 ${count()}/3`, `Prediction vs result ${count()}/3`),
        tx(`押す・押さない ${trialsWithBaseline()}/3`, `Push vs no push ${trialsWithBaseline()}/3`),
      ],
      cleared
        ? tx("Lesson完了", "Lesson complete")
        : running && !paused
          ? tx("黄色い箱と青い破線を見比べよう。", "Compare the yellow box with the blue outline.")
          : tx(`次は「${next}」を押そう。`, `Next, select ${next}.`),
    );
    btn("stop").disabled = !running;
    btn("skip").disabled = !running;
    btn("retry").disabled = running || cleared;
    btn("review").disabled = running || count() === 0;
    btn("reset").disabled = running;
    btn("details").setAttribute("aria-expanded", String(details));
    btn("details").setAttribute("aria-controls", "world-details");
    el("details").hidden = !details;
    el("progress").textContent = tx(
      `実験 ${EXPERIMENTS.indexOf(experiment) + 1} / 3`,
      `Trial ${EXPERIMENTS.indexOf(experiment) + 1} / 3`,
    );
    el("insight").hidden = count() === 0;
    el("insight").textContent =
      count() > 0
        ? tx(
            "世界モデル＝動きの記録から学び、箱の状態と押し方から次の動きを予想するしくみ。",
            "World model: learned from motion records to predict what happens next from the box's state and push.",
          )
        : "";
    g.setStatus(message);
    g.setHud([
      tx("動かす前に結果を予想しよう", "Predict before moving"),
      `${initialName(initial)} · ${goalName(goal)}: ${position(WORLD_TARGET_X[goal])}`,
      selection ? actionName(action) : tx("まずは予想を見る", "First, see predictions"),
    ]);
  }
  function renderResults(): void {
    if (!root) return;
    el("records").replaceChildren();
    for (const choice of EXPERIMENTS) {
      const runs = records[choice];
      if (!runs) continue;
      const [latest] = runs;
      const item = document.createElement("article");
      item.dataset.experiment = choice;
      item.dataset.goal = latest.goal;
      item.dataset.choice = latest.action;
      item.dataset.compared = String(runs.length > 1);
      item.innerHTML = `<h4>${experimentName(choice)}</h4><small>${initialName(latest.initial)} · ${tx("目標", "Target")} ${distance(WORLD_TARGET_X[latest.goal] - latest.initial.x)}</small>`;
      const comparison = document.createElement("div");
      comparison.className = "world-runs";
      for (const record of runs) {
        const row = document.createElement("div");
        row.dataset.actionResult = record.action;
        row.innerHTML = `<small><b>${actionName(record.action)}</b>${record.source === "plan" ? tx("計画器の選択", "Planner's choice") : tx("手動の選択", "Manual choice")}</small><div class="world-metrics"><p data-result="prediction">${tx("予測", "Forecast")}<strong>${movement(record.prediction.finalX)}</strong></p><p data-result="actual">${tx("実際", "Actual")}<strong>${movement(record.actual.finalX)}</strong></p></div><p class="world-error">${tx("予測との差", "Prediction error")}: <strong>${distance(record.error)}</strong></p><p class="world-target-error">${tx("目標との距離", "Target distance")}: <strong>${distance(Math.abs(record.actual.finalX - WORLD_TARGET_X[record.goal]))}</strong></p>`;
        comparison.append(row);
      }
      item.append(comparison);
      el("records").append(item);
    }
    const { near, far, moving } = records;
    const comparison =
      far && moving
        ? forecastComparison(far[0], "moving", moving[0].candidates)
        : near && far
          ? forecastComparison(near[0], "far", far[0].candidates)
          : "";
    el("result-comparison").hidden = !comparison;
    el("result-comparison").textContent = comparison;
  }
  function finishRun(): void {
    if (!actual || !selection) return;
    const returnToPrimary =
      document.activeElement === btn("stop") || document.activeElement === btn("skip");
    g.publish(TOPIC_MEASUREMENT, `data: ${actual.finalX}`, {
      ja: `${WORLD_HORIZON}秒後の箱の位置は x = ${actual.finalX.toFixed(3)} m。実際の移動量は ${movement(actual.finalX)} です。`,
      en: `After ${WORLD_HORIZON} s the simulated box is at x = ${actual.finalX.toFixed(3)} m and has moved ${movement(actual.finalX)}.`,
    });
    const record: Comparison = {
      experiment,
      goal,
      initial: { ...initial },
      candidates: structuredClone(candidates),
      action,
      source: selection,
      prediction: structuredClone(prediction),
      actual: structuredClone(actual),
      error: Math.abs(prediction.finalX - actual.finalX),
    };
    const previous = records[experiment] ?? [];
    records[experiment] = [record, ...previous.filter((run) => run.action !== action)];
    const { error } = record;
    const forecast = movement(prediction.finalX);
    const measured = movement(actual.finalX);
    g.publish(
      TOPIC_RESULT,
      `data: ${JSON.stringify(`experiment=${experiment} goal=${goal} action=${action} source=${selection} predicted_x=${prediction.finalX} actual_x=${actual.finalX} prediction_error_m=${error} initial_x=${initial.x} run=${runNumber}`)}`,
      {
        ja: `実行 #${runNumber}・${pushes[action].ja}。移動量は予測 ${forecast}、実際 ${measured}。予測誤差 ${formatMeters(error)}。`,
        en: `Run #${runNumber} · ${pushes[action].en}. Predicted travel ${forecast}, actual travel ${measured}. Prediction error ${formatMeters(error)}.`,
      },
    );
    running = false;
    paused = false;
    note = "done";
    playback = WORLD_HORIZON;
    if (returnToPrimary) details = false;
    renderResults();
    refresh();
    // Only move focus if its control just became disabled. Let readers stay in More.
    if (returnToPrimary) focus("continue");
  }
  function onCompletionClose(event: Event): void {
    if (!cleared) return;
    completionActive = false;
    refresh();
    const reason = (event as CustomEvent<{ reason: string }>).detail.reason;
    if (reason === "dismiss" || reason === "next") focus("continue");
  }
  function act(key: string): void {
    if (completionActive) return;
    if (key === "continue") key = intent();
    if (cleared && !["details", "review", "reset"].includes(key)) return;
    if (key === "details") {
      details = !details;
      refresh();
      return;
    }
    if (key === "pause" && running) {
      paused = !paused;
      refresh();
      return;
    }
    if (key === "skip" && running) {
      details = false;
      finishRun();
      focus("continue");
      return;
    }
    if (key === "stop" && running) {
      running = false;
      paused = false;
      actual = undefined;
      playback = 0;
      note = "stopped";
      details = false;
      refresh();
      focus("continue");
      return;
    }
    if (running) return;
    if (key === "compare") {
      const comparison = nextComparison();
      if (!comparison) return;
      if (comparison.trial !== experiment) changeExperiment(comparison.trial);
      prepare(comparison.choice);
    } else if (ACTIONS.includes(key as WorldAction)) prepare(key as WorldAction);
    else if (key === "retry") changeExperiment(experiment);
    else if (key === "review" && count() > 0) {
      const saved =
        records[experiment]?.[0] ??
        EXPERIMENTS.map((choice) => records[choice]?.[0]).find((record) => !!record)!;
      experiment = saved.experiment;
      goal = saved.goal;
      initial = { ...saved.initial };
      candidates = saved.candidates;
      action = saved.action;
      selection = saved.source;
      prediction = saved.prediction;
      actual = saved.actual;
      playback = WORLD_HORIZON;
      note = "done";
      renderResults();
    } else if (EXPERIMENTS.some((choice) => key === `experiment-${choice}`))
      changeExperiment(key.slice("experiment-".length) as Experiment);
    else if (key === "plan") prepare();
    else if (key === "next") {
      const next = nextExperiment();
      if (next) changeExperiment(next);
    } else if (key === "run" && selection) {
      running = true;
      paused = false;
      note = "ready";
      playback = 0;
      runNumber++;
      const forecast = movement(prediction.finalX);
      g.publish(
        TOPIC_TRIAL,
        `data: ${JSON.stringify(`experiment=${experiment} goal=${goal} initial_velocity=${initial.velocity} action=${action} source=${selection} predicted_x=${prediction.finalX} initial_x=${initial.x} run=${runNumber}`)}`,
        {
          ja: `実行 #${runNumber}・${pushes[action].ja}。初速 ${initial.velocity} m/s、${WORLD_HORIZON}秒後の予測移動量 ${forecast}。`,
          en: `Run #${runNumber} · ${pushes[action].en}. Initial velocity ${initial.velocity} m/s. Predicted travel after ${WORLD_HORIZON} s is ${forecast}.`,
        },
      );
      // Send the chosen action and predicted endpoint before simulating the trial.
      actual = simulateWorldTrajectory(action, { ...initial });
      refresh();
      focus("continue");
      return;
    } else if (key === "reset") {
      (g.resetStage ?? reset)();
      focus("continue");
      return;
    } else if (key === "finish" && complete()) {
      cleared = true;
      completionActive = true;
      details = false;
      refresh();
      g.awardStars(
        stars(),
        tx(
          "目標と初速を分けて変え、同じ世界モデルの予測と動作の結果を3つの実験で比べました。",
          "Changed target and initial velocity separately, then compared the same world model's forecasts with action outcomes in three trials.",
        ),
        0,
      );
      refresh();
      return;
    }
    details = false;
    refresh();
    focus("continue");
  }
  function reset(): void {
    runNumber = 0;
    const wasMounted = !!root;
    records = {};
    running = false;
    paused = false;
    details = false;
    cleared = false;
    completionActive = false;
    elapsed = 0;
    experiment = "near";
    initial = initialFor(experiment);
    goal = goalFor(experiment);
    action = "weak";
    selection = undefined;
    candidates = predictWorldCandidates(initial);
    prediction = candidates[action];
    clearTrial();
    build();
    if (wasMounted) focus("continue");
  }
  function pauseOnBlur(): void {
    if (running) {
      paused = true;
      refresh();
    }
  }
  function onVisibility(): void {
    if (document.hidden) pauseOnBlur();
  }
  function update(dt: number): void {
    if (cleared) return;
    if (!paused) elapsed += dt;
    if (!running || paused) return;
    playback = Math.min(WORLD_HORIZON, playback + Math.max(0, Math.min(dt, 0.1)));
    if (playback >= WORLD_HORIZON - 1e-9) finishRun();
  }
  function trajectoryX(run: Rollout, time: number): number {
    const next = run.trajectory.findIndex((frame) => frame.time >= time);
    const b = run.trajectory[next < 0 ? run.trajectory.length - 1 : next];
    const a = run.trajectory[Math.max(0, next < 0 ? run.trajectory.length - 1 : next - 1)];
    const alpha = a.time === b.time ? 1 : (time - a.time) / (b.time - a.time);
    return a.x + (b.x - a.x) * alpha;
  }
  function text(
    value: string,
    x: number,
    y: number,
    size = 20,
    color = "#172b4d",
    align: CanvasTextAlign = "center",
  ): void {
    const c = g.ctx;
    c.fillStyle = stageColor(color);
    c.font = `600 ${size}px system-ui, sans-serif`;
    c.textAlign = align;
    c.fillText(value, x, y);
  }
  function draw(): void {
    const c = g.ctx;
    clearBackground(c, g.canvas.width, g.canvas.height);
    const screenX = (x: number) =>
      70 + ((x - WORLD_VIEW_MIN) / (WORLD_VIEW_MAX - WORLD_VIEW_MIN)) * 660;
    const currentX = actual ? trajectoryX(actual, playback) : initial.x;
    const boxX = screenX(currentX),
      y = 145;
    const step = phase();
    const shownCandidates = selection ? ACTIONS : [];
    text(`${goalName(goal)} · ${distance(WORLD_TARGET_X[goal] - WORLD_INITIAL.x)}`, 400, 30, 24);
    c.fillStyle = stageColor("#e8eff7");
    c.fillRect(46, y - 50, 708, 110);
    c.strokeStyle = themeColor("#425570", "#a4b5cd");
    c.lineWidth = 1;
    for (let x = 70; x < 740; x += 33) {
      c.beginPath();
      c.moveTo(x, y + 43);
      c.lineTo(x, y + 49);
      c.stroke();
    }
    c.strokeStyle = theme.fgDim;
    c.setLineDash([3, 5]);
    c.beginPath();
    c.moveTo(screenX(initial.x), y - 52);
    c.lineTo(screenX(initial.x), y + 65);
    c.stroke();
    c.setLineDash([]);
    const targetX = screenX(WORLD_TARGET_X[goal]);
    c.strokeStyle = stageColor("#167346");
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(targetX, y - 55);
    c.lineTo(targetX, y + 65);
    c.moveTo(targetX - 10, y + 65);
    c.lineTo(targetX + 10, y + 65);
    c.stroke();
    text(
      tx(
        `目標 · ${distance(WORLD_TARGET_X[goal] - WORLD_INITIAL.x)}`,
        `Target · ${distance(WORLD_TARGET_X[goal] - WORLD_INITIAL.x)}`,
      ),
      targetX,
      y + 90,
      22,
      "#167346",
    );
    // Keep the same predicted markers visible while the actual box moves.
    for (const choice of shownCandidates) {
      const x = screenX(candidates[choice].finalX);
      const selected = !!selection && choice === action;
      c.fillStyle = withA(theme.accent, selected ? 0.18 : 0.07);
      c.fillRect(x - 20, y - 20, 40, 40);
      text(actionName(choice), x, 80, 22, selected ? "#075f93" : "#586a82");
    }
    c.fillStyle = stageColor("#e9a54b");
    c.fillRect(boxX - 20, y - 20, 40, 40);
    c.strokeStyle = themeColor("#925b00", "#ffe4b5");
    c.lineWidth = 2;
    c.strokeRect(boxX - 20, y - 20, 40, 40);
    c.beginPath();
    c.moveTo(boxX - 20, y - 8);
    c.lineTo(boxX + 20, y - 8);
    c.stroke();
    // Same dimensions and center convention for both boxes. Draw the forecast
    // outline last so even overlapping predictions remain visible as a point.
    for (const choice of shownCandidates) {
      const selected = !!selection && choice === action;
      c.strokeStyle = selected ? theme.accent : theme.fgDim;
      c.lineWidth = selected ? 3 : 1.75;
      c.setLineDash([7, 5]);
      c.strokeRect(screenX(candidates[choice].finalX) - 20, y - 20, 40, 40);
    }
    c.setLineDash([]);
    // Illustrative robot contact follows only the initial applied-force interval.
    const robotBoxX =
      actual && action !== "none"
        ? trajectoryX(actual, Math.min(playback, WORLD_PUSH_SECONDS))
        : initial.x;
    c.save();
    c.translate(screenX(robotBoxX) - 50, y);
    c.scale(1.8, 1.8);
    drawRobotBody(c, 0, elapsed);
    c.restore();
    text(tx("開始", "Start"), screenX(initial.x), y + 90, 22, "#586a82");
    if (initial.velocity > 0 && step < 2) {
      const arrowX = screenX(initial.x) + 30;
      c.strokeStyle = stageColor("#925b00");
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(arrowX, y);
      c.lineTo(arrowX + 45, y);
      c.lineTo(arrowX + 36, y - 6);
      c.moveTo(arrowX + 45, y);
      c.lineTo(arrowX + 36, y + 6);
      c.stroke();
    }
    const actualLabel =
      note === "done" && actual
        ? tx(`実際 · ${WORLD_HORIZON}秒後`, `Actual · after ${WORLD_HORIZON} s`)
        : running
          ? tx(
              `実際 · ${playback.toFixed(1)} / ${WORLD_HORIZON}秒`,
              `Actual · ${playback.toFixed(1)} / ${WORLD_HORIZON} s`,
            )
          : note === "stopped"
            ? tx("中止 · 開始位置に戻しました", "Stopped · returned to the start")
            : tx("まだ動かしていません", "Not executed yet");
    text(paused ? tx("一時停止中", "Paused") : actualLabel, 400, 275, 22, "#925b00");
  }
  return {
    id: "world_model",
    name: "World Model Mini Lab",
    lesson: "Use learned predictions to plan an action",
    lessonCmd: `ros2 topic echo ${TOPIC_TRIAL}`,
    get ros2() {
      return {
        title: tx("世界モデルミニラボ", "World Model Mini Lab"),
        summary: tx(
          "世界モデルが箱の位置と初速から3通りの動きを予測します。計画器は予測と目標位置を比べ、押し方を選びます。選んだ操作だけを試し、評価用ノードが2秒後の位置と予測のずれを調べます。",
          "The world model predicts three outcomes from the starting position and velocity. The planner compares them with the target to choose a push. Only the selected action runs. The evaluator checks the position against its forecast after two seconds.",
        ),
        msgTypes: ["std_msgs/msg/String", "std_msgs/msg/Float32"],
        cli: [
          `ros2 topic echo ${TOPIC_TRIAL}`,
          `ros2 topic echo ${TOPIC_RESULT}`,
          `ros2 topic echo ${TOPIC_OBSERVATION}`,
          `ros2 topic echo ${TOPIC_GOAL}`,
          `ros2 topic echo ${TOPIC_FORECASTS}`,
          `ros2 topic echo ${TOPIC_MEASUREMENT}`,
          "ros2 topic list -t",
          `ros2 topic info ${TOPIC_TRIAL}`,
          `ros2 topic info ${TOPIC_RESULT}`,
          `ros2 topic type ${TOPIC_TRIAL}`,
          `ros2 topic type ${TOPIC_RESULT}`,
          "ros2 node list",
          "ros2 node info /world_model_planner",
          "ros2 interface show std_msgs/msg/String",
          "ros2 interface show std_msgs/msg/Float32",
        ],
        realWorld: tx(
          "ブラウザ内の模擬通信です。目標位置が届くのは計画器なので、目標だけを変えても予測は同じです。手動で選ぶとその操作を試します。位置と誤差はm、初速はm/sです。途中で中止した試行に実測や結果の記録は残りません。",
          "This browser simulation sends the target to the planner, so changing only the target leaves the forecasts unchanged. A manual choice overrides the suggestion. Positions and errors are in m and velocity in m/s. Interrupted trials publish no measurement or result.",
        ),
        state: {
          nodes: [
            "/experiment_panel",
            "/world_simulator",
            "/world_model",
            "/world_model_planner",
            "/world_evaluator",
          ],
          topics: [
            {
              name: TOPIC_OBSERVATION,
              type: "std_msgs/msg/String",
              pub: ["/world_simulator"],
              sub: ["/world_model"],
            },
            {
              name: TOPIC_FORECASTS,
              type: "std_msgs/msg/String",
              pub: ["/world_model"],
              sub: ["/world_model_planner"],
            },
            {
              name: TOPIC_GOAL,
              type: "std_msgs/msg/Float32",
              pub: ["/experiment_panel"],
              sub: ["/world_model_planner"],
            },
            {
              name: TOPIC_TRIAL,
              type: "std_msgs/msg/String",
              pub: ["/world_model_planner"],
              sub: ["/world_simulator", "/world_evaluator"],
            },
            {
              name: TOPIC_MEASUREMENT,
              type: "std_msgs/msg/Float32",
              pub: ["/world_simulator"],
              sub: ["/world_evaluator"],
            },
            {
              name: TOPIC_RESULT,
              type: "std_msgs/msg/String",
              pub: ["/world_evaluator"],
              sub: ["/experiment_panel"],
            },
          ],
          services: [],
        },
      };
    },
    init(ctx) {
      g = ctx;
      originalCanvasHeight = g.canvas.height;
      g.canvas.height = 300;
      mountLayout();
      reset();
      offLang = onLangChange(build);
      window.addEventListener("blur", pauseOnBlur);
      document.addEventListener("visibilitychange", onVisibility);
    },
    update,
    draw,
    reset,
    dispose() {
      setLessonProgress([], "");
      offLang();
      g.canvas.height = originalCanvasHeight;
      window.removeEventListener("blur", pauseOnBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      if (root) {
        unregisterOverlayPad(root);
        root.remove();
        root = undefined;
      }
      if (dock) dock.hidden = true;
      restoreLayout();
    },
  };
}
export default defineStage({
  mode: "lesson",
  order: 24,
  build: makeWorldModel,
  lessonModal: {
    title: {
      ja: "世界モデル：予想してから動かす",
      en: "World models: predict before acting",
    },
    learn: {
      ja: "世界モデルは、今の状態で箱を押したらどう動くかを予測します。その予測から選んだ押し方を試し、予想と実際のずれを確かめましょう。",
      en: "A world model predicts how the box will move from its current state when pushed. Try an action chosen using those predictions and compare prediction with reality.",
    },
    goal: {
      ja: "基本・遠い目標・最初から動く箱の3条件で、予想と2秒後の結果を比較します。3条件を試し、「Lessonを完了」を押すと完了です。",
      en: "Compare predictions with results after 2 seconds in all 3 setups: baseline, farther target, and moving box. Then select Complete lesson.",
    },
    first: {
      ja: "「予想を見る」を押します。続いて同じ場所のボタンで2秒間試し、予想と結果が並ぶ表を見ましょう。",
      en: "Select See predictions. Use the same button to run a 2-second check, then compare the prediction and result in the table.",
    },
    details: {
      ja: "世界モデルは各候補の動きを予測し、計画器はその予測を使って目標に近づく押し方を選びます。予測する役割と、選ぶ役割は別です。この教材は事前学習した小さなモデルを固定して使い、実行中は学習し直しません。比較するのは2秒後の位置で、箱が完全に止まった位置ではありません。",
      en: "The world model predicts the motion of candidate actions; a planner uses those predictions to select a push toward the goal. Prediction and selection have different roles. This lesson uses a small pretrained model with fixed weights and does not retrain it during use. Positions are compared after two seconds, not after the box has fully stopped.",
    },
  },
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "予測を使って押し方を選び、2秒後の結果で確かめます。",
        en: "Use predictions to choose an action, then check the result after 2 seconds.",
      },
      steps: [
        {
          icon: "learn",
          title: {
            ja: "押し方ごとに予測",
            en: "Predict each action",
          },
          text: {
            ja: "モデルが予測し、計画器が押し方を選びます。",
            en: "The model predicts outcomes; the planner selects an action.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "2秒間試す",
            en: "Run for 2 seconds",
          },
          text: {
            ja: "選ばれた操作で、箱がどう動くかを見ます。",
            en: "Watch how the box moves under the chosen action.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "予想と結果を比べる",
            en: "Compare prediction and result",
          },
          text: {
            ja: "同じ表で位置のずれを確かめます。",
            en: "Check the difference in position in the same table.",
          },
        },
      ],
    }),
});
