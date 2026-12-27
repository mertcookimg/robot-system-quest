// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onLangChange, tx } from "../i18n";

type Copy = readonly [ja: string, en: string];
interface Prediction {
  prompt: Copy;
  options: readonly [Copy, Copy, Copy];
  correct: 0 | 1 | 2;
  explanation: Copy;
}
interface Challenge {
  goal: Copy;
  questions: readonly [Prediction, Prediction];
}

const challenges = {
  pubsub_builder: {
    goal: ["速度のTopicをつないでゴール", "Connect the velocity topic and reach the goal"],
    questions: [
      {
        prompt: [
          "速度のTopicで指令をくり返し送るのは？",
          "Who repeatedly sends commands on the velocity topic?",
        ],
        options: [
          ["配信側", "Publisher"],
          ["購読側", "Subscriber"],
          ["両方が交互に", "Both in turn"],
        ],
        correct: 0,
        explanation: [
          "配信側が送信し、購読側が受信します。",
          "The publisher sends and the subscriber receives.",
        ],
      },
      {
        prompt: [
          "停止指令の代わりに前後の速度を−0.8 m/sにすると？",
          "What would a forward speed of −0.8 m/s command instead of a stop?",
        ],
        options: [
          ["前進", "Move forward"],
          ["停止", "Stop"],
          ["後退", "Reverse"],
        ],
        correct: 2,
        explanation: [
          "負の値は後退、0 m/sは停止の指令です。",
          "A negative speed commands reverse motion. Zero commands a stop.",
        ],
      },
    ],
  },
  service_builder: {
    goal: ["距離を2回聞き、通信方法を選ぶ", "Ask for distance twice and choose how to communicate"],
    questions: [
      {
        prompt: [
          "1回のService呼び出しで返る距離は？",
          "What does one distance service call return?",
        ],
        options: [
          ["変化し続ける距離", "A stream of distances"],
          ["測定時の距離1つ", "One reading"],
          ["移動前後の距離", "Two readings before and after moving"],
        ],
        correct: 1,
        explanation: ["1回の要求に対して1回応答します。", "Each request gets one response."],
      },
      {
        prompt: [
          "半分進んだ後の距離を同じServiceで知るには？",
          "How do you get a fresh reading after moving halfway?",
        ],
        options: [
          ["もう一度呼び出す", "Call it again"],
          ["最初の応答を読み直す", "Reread the old reply"],
          ["次の応答を待つ", "Wait for the next reply"],
        ],
        correct: 0,
        explanation: ["新しい値には新しい要求が必要です。", "A new reading needs a new request."],
      },
    ],
  },
  action_builder: {
    goal: ["移動を依頼し、成功結果を受け取る", "Send the goal and receive a successful result"],
    questions: [
      {
        prompt: [
          "残りの距離が0になった後、移動の成否を確認するのは？",
          "After the distance reaches zero, which message confirms the outcome?",
        ],
        options: [
          ["Goal", "Goal"],
          ["Feedback", "Feedback"],
          ["Result", "Result"],
        ],
        correct: 2,
        explanation: [
          "Goalで目的地を指定し、Resultで成否を受け取ります。",
          "The goal sets the destination. The result reports the outcome.",
        ],
      },
      {
        prompt: [
          "走行中に残りの距離を知らせるのは？",
          "What reports the remaining distance during travel?",
        ],
        options: [
          ["Result", "Result"],
          ["Feedback", "Feedback"],
          ["Goal", "Goal"],
        ],
        correct: 1,
        explanation: [
          "Feedbackで完了前の進み具合がわかります。",
          "Feedback reports progress before completion.",
        ],
      },
    ],
  },
  behavior_tree: {
    goal: ["同じツリーで直進と迂回の両方に成功", "Complete both routes with the same tree"],
    questions: [
      {
        prompt: [
          "「通れるか調べる→直進」のSequenceで、道がふさがっていたら？",
          "A Sequence checks the path, then drives straight. What if the check fails?",
        ],
        options: [
          ["そのまま直進", "Drive straight"],
          ["開通を待つ", "Wait for the path to clear"],
          ["そこで失敗を返す", "Return failure"],
        ],
        correct: 2,
        explanation: [
          "Sequenceは成功したときだけ次の子へ進みます。",
          "A Sequence needs success to move to the next child.",
        ],
      },
      {
        prompt: [
          "直進の失敗時に迂回を試す親は？",
          "Which parent tries a detour if the direct route fails?",
        ],
        options: [
          ["Fallback", "Fallback"],
          ["Sequence", "Sequence"],
          ["Parallel", "Parallel"],
        ],
        correct: 0,
        explanation: [
          "Fallbackは失敗したら次の子を試します。",
          "A Fallback tries the next child after failure.",
        ],
      },
    ],
  },
  image_processing: {
    goal: [
      "4つの操作を試し、弱と強を比較",
      "Try all four operations and compare weak and strong smoothing",
    ],
    questions: [
      {
        prompt: [
          "赤と緑の光を最大にして、青を0にすると？",
          "What colour is full red plus full green with no blue?",
        ],
        options: [
          ["黄", "Yellow"],
          ["水色", "Cyan"],
          ["赤紫", "Magenta"],
        ],
        correct: 0,
        explanation: [
          "RGBの値が (255, 255, 0) だと黄色になります。",
          "RGB (255, 255, 0) makes yellow.",
        ],
      },
      {
        prompt: [
          "平滑化を強くすると細かい輪郭は？",
          "What does stronger smoothing do to fine edges?",
        ],
        options: [
          ["くっきりする", "Sharpen them"],
          ["変わらない", "Leave them unchanged"],
          ["ぼやける", "Blur them"],
        ],
        correct: 2,
        explanation: [
          "周囲の画素と混ぜると、ざらつきと細かい模様の両方が弱まります。",
          "Averaging nearby pixels reduces both noise and fine detail.",
        ],
      },
    ],
  },
} as const satisfies Record<string, Challenge>;

