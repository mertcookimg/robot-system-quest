// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";
import { updateText } from "./update_text";

type Copy = readonly [ja: string, en: string];
export interface Question {
  prompt: Copy;
  options: readonly [Copy, Copy, Copy];
  correct: 0 | 1 | 2;
  explanation: Copy;
  retryHint?: Copy;
}

export function createQuizPanel() {
  const panel = document.createElement("details");
  panel.className = "learning-details";
  panel.id = "guided-quiz";
  const summary = document.createElement("summary");
  const title = document.createElement("span");
  const progress = document.createElement("span");
  const rating = document.createElement("strong");
  const hint = document.createElement("span");
  hint.className = "quiz-hint";
  hint.setAttribute("role", "status");
  summary.append(title, progress, rating, hint);
  const body = document.createElement("div");
  body.className = "lesson-brief-steps";
  const actions = document.createElement("div");
  actions.className = "lesson-support-actions quiz-actions";
  const retry = document.createElement("button");
  retry.type = "button";
  retry.id = "quiz-retry";
  const back = document.createElement("button");
  back.type = "button";
  back.id = "quiz-return";
  actions.append(retry, back);
  panel.append(summary, body, actions);
  function renderActions(canRetry: boolean) {
    retry.hidden = !canRetry;
    updateText(retry, tx("実習をリセットして再挑戦", "Reset lesson and retry"));
    updateText(back, tx("実習に戻る", "Back to lesson"));
  }
  return { panel, title, progress, rating, hint, body, renderActions };
}

export function addQuizQuestion(
  body: HTMLElement,
  q: Question,
  number: number,
  onAnswer: (choice: number) => void,
) {
  const group = document.createElement("div");
  group.setAttribute("role", "group");
  const prompt = document.createElement("p");
  prompt.className = "lesson-observe";
  prompt.id = `guided-prediction-${number}`;
  group.setAttribute("aria-labelledby", prompt.id);
  const choices = document.createElement("div");
  choices.className = "lesson-support-actions";
  const feedback = document.createElement("p");
  feedback.className = "lesson-observe";
  feedback.setAttribute("role", "status");
  const buttons = q.options.map((_, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.id = `guided-quiz-${number}-${"abc"[index]}`;
    button.onclick = () => {
      if (button.isConnected && button.getAttribute("aria-disabled") !== "true") onAnswer(index);
    };
    choices.append(button);
    return button;
  });
  group.append(prompt, choices, feedback);
  body.append(group);
  return (answer: number | undefined, locked: boolean) => {
    const correct = answer === q.correct;
    updateText(prompt, `Q${number}　${tx(...q.prompt)}`);
    group.dataset.result = answer === undefined ? "" : correct ? "correct" : "incorrect";
    buttons.forEach((button, index) => {
      const selected = answer === index;
      const mark = selected ? (correct ? "✓ " : "× ") : "";
      updateText(button, mark + tx(...q.options[index]));
      button.setAttribute("aria-pressed", String(selected));
      button.setAttribute("aria-disabled", String(locked || correct));
    });
    updateText(
      feedback,
      answer === undefined
        ? ""
        : (correct ? tx("正解！ ", "Correct! ") : tx("もう一度。 ", "Try again. ")) +
            tx(...(!correct && q.retryHint ? q.retryHint : q.explanation)),
    );
  };
}

export function focusGuidedQuiz(): void {
  const quiz = document.querySelector<HTMLDetailsElement>("#lesson-brief #guided-quiz");
  if (!quiz || quiz.closest("[hidden]")) return;
  quiz.open = true;
  quiz.querySelector("summary")!.focus({ preventScroll: true });
  quiz.closest("#lesson-star-target")?.scrollIntoView({ block: "start", behavior: "instant" });
}
