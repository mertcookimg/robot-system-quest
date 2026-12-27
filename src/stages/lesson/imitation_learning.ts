// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { lessonFlow } from "../../learning/lesson_flow";
import type { Stage, GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { mountLabCompletion, mountLabWorkbench, revealLabScene } from "../../lib/lab_completion";
import { tx, onLangChange } from "../../i18n";
import { isStageInteractionBlocked } from "../../lib/input_guard";
import {
  registerOverlayPad,
  unregisterOverlayPad,
  deactivateOverlayPad,
  isOverlayPadActive,
} from "../../lib/overlaypad";

import {
  IMITATION_TESTS,
  LANE_FINISH,
  collectRecoveryDemos,
  type Observation,
} from "../../lib/imitation_model";
import { countManualActions, type ImitationSource as Source } from "../../lib/imitation_data";
import { createLabQuiz } from "../../lib/lab_quiz";
import { setLessonProgress } from "../../lib/lesson_progress";
import { ImitationLab, type Action } from "../../lib/imitation/lab";
import { Drive, successes } from "../../lib/imitation/drive";
import { createPanel } from "../../lib/imitation/panel";
import { renderFitting, renderResults } from "../../lib/imitation/reports";
import { comparisonHint, recordAgainHint, statusText } from "../../lib/imitation/prompts";
import { hud, refreshPanel } from "../../lib/imitation/display";
import { drawScene } from "../../lib/imitation/scene";
import "../../styles/27-imitation-learning.css";

export function makeImitationLearning(): Stage {
  let g!: GameContext;
  let dock: HTMLElement;
  let view: ReturnType<typeof createPanel> | undefined;
  let offLang = () => {};
  let restoreCompletion = () => {};
  let restoreWorkbench = () => {};
  let lab = new ImitationLab();
  let quiz: ReturnType<typeof createLabQuiz>;
  let lastStatus = "";
  let uiClock = 0;

  function releaseSteering() {
    view?.releaseSteering();
  }
  function releaseHiddenSteering() {
    if (document.hidden) releaseSteering();
  }
  function unmountPanel() {
    if (!view) return;
    releaseSteering();
    unregisterOverlayPad(view.root);
    view.root.remove();
    view = undefined;
  }
  function buildPanel() {
    unmountPanel();
    lastStatus = "";
    dock = document.getElementById("stage-controls-dock") ?? g.overlay;
    dock.hidden = false;
    view = createPanel(lab, act, refresh);
    dock.replaceChildren(view.root);
    refresh();
    updateFit();
    renderResults(view.root, lab);
    registerOverlayPad(view.root, false);
  }
  function reset() {
    lab = new ImitationLab();
    uiClock = 0;
    buildPanel();
  }
  function updateFit() {
    if (!view) return;
    // Snapshot once per UI update. Both views use the same weights and loss history.
    if (lab.training) lab.training.fit.policy = lab.training.trainer.snapshot();
    renderFitting(view.root, lab);
  }
  function refresh() {
    if (!view) return;
    const { data, milestones, result } = lab.experiment;
    const { up, down } = countManualActions(data.samples);
    if (lab.running && lab.drive.view === "manual") view.updateSteeringCounts(up, down);
    const hasBoth = up > 0 && down > 0;
    const compared = milestones.comparisonComplete;
    const recordAgain = recordAgainHint(lab, hasBoth);
    refreshPanel(view.root, lab, recordAgain);
    setLessonProgress(
      [
        compared && !hasBoth
          ? tx("✓ 上下の記録で比較済み", "✓ Compared with both inputs")
          : (hasBoth ? "✓ " : "") + tx(`上 ${up}件・下 ${down}件`, `Up ${up} · Down ${down}`),
        (compared ? "✓ " : "○ ") + tx("復帰あり・なしの比較", "Recovery comparison"),
      ],
      recordAgain || comparisonHint(lab),
    );
    quiz?.update(
      milestones,
      !!result && !lab.active,
      lab.cleared,
      view.root.querySelector<HTMLButtonElement>("[data-open-quiz]")!,
      lab.allowed("finish") && !lab.inspector,
    );
    const msg = statusText(lab);
    if (lastStatus !== msg) {
      lastStatus = msg;
      g.setStatus(msg);
    }
    g.setHud(hud(lab));
  }
  function focusPrimary() {
    view?.root.querySelector<HTMLButtonElement>(".il-next button")?.focus({ preventScroll: true });
  }
  function syncView(focus = false): void {
    if (!view) return;
    refresh();
    const { root } = view;
    const { running, mode, panel, inspector } = lab;
    if (running) return revealLabScene(g.canvas);
    const visualStep =
      (!inspector || inspector === "review") &&
      mode !== "prepare" &&
      (panel === "data" || panel === "learn");
    const anchor = visualStep ? g.canvas.parentElement! : root;
    const rect = anchor.getBoundingClientRect();
    const actionBottom = root
      .querySelector<HTMLElement>(".il-next")!
      .getBoundingClientRect().bottom;
    if (
      rect.top < 0 ||
      rect.bottom > window.innerHeight ||
      (visualStep && actionBottom > window.innerHeight)
    )
      anchor.scrollIntoView({
        block: visualStep ? "start" : "nearest",
        behavior: "instant",
      });
    if (focus)
      root.querySelector<HTMLElement>(`[data-pane=${panel}]`)!.focus({ preventScroll: true });
  }

  function recordSample(
    source: "manual" | "current",
    tick: number,
    observation: Observation,
    action: number,
  ): void {
    const manual = source === "manual";
    const { course, actions } = lab.drive;
    const lastRecordedAction = actions.at(-1) ?? 0;
    if (manual) {
      const { experiment } = lab;
      // Cancelling the countdown must not change which examples the model was trained on.
      experiment.data = experiment.data
        .select("manual", true)
        .append([{ observation, action }], "manual");
    }
    // Sample at 2 Hz of simulated time, plus changes to recorded manual input.
    if (tick % 15 !== 0 && !(manual && action !== lastRecordedAction)) return;
    const [offset, velocity] = observation.map((value) => value.toFixed(4));
    g.publish(
      "/imitation/observation",
      `data: ${JSON.stringify(`source=${source} course=${course} tick=${tick} offset=${offset} relative_velocity=${velocity}`)}`,
      {
        ja: `${manual ? "手動走行" : "今回のAI"}の観測。中心までのずれ ${offset}、コースに対する上下の速度 ${velocity}（正規化済み）`,
        en: `${manual ? "Manual" : "Current model"} observation. Normalized offset to lane center ${offset}, relative vertical velocity ${velocity}.`,
      },
    );
    const command = Number(action.toPrecision(6));
    g.publish(manual ? "/imitation/manual_cmd" : "/imitation/policy_cmd", `data: ${command}`, {
      ja: `${manual ? "手動操作" : "今回のAIの操作"} ${command}（負は上、正は下、0は入力なし）`,
      en: `${manual ? "Manual" : "Current model"} steering ${command} (negative up, positive down, zero for no input).`,
    });
  }
  function publishData(event: string, source: Source): void {
    const { counts, samples } = lab.experiment.data;
    g.publish(
      "/imitation/data",
      `data: ${JSON.stringify(`event=${event} source=${source} retained=${counts[source]} total=${samples.length}`)}`,
      {
        ja: `${source === "manual" ? "自分の操作" : "復帰のお手本"}を${counts[source]}件保存。全種類の合計は${samples.length}件です。`,
        en: `${counts[source]} ${source === "manual" ? "manual" : "recovery"} samples saved. Total across all sources is ${samples.length}.`,
      },
    );
  }

  function act(action: Action) {
    if (!view || !lab.allowed(action)) return;
    const { root } = view;
    const { experiment } = lab;
    switch (action) {
      case "restart":
        (g.resetStage ?? reset)();
        focusPrimary();
        return;
      case "edit-data":
        lab.inspector = "editor";
        return syncView();
      case "view-learning":
        lab.inspector = "review";
        return syncView();
      case "close-editor":
      case "view-results":
        lab.inspector = undefined;
        return syncView();
      case "toggle-help":
        lab.inspector = lab.inspector === "help" ? undefined : "help";
        return syncView();
      case "toggle-management":
        lab.inspector = lab.inspector === "management" ? undefined : "management";
        return syncView();
      case "toggle-details":
        lab.showDetails = !lab.showDetails;
        return refresh();
      case "toggle-test-options":
        lab.showTestOptions = !lab.showTestOptions;
        return refresh();
      case "toggle-results":
        lab.showResultDetails = !lab.showResultDetails;
        root.querySelector<HTMLElement>(".il-result-details")!.hidden = !lab.showResultDetails;
        root
          .querySelector<HTMLButtonElement>("[data-action=toggle-results]")!
          .setAttribute("aria-expanded", String(lab.showResultDetails));
        return;
      case "undo-reset":
      case "reset-data":
      case "reset-learning":
        releaseSteering();
        uiClock = 0;
        if (action === "undo-reset") lab.undoReset();
        else {
          deactivateOverlayPad();
          lab.reset(action === "reset-learning");
        }
        updateFit();
        renderResults(root, lab);
        syncView();
        if (action !== "undo-reset") registerOverlayPad(root, false);
        focusPrimary();
        return;
    }

    lab.discardUndo();
    switch (action) {
      case "toggle-manual":
      case "toggle-recovery": {
        const source = action === "toggle-manual" ? "manual" : "recovery";
        experiment.data = experiment.data.select(source, !experiment.data.useSources[source]);
        return refresh();
      }
      case "manual":
        lab.inspector = undefined;
        lab.mode = "prepare";
        lab.drive = new Drive();
        break;
      case "start":
        lab.mode = "countdown";
        lab.countdown = 3;
        deactivateOverlayPad();
        registerOverlayPad(root, false);
        (document.activeElement as HTMLElement | null)?.blur();
        break;
      case "cancel":
        lab.mode = "idle";
        break;
      case "recovery":
      case "add-recovery":
        if (action === "recovery" || !experiment.data.counts.recovery) {
          experiment.data = experiment.data.append(collectRecoveryDemos(), "recovery");
          publishData("examples_added", "recovery");
        }
        if (action === "add-recovery") experiment.data = experiment.data.select("recovery", true);
        lab.note = "added";
        return refresh();
      case "train": {
        const { dataKey, counts: selected, samples } = lab.startTraining();
        g.publish(
          "/imitation/dataset",
          `data: ${JSON.stringify(`key=${dataKey} manual=${selected.manual} recovery=${selected.recovery} samples=${samples}`)}`,
          {
            ja: `学習に使う${samples}件の内訳は、自分の操作${selected.manual}件と復帰のお手本${selected.recovery}件です。`,
            en: `Training on ${samples} selected pairs, with ${selected.manual} manual and ${selected.recovery} recovery examples.`,
          },
        );

        updateFit();
        break;
      }
      case "compare":
        lab.startComparison();
        deactivateOverlayPad();
        (document.activeElement as HTMLElement | null)?.blur();
        break;
      case "pause":
        releaseSteering();
        lab.mode = lab.mode === "paused" ? lab.drive.view : "paused";
        deactivateOverlayPad();
        return refresh();
      case "stop":
        releaseSteering();
        if (lab.drive.view === "manual" && lab.running && lab.drive.actions.length)
          publishData("recording_stopped", "manual");
        lab.stop();
        updateFit();
        break;
      case "finish":
        lab.cleared = true;
        lab.completionActive = true;
        g.awardStars(
          experiment.milestones.stars,
          tx(
            "同じ条件でモデルを比べ、実演と行動の関係を確認しました。",
            "Compared models under identical conditions and explored how demonstrations affect actions.",
          ),
          0,
        );

        return refresh();
    }
    syncView();
    if (action === "manual" || action === "cancel") {
      registerOverlayPad(root, false);
      focusPrimary();
    }
  }

  function onCompletionClose(event: Event) {
    if (!lab.cleared) return;
    lab.completionActive = false;
    refresh();
    const reason = (event as CustomEvent<{ reason: string }>).detail.reason;
    if (reason === "dismiss" || reason === "next") focusPrimary();
  }

  function advanceDrive(dt: number) {
    if (!view || isOverlayPadActive()) return;
    const { drive } = lab;
    const steering = drive.view === "manual" ? view.readSteering(g.keys) : 0;
    const event = drive.advance(dt, lab.speed, steering, recordSample);
    if (!event) return;
    if (event === "next-course") return refresh();
    releaseSteering();
    if (event === "recording-complete") {
      lab.experiment.recorded = drive.actions;
      publishData("recording_complete", "manual");
      lab.mode = "idle";
      lab.note = "collected";
    } else {
      const { robots, course, runs } = drive;
      const entrants = drive.entrants!;
      const current = entrants[1].model;
      const base = entrants[0].role;
      const [baseTime, currentTime] = robots.map((robot) => robot.outsideSeconds.toFixed(3));
      g.publish(
        "/imitation/run",
        `data: ${JSON.stringify(`course=${course} revision=${current.revision} baseline=${base} baseline_finished=${robots[0].x >= LANE_FINISH} baseline_outside_s=${baseTime} current_finished=${robots[1].x >= LANE_FINISH} current_outside_s=${currentTime}`)}`,
        {
          ja: `コース${course}で帯の外を走った合計時間は比較対象が${baseTime}秒、今回のAIが${currentTime}秒。完走して0.8秒未満なら成功です。`,
          en: `Course ${course} time outside the lane band was ${baseTime} s for the baseline and ${currentTime} s for the current model. Passing requires finishing with less than 0.8 s outside.`,
        },
      );

      if (event === "course-complete") return;
      lab.completeComparison();
      const before = `${successes(runs[0])}/${IMITATION_TESTS.length}`;
      const after = `${successes(runs[1])}/${IMITATION_TESTS.length}`;
      g.publish(
        "/imitation/evaluation",
        `data: ${JSON.stringify(`event=evaluation_complete baseline=${base} baseline_success=${before} current_success=${after} revision=${current.revision}`)}`,
        {
          ja: `走行成功　${base === "initial" ? "学習前" : base === "previous" ? "前回のAI" : "操作の再生"} ${before}　今回のAI ${after}`,
          en: `Successful runs · ${base === "initial" ? "Untrained" : base === "previous" ? "Previous model" : "Action replay"} ${before} · Current model ${after}`,
        },
      );

      renderResults(view.root, lab);
    }
    if (isStageInteractionBlocked()) refresh();
    else syncView(true);
  }

  function update(dt: number) {
    if (lab.cleared) return;
    const step = Math.min(dt, 0.1);
    if (lab.mode === "training") {
      const current = lab.stepTraining();
      if (current) {
        const { epochs, initialLoss, finalLoss } = current.policy.report;
        const change = `${initialLoss.toFixed(5)} → ${finalLoss.toFixed(5)}`;
        g.publish(
          "/imitation/training",
          `data: ${JSON.stringify(`event=training_complete revision=${current.revision} samples=${current.samples} epochs=${epochs} initial_mse=${initialLoss.toFixed(6)} final_mse=${finalLoss.toFixed(6)}`)}`,
          {
            ja: `選んだ${current.samples}件で学習。操作の平均二乗誤差（MSE）は ${change}`,
            en: `Trained on ${current.samples} selected samples. Action mean squared error (MSE) ${change}`,
          },
        );

        updateFit();
        refresh();
      }
    } else if (lab.mode === "countdown") {
      // Let the learner check the controls before the first sample is saved.
      view?.readSteering(g.keys);
      lab.countdown -= step;
      if (lab.countdown <= 0) {
        lab.mode = "manual";
        refresh();
      }
    } else if (lab.mode === "manual" || lab.mode === "compare") advanceDrive(step);

    uiClock += step;
    if (uiClock > 0.2) {
      uiClock = 0;
      if (lab.mode === "training") updateFit();
      if (lab.active) refresh();
    }
  }
  return {
    id: "imitation_learning",
    name: "Imitation Learning Mini Lab",
    lesson: "Behavior cloning: imitate demonstrated actions, then evaluate driving",
    lessonCmd: "ros2 topic echo /imitation/data",
    get ros2() {
      return {
        title: tx("模倣学習ミニラボ", "Imitation Learning Mini Lab"),
        summary: tx(
          "手動走行ではコースの観測と上下の操作を組にして記録します。選んだお手本で学習すると、今度はAIが観測から操作を決めます。比較走行では、同じ3条件でのコース外の時間と成功回数を確認できます。",
          "During manual driving, the recorder pairs lane observations with steering inputs. A policy trained on the selected examples then steers from observations. Compare time outside the lane and successful runs under the same three conditions.",
        ),
        msgTypes: ["std_msgs/msg/String", "std_msgs/msg/Float32"],
        cli: [
          "ros2 topic echo /imitation/observation",
          "ros2 topic echo /imitation/manual_cmd",
          "ros2 topic echo /imitation/data",
          "ros2 topic echo /imitation/dataset",
          "ros2 topic echo /imitation/training",
          "ros2 topic echo /imitation/policy_cmd",
          "ros2 topic echo /imitation/run",
          "ros2 topic echo /imitation/evaluation",
          "ros2 topic list -t",
          "ros2 topic info /imitation/observation",
          "ros2 node info /demo_recorder",
          "ros2 node info /driving_policy",
          "ros2 interface show std_msgs/msg/Float32",
          "ros2 interface show std_msgs/msg/String",
        ],
        realWorld: tx(
          "実機では観測と操作の時刻を合わせてお手本を作ります。このLessonではブラウザ内で通信を模擬し、手動走行と今回のAIの観測・操作を抜粋して表示します。お手本とモデルの重みはブラウザ内に保持し、学習データの識別子やモデルの版番号をトピックで知らせます。",
          "A robot can pair timestamped observations with commands for training. This browser simulation shows a sample of the observations and steering commands from manual driving and the current model. Examples and model weights stay in memory. The simulated topics identify the selected dataset and the trained model revision.",
        ),
        state: {
          nodes: [
            "/teleop",
            "/lane_sim",
            "/demo_recorder",
            "/bc_trainer",
            "/driving_policy",
            "/drive_evaluator",
          ],
          topics: [
            {
              name: "/imitation/manual_cmd",
              type: "std_msgs/msg/Float32",
              pub: ["/teleop"],
              sub: ["/lane_sim", "/demo_recorder"],
            },
            {
              name: "/imitation/data",
              type: "std_msgs/msg/String",
              pub: ["/demo_recorder"],
            },
            {
              name: "/imitation/dataset",
              type: "std_msgs/msg/String",
              pub: ["/demo_recorder"],
              sub: ["/bc_trainer"],
            },
            {
              name: "/imitation/observation",
              type: "std_msgs/msg/String",
              pub: ["/lane_sim"],
              sub: ["/demo_recorder", "/driving_policy"],
            },
            {
              name: "/imitation/training",
              type: "std_msgs/msg/String",
              pub: ["/bc_trainer"],
              sub: ["/driving_policy"],
            },
            {
              name: "/imitation/policy_cmd",
              type: "std_msgs/msg/Float32",
              pub: ["/driving_policy"],
              sub: ["/lane_sim"],
            },
            {
              name: "/imitation/run",
              type: "std_msgs/msg/String",
              pub: ["/lane_sim"],
              sub: ["/drive_evaluator"],
            },
            {
              name: "/imitation/evaluation",
              type: "std_msgs/msg/String",
              pub: ["/drive_evaluator"],
            },
          ],
          services: [],
        },
      };
    },
    init(ctx) {
      g = ctx;
      window.addEventListener("blur", releaseSteering);
      document.addEventListener("visibilitychange", releaseHiddenSteering);
      restoreWorkbench = mountLabWorkbench(g.canvas);
      quiz = createLabQuiz("imitation_learning", refresh);
      reset();
      restoreCompletion = mountLabCompletion(onCompletionClose);
      offLang = onLangChange(buildPanel);
    },
    update,

    draw() {
      drawScene(g.ctx, lab);
    },
    reset,
    dispose() {
      offLang();
      quiz?.dispose();
      quiz = undefined;
      setLessonProgress([], "");
      restoreCompletion();
      window.removeEventListener("blur", releaseSteering);
      document.removeEventListener("visibilitychange", releaseHiddenSteering);

      unmountPanel();
      restoreWorkbench();
      lab = new ImitationLab();
      if (dock) dock.hidden = true;
    },
  };
}

export default defineStage({
  mode: "lesson",
  order: 21,
  build: makeImitationLearning,
  lessonModal: {
    title: {
      ja: "模倣学習：お手本から操作を学ぶ",
      en: "Imitation learning: learn from your driving",
    },
    learn: {
      ja: "自分の操作を「状況と行動」の組として記録し、モデルにまねさせます。学習前後を走らせて、お手本に近づくことと、うまく走ることを比べましょう。",
      en: "Record your driving as situation–action pairs for a model to imitate. Compare driving before and after training: matching examples and driving well are separate outcomes.",
    },
    goal: {
      ja: "記録から学習し、同じ3条件で走り方を比べます。比較後に「ここでLessonを完了」で完了できます。復帰データの追加は任意です。",
      en: "Train on your recordings and compare driving in the same 3 conditions. Then select Finish this lesson. Adding recovery examples is optional.",
    },
    first: {
      ja: "「操作データを集める」を押し、上下の操作を確認します。「記録を始める」を押して、カウントダウン後にロボットを操作しましょう。",
      en: "Select Record your driving and review the up/down controls. Select Start recording, then drive after the countdown.",
    },
    details: {
      ja: "このLessonは模倣学習の一種、Behavioral Cloning（行動模倣）です。入力した状況から記録中の操作を予測するよう、ニューラルネットの係数（重み）を調整します。失敗した操作もお手本に含まれます。記録上の操作との差が小さくなっても、走行中に記録と違う状況へ入ると失敗する場合があります。",
      en: "This lesson uses Behavioral Cloning, a form of imitation learning. It adjusts a neural network’s weights so observed situations predict recorded actions. Recorded mistakes are examples too. Even a close match to the recorded actions can fail during driving when the robot enters situations absent from those records.",
    },
  },
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "状況と操作をお手本にし、走行で確かめます。",
        en: "Use situation–action examples to learn, then check the driving.",
      },
      steps: [
        {
          icon: "move",
          title: {
            ja: "操作を記録する",
            en: "Record your driving",
          },
          text: {
            ja: "上下に操作し、状況と選んだ行動を集めます。",
            en: "Drive up and down to record situations and chosen actions.",
          },
        },
        {
          icon: "learn",
          title: {
            ja: "お手本から学習",
            en: "Learn from examples",
          },
          text: {
            ja: "記録した操作に近づくよう、モデルを学習させます。",
            en: "Train the model to match your recorded actions.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "3条件で比べる",
            en: "Compare 3 conditions",
          },
          text: {
            ja: "同じ条件で学習前後の走り方を見比べます。",
            en: "Compare driving before and after training in the same conditions.",
          },
        },
      ],
    }),
});
