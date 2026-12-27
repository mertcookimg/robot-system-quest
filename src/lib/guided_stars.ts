// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onLangChange, tx } from "../i18n";
import { addQuizQuestion, createQuizPanel, type Question } from "./lesson_quiz";

type Copy = readonly [ja: string, en: string];
interface Challenge {
  goal: Copy;
  deadline: Copy;
  tip: Copy;
  questions: readonly [Question, Question];
}

const challenges = {
  pubsub_builder: {
    goal: [
      "左右の丸をつないで速度のTopicでゴールする",
      "Connect the velocity topic using the two circles and reach the goal",
    ],
    deadline: ["ゴールでの自動クリア前に", "Before finishing the run"],
    tip: [
      "丸をつなぐと自動でゴールへ進みます。先にクイズを解くと安心です。",
      "The robot drives to the goal as soon as you connect the circles. Try the quiz first.",
    ],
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
      "移動前後の距離を比べ、通信方法を選んで「L2を完了」を押す",
      "Compare distances before and after moving, choose a communication method and press Finish L2",
    ],
    deadline: ["「L2を完了」を押す前に", "Before pressing Finish L2"],
    tip: [
      "実習中の通信方法は選び直せます。★3で初回正解が必要なのはこの2問です。",
      "You can retry the communication choice. Only these two quiz questions need first-try answers for ★3.",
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
    goal: [
      "左右の丸をつなぎ、「移動を頼む」を押して成功の結果を受け取る",
      "Connect the circles, press Send Goal and receive a successful result",
    ],
    deadline: ["移動の結果（Result）が届く前に", "Before the final Result arrives"],
    tip: [
      "移動中も時間が進みます。「移動を頼む」の前に解くと安心です。",
      "The robot keeps moving during the quiz. Try it before pressing Send Goal.",
    ],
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
    goal: [
      "同じ木で、通路が空いていれば直進し、障害物があれば直進を試さず迂回する",
      "Use the same tree to go straight when clear and detour without trying the blocked route",
    ],
    deadline: ["2つ目の場面をクリアする前に", "Before passing the second scenario"],
    tip: [
      "1つ目をクリアしたら、木を変えずに場面を切り替えましょう。",
      "After passing one scenario, switch to the other without editing the tree.",
    ],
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
      "4つの実験を開き、RGBを変更。「弱く」と「強く」を試して「比較を終える」を押す",
      "Visit all four experiments, change RGB, try Gentle and Strong, then press Finish comparing",
    ],
    deadline: ["「比較を終える」を押す前に", "Before pressing Finish comparing"],
    tip: [
      "答える前に、色や平滑化の実験を何度でも試せます。",
      "Try the colour and smoothing controls as often as you like before answering.",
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
  const { goal, deadline }: Challenge = challenges[id as GuidedLesson];
  return [
    tx(...goal),
    tx(
      `${deadline[0]}応用クイズで1問以上正解（解き直し可）`,
      `${deadline[1]}, get at least one quiz question right. Retries count.`,
    ),
    tx(
      `${deadline[0]}応用クイズの2問とも最初の回答で正解する`,
      `${deadline[1]}, get both quiz questions right on your first try.`,
    ),
  ];
}

/** Corrections earn a second star. A stage reset gives a fresh attempt at three. */
export function createGuidedQuiz(id: GuidedLesson) {
  const { goal, questions, tip }: Challenge = challenges[id];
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
    const quiz = createQuizPanel();
    const { title, progress, rating, hint, body } = quiz;
    panel = quiz.panel;
    const updateQuestions = questions.map((q, i) =>
      addQuizQuestion(body, q, i + 1, (choice) => {
        if (finished || correct(i)) return;
        answers[i] = choice;
        if (!correct(i)) missed = true;
        refresh?.();
      }),
    );
    refresh = () => {
      const solved = count();
      const score = `★${stars()}`;
      title.textContent = tx("応用クイズ (任意)", "Optional quiz");
      const countLabel = `${solved}/${questions.length}`;
      progress.textContent = tx(`${countLabel}問正解`, `${countLabel} correct`);
      rating.textContent = finished
        ? tx(`今回の結果 ${score}`, `Result ${score}`)
        : tx(`クリアで${score}`, `${score} on completion`);
      if (finished) {
        hint.textContent = tx(
          "クリア済みです。回答は確定しました。",
          "Lesson complete. Answers are now locked.",
        );
      } else if (missed) {
        hint.textContent = tx(
          "今回は★2まで。★3に再挑戦するには実習をリセットしてください。",
          "Up to ★2 this time. Reset the stage to try for ★3 again.",
        );
      } else if (solved === questions.length) {
        hint.textContent = tx(
          `全問正解！ ${goal[0]}と★3です。`,
          `Both correct! ${goal[1]} to finish the lesson.`,
        );
      } else {
        hint.textContent = solved
          ? tx("あと1問、最初の回答で正解しよう。", "Get the other one right on your first try.")
          : tx(...tip);
      }
      quiz.renderActions(missed || finished);
      updateQuestions.forEach((update, i) => update(answers[i], finished));
    };
    offLanguage = onLangChange(refresh);
    (brief.querySelector("#lesson-star-target") ?? brief).append(panel);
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
