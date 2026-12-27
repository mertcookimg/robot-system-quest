// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";

// A lab offers Finish only after the core experiment. Extra stars reward
// controlled comparisons and interpretation, even when a model performs poorly.
export class TrainingMilestones {
  private comparedVariants = false;
  private expertComparison = false;
  private missed = false;
  private correct = false;
  private choice?: number;

  compare(qualifiesForThreeStars: boolean) {
    this.comparedVariants = true;
    this.expertComparison ||= qualifiesForThreeStars;
  }

  answer(correct: boolean, choice?: number) {
    if (this.correct) return;
    this.choice = choice;
    this.missed ||= !correct;
    this.correct = correct;
  }

  // The question is shared by every comparison within an attempt.
  get reflection(): boolean | undefined {
    if (this.correct) return true;
    return this.missed ? false : undefined;
  }

  get selectedAnswer() {
    return this.choice;
  }

  get missedFirstTry() {
    return this.missed;
  }

  get comparisonComplete() {
    return this.expertComparison;
  }

  get stars(): number {
    if (this.expertComparison && this.correct && !this.missed) return 3;
    return this.comparedVariants || this.correct ? 2 : 1;
  }
}

export function vlaStars(pairedLayouts: number, fixedInstructions: number): number {
  if (pairedLayouts === 3 && fixedInstructions === 2) return 3;
  return Math.min(2, pairedLayouts);
}

export function worldStars(variedTrials: number, trialsWithBaseline: number): number {
  if (trialsWithBaseline === 3) return 3;
  return variedTrials > 0 ? 2 : 1;
}

export function labFinishLabel(
  stars: number,
  label = tx("Lessonを完了", "Complete lesson"),
): string {
  return `${label} ★${stars}`;
}

export function labStarGoals(id: string): readonly [string, string, string] | undefined {
  switch (id) {
    case "imitation_learning":
      return [
        tx("実演を学習し、3コースで比較", "Train on demonstrations and compare on 3 courses"),
        tx(
          "復帰データの有無を比較、または振り返りに正解",
          "Compare with and without recovery data or answer the reflection correctly",
        ),
        tx(
          "上と下の両方を記録し、同じ記録で復帰データのあり・なしを比較。振り返りクイズに最初の回答で正解",
          "Record both up and down. Train and compare. Keep the recording, add recovery data, retrain and compare with the previous model. Get the quiz right on your first try",
        ),
      ];
    case "reinforcement_learning":
      return [
        tx("学習後に3地点で比較", "Train and compare at 3 starts"),
        tx(
          "2種類の報酬を比較、または振り返りに正解",
          "Compare both reward rules or answer the reflection correctly",
        ),
        tx(
          "「ゴール重視」と「ボーナス追加」でそれぞれ学習し、動きを比較。振り返りクイズに最初の回答で正解",
          "Train with Goal reward and Bonus reward, compare the runs and get the quiz right on your first try",
        ),
      ];
    case "vla_lab":
      return [
        tx(
          "指示だけ、配置だけを変えてそれぞれ比較",
          "Compare instruction-only and layout-only changes",
        ),
        tx(
          "2つの配置で、それぞれ赤と青の指示を続けて比較",
          "Compare red and blue in consecutive runs on 2 layouts",
        ),
        tx(
          "3つの配置それぞれで赤と青を続けて実行。赤と青の両方で、指示を変えずに配置だけを変えて実行",
          "Run red and blue back to back on each of the 3 layouts. For each color, also run twice in a row changing only the layout",
        ),
      ];
    case "world_model":
      return [
        tx("3つの実験で予測と実際を比較", "Compare predictions and results in all 3 trials"),
        tx(
          "1つの実験で押す・押さないなど2通りを実行",
          "Test two actions in one trial. No push counts too.",
        ),
        tx(
          "3つの実験それぞれで、箱を押した結果と「押さない」結果を比べる",
          "Compare pushing the box with “Do not push” in each of the 3 trials",
        ),
      ];
  }
}