type GuidedLesson = keyof typeof challenges;

export function guidedStarGoals(id: string): readonly [string, string, string] | undefined {
  if (!Object.hasOwn(challenges, id)) return;
  const { goal }: Challenge = challenges[id as GuidedLesson];
  return [
    tx(...goal),
    tx(
      "予想クイズに1問以上正解してクリア（解き直し可）",
      "Complete the lesson with at least one correct prediction. Retries count.",
    ),
    tx(
      "予想クイズ2問とも最初の回答で正解してクリア",
      "Complete the lesson with both predictions correct on the first try",
    ),
  ];
}

/** Corrections earn a second star. A stage reset gives a fresh attempt at three. */
export function createGuidedQuiz(id: GuidedLesson) {
  const { questions }: Challenge = challenges[id];
  const answers: (number | undefined)[] = [];
  const correct = (i: number) => answers[i] === questions[i].correct;
  const count = () => questions.filter((_, i) => correct(i)).length;
  let missed = false;
  let finished = false;
  const stars = () => 1 + Math.min(count(), missed ? 1 : questions.length);
  let panel: HTMLDetailsElement | undefined;
  let offLanguage: (() => void) | undefined;
  let refresh: (() => void) | undefined;

  function mount() {
    const brief = document.getElementById("lesson-brief");
    if (!brief) return;
    panel = document.createElement("details");
    panel.className = "learning-details";
    panel.id = "guided-quiz";
    const summary = document.createElement("summary");
    const rule = document.createElement("p");
    rule.className = "lesson-observe";
    rule.setAttribute("role", "status");
    const body = document.createElement("div");
    body.className = "lesson-brief-steps";
    panel.append(summary, rule, body);
    const updateQuestions = questions.map((q, i) => {
      const group = document.createElement("div");
      group.setAttribute("role", "group");
      const prompt = document.createElement("p");
      prompt.className = "lesson-observe";
      prompt.id = `guided-prediction-${i + 1}`;
      group.setAttribute("aria-labelledby", prompt.id);
      const choices = document.createElement("div");
      choices.className = "lesson-support-actions";
      const feedback = document.createElement("p");
      feedback.className = "lesson-observe";
      feedback.setAttribute("role", "status");
      const buttons = q.options.map((_, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.id = `guided-quiz-${i + 1}-${"abc"[index]}`;
        button.onclick = () => {
          if (finished || correct(i) || !button.isConnected) return;
          answers[i] = index;
          if (!correct(i)) missed = true;
          refresh?.();
        };
        choices.append(button);
        return button;
      });
      group.append(prompt, choices, feedback);
      body.append(group);
      return () => {
        prompt.textContent = tx(...q.prompt);
        buttons.forEach((button, index) => {
          const selected = answers[i] === index;
          const mark = selected ? (correct(i) ? "✓ " : "× ") : "";
          button.textContent = mark + tx(...q.options[index]);
          button.setAttribute("aria-pressed", String(selected));
          button.setAttribute("aria-disabled", String(finished || correct(i)));
        });
        feedback.textContent =
          answers[i] === undefined
            ? ""
            : (correct(i) ? tx("正解！ ", "Correct! ") : tx("もう一度。 ", "Try again. ")) +
              tx(...q.explanation);
      };
    });
    refresh = () => {
      const title = tx("予想クイズ（任意）", "Optional predictions");
      const rating = tx(`クリアで★${stars()}`, `★${stars()} on completion`);
      summary.textContent = `${title} (${count()}/${questions.length}) · ${rating}`;
      rule.textContent = missed
        ? tx(
            "今回は★2まで。★3に再挑戦するにはステージをリセットしてください。",
            "You can earn up to ★2 this run. Reset the stage to try for ★3 again.",
          )
        : tx(
            "1問正解で★2、2問とも最初の回答で正解すると★3です。",
            "One correct answer earns ★2. Get both right on the first try for ★3.",
          );
      updateQuestions.forEach((update) => update());
    };
    offLanguage = onLangChange(refresh);
    const observe = brief.querySelector("#lesson-observe");
    if (observe) observe.after(panel);
    else brief.append(panel);
    refresh();
  }
  function reset() {
    answers.length = 0;
    missed = false;
    finished = false;
    if (panel) panel.open = false;
    refresh?.();
  }
  function dispose() {
    offLanguage?.();
    offLanguage = undefined;
    panel?.remove();
    panel = undefined;
    refresh = undefined;
    reset();
  }
  function finish() {
    finished = true;
    refresh?.();
    return stars();
  }
  // A cancelled completion resumes the same attempt, including prior mistakes.
  function resume() {
    finished = false;
    refresh?.();
  }
  return { mount, reset, dispose, finish, resume };
}
