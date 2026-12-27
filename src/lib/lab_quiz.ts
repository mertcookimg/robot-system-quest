// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";
import type { TrainingMilestones } from "./lab_stars";
import { addQuizQuestion, createQuizPanel, focusGuidedQuiz, type Question } from "./lesson_quiz";
import { updateText } from "./update_text";

const questions = {
  imitation_learning: {
    prompt: [
      "水平な帯の上側に外れ、上下の速度は0です。ここから帯へ戻る操作を直接教える実演は？",
      "The robot is above a level stretch of lane with zero vertical speed. Which example directly teaches it to return?",
    ],
    options: [
      ["帯の中央で下へ", "In the center, steer down"],
      ["帯の上側で下へ", "Above the lane, steer down"],
      ["帯の上側で上へ", "Above the lane, steer up"],
    ],
    correct: 1,
    explanation: [
      "上に外れた位置と、そこから中央へ戻る下向きの操作を対にします。",
      "Pair the observation above the lane with downward steering to return to the center.",
    ],
    retryHint: [
      "帯から外れた位置と、中央へ戻るための操作を組み合わせましょう。",
      "Match the observed position outside the lane with the action that moves toward the center.",
    ],
  },
  reinforcement_learning: {
    prompt: [
      "★のボーナスは残しつつ、往復で繰り返し稼げなくするには？",
      "How could you keep a star bonus but prevent repeated rewards for going back and forth?",
    ],
    options: [
      ["★を毎回＋1に減額", "Reduce the star to +1 per visit"],
      ["ゴールを＋20に増額", "Increase the goal to +20"],
      ["1走行で最初の★だけ＋2", "Award +2 only on the first visit per run"],
    ],
    correct: 2,
    explanation: [
      "点数だけ変えても往復で★を何度でも取れます。1走行ごとに取得済みか記録すれば、最初の1回だけにできます。",
      "Changing point values still allows repeated bonuses. Track whether the robot has already collected the star on this run.",
    ],
  },
} as const satisfies Record<string, Question>;

/** A single question follows the experiment across retraining, reset and undo. */
export function createLabQuiz(id: keyof typeof questions, refresh: () => void) {
  const target = document.getElementById("lesson-star-target");
  if (!target) return;
  const quiz = createQuizPanel();
  const { panel, body, title, progress, rating, hint } = quiz;
  panel.classList.add("lab-quiz");
  target.append(panel);
  const question = questions[id];
  let attempt: TrainingMilestones | undefined;
  const render = addQuizQuestion(body, question, 1, (choice) => {
    attempt?.answer(choice === question.correct, choice);
    refresh();
  });

  function update(
    milestones: TrainingMilestones,
    ready: boolean,
    cleared: boolean,
    shortcut: HTMLButtonElement,
    canFinish = ready,
  ) {
    if (milestones !== attempt) panel.open = false;
    attempt = milestones;
    const { reflection, missedFirstTry, stars } = milestones;
    const locked = !ready || cleared;
    updateText(title, tx("振り返りクイズ", "Reflection quiz"));
    updateText(
      progress,
      reflection
        ? tx("✓ 正解", "✓ Correct")
        : cleared
          ? tx("回答終了", "Closed")
          : ready
            ? tx("回答できます", "Ready")
            : tx("比較後に回答", "After comparison"),
    );
    updateText(
      rating,
      cleared
        ? tx(`結果 ★${stars}`, `Result ★${stars}`)
        : canFinish
          ? tx(`クリアで★${stars}`, `★${stars} on completion`)
          : "",
    );
    updateText(
      hint,
      cleared
        ? tx("クリア済みです。回答は確定しました。", "Lesson complete. Answers are locked.")
        : missedFirstTry
          ? tx(
              "今回は★2まで。★3に挑戦するには実習をリセットしてください。",
              "Up to ★2 this time. Reset the lesson to try for ★3.",
            )
          : reflection
            ? stars === 3 && canFinish
              ? tx("条件達成！「Lessonを完了」で★3です。", "Ready for ★3! Choose Complete lesson.")
              : ""
            : ready
              ? tx(
                  "Lessonを完了する前に、最初の回答で正解しよう。",
                  "Get it right on your first try before completing the lesson.",
                )
              : tx(
                  "実習で比較すると、選択肢を押せます。",
                  "Compare the runs to unlock the choices.",
                ),
    );
    render(milestones.selectedAnswer, locked);
    quiz.renderActions(cleared || missedFirstTry);
    shortcut.hidden = locked;
    shortcut.onclick = focusGuidedQuiz;
    updateText(
      shortcut,
      reflection
        ? tx("✓ 振り返りクイズ 正解", "✓ Quiz correct")
        : tx("振り返りクイズへ", "Open reflection quiz"),
    );
  }

  return { update, dispose: () => panel.remove() };
}
