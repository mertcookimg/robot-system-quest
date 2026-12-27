// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../../i18n";
import { BC_EPOCHS, IMITATION_TESTS } from "../imitation_model";
import {
  IMITATION_SOURCES,
  type ImitationCounts as Counts,
  type ImitationSource as Source,
} from "../imitation_data";
import { MIN_TRAINING_SAMPLES, type Entrant } from "./experiment";
import type { Action, ImitationLab } from "./lab";

function sourceName(source: Source): string {
  return source === "manual" ? tx("操作", "Your controls") : tx("復帰", "Recovery");
}
export function conditionDetails(counts: Counts): string {
  return IMITATION_SOURCES.filter((source) => counts[source] > 0)
    .map((source) => `${sourceName(source)} ${counts[source]}${tx("件", " samples")}`)
    .join(" + ");
}
export function entrantName(entrant: Entrant): string {
  if (entrant.role === "initial") return tx("学習前", "Before training");
  if (entrant.role === "replay") return tx("操作の再生", "Action replay");
  const sources = IMITATION_SOURCES.filter((source) => entrant.model.counts[source] > 0).map(
    (source) => (source === "manual" ? tx("自分の操作", "Your controls") : sourceName(source)),
  );
  if (sources.length === 1) return tx(`${sources[0]}のみ`, `${sources[0]} only`);
  return sources.join(tx("＋", " + ")) || tx("データなし", "No data");
}

export function caseName(index: number): string {
  return [
    tx("下から復帰", "Recover from below"),
    tx("上から復帰", "Recover from above"),
    tx("大きなずれ", "Large starting offset"),
  ][index];
}

export function recordAgainHint(lab: ImitationLab, hasBoth: boolean): string {
  const { data, milestones } = lab.experiment;
  if (
    hasBoth ||
    lab.active ||
    lab.cleared ||
    lab.inspector ||
    milestones.comparisonComplete ||
    milestones.missedFirstTry ||
    data.counts.manual < MIN_TRAINING_SAMPLES
  )
    return "";
  return tx(
    "★3を目指すなら「もう一度記録」を押し、上と下の両方を使ってから学習しましょう。",
    "For ★3, choose Record again. Steer both up and down, then train on that recording.",
  );
}

export function comparisonHint(lab: ImitationLab): string {
  const { data, milestones, current, dirty } = lab.experiment;
  if (lab.cleared || lab.active || lab.inspector) return "";
  if (data.counts.manual < MIN_TRAINING_SAMPLES)
    return tx(
      "まず、自分で運転して上と下の両方を記録しましょう。",
      "Drive manually and record both up and down.",
    );
  if (
    data.selected.length < MIN_TRAINING_SAMPLES ||
    (!milestones.comparisonComplete && !data.useSources.manual)
  )
    return tx(
      "「データ・記録」で自分の操作を学習に使いましょう。",
      "Enable your driving examples under Data.",
    );
  if (dirty)
    return tx(
      "データを変更しました。再学習して、もう一度走りを比べましょう。",
      "The data changed. Retrain and compare the runs again.",
    );
  if (!current)
    return tx(
      "選んだデータで学習したら、走りを比べましょう。",
      "Train on the selected examples, then compare the runs.",
    );
  if (!lab.currentResult)
    return tx("同じ3コースで走りを比べましょう。", "Compare the models on the same 3 courses.");
  if (milestones.missedFirstTry)
    return milestones.stars === 1
      ? tx(
          "クイズにもう一度答えて正解すると、★2になります。",
          "Try the quiz again. A correct answer earns ★2.",
        )
      : tx("今回は★2で完了できます。", "You can finish with ★2.");
  if (milestones.comparisonComplete) return "";
  return !current.counts.recovery
    ? tx(
        "「復帰データを追加する」→再学習→「前回と今回を比べる」の順に進みます。",
        "Add recovery data, retrain, then compare both models.",
      )
    : tx(
        "「データ・記録」で復帰データだけを外し、再学習して前回と比べましょう。",
        "In Data, turn off only recovery data. Retrain and compare with the previous model.",
      );
}

