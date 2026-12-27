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

  compare(qualifiesForThreeStars: boolean) {
    this.comparedVariants = true;
    this.expertComparison ||= qualifiesForThreeStars;
  }

  answer(correct: boolean) {
    if (this.correct) return;
    this.missed ||= !correct;
    this.correct = correct;
  }

  // The question is shared by every comparison within an attempt.
  get reflection(): boolean | undefined {
    if (this.correct) return true;
    return this.missed ? false : undefined;
  }

  reflectionHint(): string {
    if (this.missed)
      return tx(
        "今回は★2まで。★3にはリセットして振り返りに初回で正解しましょう。",
        "This attempt can earn up to 2 stars. Reset and answer correctly on your first try for 3.",
      );
    if (this.correct) return "";
    return tx(
      "★3には振り返りの初回正解が必要です。",
      "For 3 stars, answer correctly on your first try.",
    );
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
          "上下両方を操作した同じ記録で復帰データの有無を比較し、振り返りに初回で正解",
          "Record both up and down. Keep that recording, compare with and without recovery data and answer correctly on the first try",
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
          "2種類の報酬を比較し、振り返りに初回で正解",
          "Compare both reward rules and answer the reflection correctly on the first try",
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
          "全3配置で赤・青を続けて比較。赤固定・青固定でも配置だけを変えて比較",
          "Compare red and blue in consecutive runs on all 3 layouts. Also change only the layout once per color.",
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
          "全3実験でそれぞれ押す場合と押さない場合を比較",
          "Compare a push with no push in each of the 3 trials",
        ),
      ];
  }
}
