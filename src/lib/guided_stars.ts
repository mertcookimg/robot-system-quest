// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onLangChange, tx } from "../i18n";

type Copy = readonly [ja: string, en: string];
interface Question {
  prompt: Copy;
  options: readonly [Copy, Copy, Copy];
  correct: 0 | 1 | 2;
  explanation: Copy;
}
interface Challenge {
  goal: Copy;
  questions: readonly [Question, Question];
}

const challenges = {
  pubsub_builder: {
    goal: ["速度のTopicをつないでゴール", "Connect the velocity topic and reach the goal"],
    questions: [
      {
        prompt: [
          "2台のロボットに同じ速度を知らせるNodeの役割は？",
          "A node sends the same speed to two robots. What is its role on that topic?",
        ],
        options: [
          ["配信側", "Publisher"],
          ["購読側", "Subscriber"],
          ["配信と購読を交互に行う", "Alternate the two roles"],
        ],
        correct: 0,
        explanation: [
          "1つの配信側から、同じTopicを購読する複数のロボットに指令を送れます。",
          "A publisher can send a command to multiple robots subscribed to the same topic.",
        ],
      },
      {
        prompt: [
          "この教材で0.8 m/sの指令を受けてから次の指令まで0.5秒。何m進む？",
          "In this lesson the robot obeys a 0.8 m/s command for 0.5 s. How far does it travel?",
        ],
        options: [
          ["0.8 m", "0.8 m"],
          ["1.6 m", "1.6 m"],
          ["0.4 m", "0.4 m"],
        ],
        correct: 2,
        explanation: [
          "速度の指令が続いた時間を掛けると、0.8×0.5＝0.4 mです。",
          "Multiply the commanded speed by the time it applied. 0.8 × 0.5 = 0.4 m.",
        ],
      },
    ],
  },
  service_builder: {
    goal: [
      "移動前後の距離を比べ、通信方法を選ぶ",
      "Compare readings before and after moving, then choose how to communicate",
    ],
    questions: [
      {
        prompt: [
          "速度を購読するNodeが、Serviceで温度の問い合わせにも答えます。このServiceでの役割は？",
          "A node subscribes to speed commands and answers temperature requests. What is its role on the temperature service?",
        ],
        options: [
          ["Client", "Client"],
          ["Server", "Server"],
          ["Subscriber", "Subscriber"],
        ],
        correct: 1,
        explanation: [
          "温度の要求に応答する役はServerです。同じNodeで速度Topicの購読もできます。",
          "The server replies to temperature requests. The same node can also subscribe to a velocity topic.",
        ],
      },
      {
        prompt: [
          "距離の応答は6 m。ゴールへ2 m進み、再測定せず前の応答を開くと？",
          "The service replied 6 m. You move 2 m toward the goal and reopen that reply without asking again. What does it show?",
        ],
        options: [
          ["6 m", "6 m"],
          ["4 m", "4 m"],
          ["2 m", "2 m"],
        ],
        correct: 0,
        explanation: [
          "保存した応答は測定時の6 mのままです。今の距離4 mを得るには改めて要求します。",
          "The saved reply still says 6 m. Request a new reading for the current distance of 4 m.",
        ],
      },
    ],
  },
  action_builder: {
    goal: ["移動を依頼し、成功結果を受け取る", "Send the goal and receive a successful result"],
    questions: [
      {
        prompt: [
          "最後のFeedbackは「残り0.1 m」。まだResultが届きません。何がわかる？",
          "The last feedback says 0.1 m left. No result has arrived yet. What can you conclude?",
        ],
        options: [
          ["成功した", "It succeeded"],
          ["失敗した", "It failed"],
          ["まだ成否を確認できない", "The outcome is unconfirmed"],
        ],
        correct: 2,
        explanation: [
          "残り距離は経過の報告です。成功や失敗の確認にはResultを待ちます。",
          "Distance reports describe progress. Wait for the result to confirm success or failure.",
        ],
      },
      {
        prompt: [
          "別のActionで荷物を10個運びます。Feedbackに適した内容は？",
          "An action delivers ten packages. Which message would be useful as feedback?",
        ],
        options: [
          ["10個の配達を依頼", "Please deliver ten packages"],
          ["今のところ4個を配達済み", "Four delivered so far"],
          ["配達を終え、全体の成否を通知", "Final success or failure"],
        ],
        correct: 1,
        explanation: [
          "Feedbackは進行中の報告に使います。依頼はGoal、最終報告はResultです。",
          "Feedback reports progress. The goal requests the job and the result reports its outcome.",
        ],
      },
    ],
  },
  behavior_tree: {
    goal: ["同じツリーで直進と迂回の両方に成功", "Complete both routes with the same tree"],
    questions: [
      {
        prompt: [
          "Fallbackの左に「鍵を確認→扉を開く」のSequence、右に「呼び鈴」。鍵の確認が失敗したら次は？",
          "A Fallback first tries a Sequence (check key, open door), then a doorbell. If the key check fails, what runs next?",
        ],
        options: [
          ["扉を開く", "Open the door"],
          ["鍵を再確認", "Check the key again"],
          ["呼び鈴を鳴らす", "Ring the bell"],
        ],
        correct: 2,
        explanation: [
          "Sequenceは扉を開かず失敗を返し、親のFallbackが右の呼び鈴を試します。",
          "The Sequence skips opening the door and fails. The parent Fallback then tries the bell.",
        ],
      },
      {
        prompt: [
          "Fallbackの左に迂回、右に直進を置きました。道は空いていて、迂回が成功したら？",
          "A Fallback tries a detour first and the direct route second. The path is clear and the detour succeeds. What happens?",
        ],
        options: [
          ["迂回だけで終了", "Ends after the detour"],
          ["直進も実行", "Also runs the direct route"],
          ["道が空いているので木は失敗", "The tree fails because the path is clear"],
        ],
        correct: 0,
        explanation: [
          "左の成功でFallbackは終了します。木の成功と「空いていれば直進」という課題の達成は別です。",
          "The Fallback stops at the first success. A successful tree can still miss the task of going straight when clear.",
        ],
      },
    ],
  },
  image_processing: {
    goal: [
      "4つの実験を開き、RGBを変えて平滑化の弱と強を比較",
      "Visit all four experiments, change RGB, and compare Gentle and Strong smoothing",
    ],
    questions: [
      {
        prompt: [
          "RGB (120, 120, 120) で青だけを200に増やすと？",
          "Starting from RGB (120, 120, 120), increase only blue to 200. What happens?",
        ],
        options: [
          ["青みがかる", "Turns bluish"],
          ["灰色のまま明るくなる", "Gets lighter but stays gray"],
          ["黄色みがかる", "Turns yellowish"],
        ],
        correct: 0,
        explanation: [
          "同じ値なら灰色です。青だけを増やすと青みがかります。",
          "Equal components make gray. Increasing only blue adds a blue tint.",
        ],
      },
      {
        prompt: [
          "強い平滑化で細い線と床の明るさの差が減りました。この差をより残すには？",
          "Strong smoothing reduces contrast between a thin line and the floor. What would preserve more contrast in the pixel values?",
        ],
        options: [
          ["さらに強く平滑化する", "Use stronger smoothing"],
          ["処理後の画素を拡大して表示する", "Magnify the filtered pixels"],
          ["元画像から弱く平滑化し直す", "Apply gentler smoothing to the original"],
        ],
        correct: 2,
        explanation: [
          "近くの画素を混ぜすぎると線が埋もれます。元画像から弱く処理し直して、線とノイズの両方を確かめます。",
          "Excess averaging can hide a thin line. Restart from the original with gentler smoothing and check both the line and the noise.",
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
      "応用クイズに1問以上正解してクリア（解き直し可）",
      "Complete the lesson with one or more quiz answers correct. Retries count.",
    ),
    tx(
      "応用クイズ2問とも最初の回答で正解してクリア",
      "Complete the lesson with both quiz answers correct on the first try",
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
      const title = tx("応用クイズ（任意）", "Optional quiz");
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