export function primary(lab: ImitationLab): { action: Action; label: string; hint: string } {
  const { active, mode, inspector, cleared } = lab;
  const { data, current, previous, selected, dirty, evaluated, milestones } = lab.experiment;
  const { counts, useSources, samples } = data;
  if (!active && inspector === "review")
    return {
      action: "view-results",
      label: tx("走行の結果に戻る", "Back to driving results"),
      hint: tx(
        "記録への当てはまりと、走行結果を見比べましょう。",
        "Compare the fit to examples with the driving results.",
      ),
    };
  if (!active && inspector === "help")
    return {
      action: "toggle-help",
      label: tx("実験に戻る", "Back to the experiment"),
      hint: tx(
        "記録の操作をまねることと、走行の成功は別に確認します。",
        "Check imitation and driving success separately.",
      ),
    };
  if (!active && inspector === "management")
    return {
      action: "toggle-management",
      label: tx("実験に戻る", "Back to the experiment"),
      hint: tx("消す範囲を確認してから選びましょう。", "Choose what to clear before resetting."),
    };
  if (cleared)
    return {
      action: "restart",
      label: tx("最初から", "Start over"),
      hint: tx(
        "Lesson完了。結果と学習の記録を見返せます。",
        "Lesson complete. Review the results and learning records.",
      ),
    };
  if (!active && inspector === "editor")
    return {
      action: "close-editor",
      label: tx("この選択で続ける", "Continue with this selection"),
      hint: tx(
        "「使う」にしたデータだけが学習の対象です。",
        "Only enabled examples are used for training.",
      ),
    };
  if (mode === "prepare")
    return {
      action: "start",
      label: tx("記録を始める", "Start recording"),
      hint: tx(
        "3秒後に走り出します。★3には直近100件の記録に上下両方の操作が必要です。",
        "Recording starts after three seconds. For ★3, include up and down in the last 100 samples.",
      ),
    };
  if (mode === "training")
    return {
      action: "stop",
      label: tx("学習を中止", "Stop training"),
      hint: tx("実演の操作に予測を近づけています。", "Fitting the demonstrated actions."),
    };
  if (mode === "countdown")
    return {
      action: "stop",
      label: tx("記録を中止", "Cancel recording"),
      hint: statusText(lab),
    };
  if (active)
    return {
      action: "pause",
      label: mode === "paused" ? tx("再開", "Resume") : tx("一時停止", "Pause"),
      hint: tx("ここで一時停止・再開できます。", "Pause or resume here."),
    };
  if (
    data.selected.length < MIN_TRAINING_SAMPLES &&
    counts.manual > 0 &&
    useSources.manual &&
    !useSources.recovery
  )
    return {
      action: "manual",
      label: tx("もう一度、自分で記録する", "Record another demonstration"),
      hint: tx(
        "学習には20場面以上が必要です。少し長めに運転してみましょう。",
        "Training needs at least 20 moments. Drive a little longer.",
      ),
    };
  if (samples.length === 0)
    return {
      action: "manual",
      label: tx("操作データを集める", "Record your driving"),
      hint: tx(
        "まずは自分で運転します。操作方法を確認してから記録を始めましょう。",
        "Drive the robot yourself. Review the controls before recording.",
      ),
    };
  if (data.selected.length < MIN_TRAINING_SAMPLES)
    return {
      action: "edit-data",
      label: tx("学習に使うデータを選ぶ", "Choose training data"),
      hint: tx(
        "カテゴリの「使う／使わない」で、合計20件以上を選びましょう。",
        "Use the category toggles to select at least 20 examples.",
      ),
    };
  if (!current || dirty)
    return {
      action: "train",
      label: current
        ? tx("選択したデータで再学習", "Retrain with selected data")
        : tx("学習する", "Train"),
      hint: current
        ? tx(
            "前のAIを残し、選んだ全データで新しいAIを初期状態から学び直します。",
            "Keep the previous AI and train a new one from the same initial state using all selected examples.",
          )
        : tx(
            "選んだデータに記録された操作を学習します。",
            "Learn which action was recorded for each situation.",
          ),
    };
  if (!evaluated)
    return {
      action: "compare",
      label:
        previous && selected === "previous"
          ? tx("前回と今回を比べる", "Compare both models")
          : selected === "replay"
            ? tx("操作の再生と学習モデルを走らせる", "Run replay and the trained model")
            : tx("学習前後を比べる", "Compare before and after"),
      hint:
        selected === "replay"
          ? tx(
              "状況を見ない操作の再生と、状況から操作を選ぶモデルを比べます。",
              "Compare timed action replay with a model that responds to the current situation.",
            )
          : previous && selected === "previous"
            ? tx(
                "同じ3コースを自動で走ります。テスト中は学習しません。",
                "Both drive the same three courses automatically. No learning happens during the tests.",
              )
            : tx(
                "同じ3コースで、走り方の違いを確かめます。",
                "Compare how both models drive the same 3 courses.",
              ),
    };
  if (current.counts.recovery === 0 && !milestones.comparisonComplete)
    return {
      action: "add-recovery",
      label: tx("復帰データを追加する", "Add recovery data"),
      hint: tx(
        "自分の記録に自動生成した復帰のお手本100件を足して再学習し、前回と比較できます。",
        "Add 100 generated recovery examples, retrain and compare with your previous model.",
      ),
    };
  return {
    action: "finish",
    label: tx("Lessonを完了", "Complete lesson"),
    hint:
      milestones.stars === 3
        ? tx(
            "★3の条件を達成しました。走行の成功回数は星の数に影響しません。",
            "All three-star goals met. The number of successful runs does not affect your stars.",
          )
        : comparisonHint(lab) ||
          tx(
            "完了する前に振り返りクイズに答えると、★3を目指せます。",
            "Try the reflection quiz before finishing to earn ★3.",
          ),
  };
}
export function statusText(lab: ImitationLab): string {
  const {
    mode,
    note,
    cleared,
    drive: { testIndex },
  } = lab;
  const { data, dirty } = lab.experiment;
  const { samples } = data;
  if (cleared)
    return tx(
      "Lesson完了。記録を見返すか、「最初から」で再開できます。",
      "Lesson complete. Review the records or choose Start over.",
    );
  if (lab.training) {
    const percent = Math.round((lab.training.trainer.epoch / BC_EPOCHS) * 100);
    return tx(
      `学習の進み具合 ${percent}% — 記録と近い操作になるよう調整しています。`,
      `Training progress: ${percent}% — adjusting predictions toward demonstrated actions.`,
    );
  }
  if (mode === "prepare")
    return tx(
      "まだ記録していません。操作を確認してから、記録を始めましょう。",
      "Recording has not started. Review the controls, then choose Start recording.",
    );
  if (mode === "countdown")
    return tx(
      "開始まであと少し。上下の操作キーに指を置きましょう。",
      "Get ready. Place your fingers on the up/down controls.",
    );
  if (mode === "manual")
    return tx(
      "記録中：右へ自動で進みます。上下に操舵して、中央の点線をたどりましょう。",
      "Recording: forward motion is automatic. Steer up/down along the dashed center line.",
    );
  if (mode === "paused")
    return tx(
      "一時停止中。左右の軌跡をゆっくり確認できます。",
      "Paused. Take your time to inspect the trajectories.",
    );
  if (mode === "compare")
    return `${tx("テスト", "Test")} ${testIndex + 1}/${IMITATION_TESTS.length} — ${caseName(testIndex)} · ${tx("同じコース・同じ開始位置・同じ速度", "Same course, start and speed")}`;
  if (dirty)
    return tx(
      "学習データの選択または内容が変わりました。再学習すると「前回」と「今回」を比較できます。",
      "The training selection or its data has changed. Retrain to compare the previous and current models.",
    );
  if (note === "data-reset")
    return tx(
      "データ・学習済みモデル・比較結果をリセットしました。新しい記録から始められます。",
      "Demonstrations, learned models and comparison results were reset. Start with new examples.",
    );
  if (note === "learning-reset")
    return tx(
      "学習をリセットしました。記録は残っています。このデータで再び学習できます。",
      "Learning was reset. Your demonstrations are retained and ready to train again.",
    );
  if (note === "restored")
    return tx(
      "リセット前のデータと完了済みの学習・比較を戻しました。途中の実行は再開しません。",
      "Restored the data, completed models and comparisons from before reset. Unfinished work is not resumed.",
    );
  if (note === "done")
    return tx(
      "比較完了。下の結果で「何が変わったか」を確認しましょう。",
      "Comparison complete. See what changed in the results below.",
    );
  if (note === "trained")
    return tx(
      "学習しました。比較をスタートして、記録を反映した動きを確認しましょう。",
      "Training complete. Start a comparison to see how the demonstrations affect behavior.",
    );
  if (note === "collected")
    return tx(
      "操作を保存しました。次は、このデータで学習します。",
      "Demonstration recorded. Next, learn from this data.",
    );
  if (note === "stopped")
    return tx(
      "中止しました。記録は保持し、途中の学習・テストは採用しません。",
      "Stopped. Demonstrations are retained; unfinished fitting and tests are discarded.",
    );
  if (!samples.length)
    return tx(
      "まずは自分の操作を記録し、そのデータでAIを学習させよう。",
      "First record your own driving, then train the AI on your actions.",
    );
  if (note === "added")
    return tx(
      `${data.selected.length}件の記録を用意しました。次は、このデータでAIを学習します。`,
      `${data.selected.length} examples are ready. Next, train an AI on this data.`,
    );
  return tx(
    "記録を変えると、ロボットの行動はどう変わる？",
    "How do different demonstrations change the robot’s behavior?",
  );
}
