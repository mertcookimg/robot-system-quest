// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Stage, GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { createGuidedQuiz } from "../../lib/guided_stars";
import { onLangChange, tx } from "../../i18n";
import { lessonFlow } from "../../learning/lesson_flow";
import {
  CommunicationBuilder,
  START_X,
  GOAL_X,
  TRACK_Y,
  PX_PER_M,
} from "../../lib/communication_builder";
import { Particles } from "../../lib/particles";
import { COLORS } from "../../lib/draw";

const GOAL_SECONDS = 0.85;
const SPEED = 0.7;
const TRAVEL_SECONDS = (GOAL_X - START_X) / (SPEED * PX_PER_M);
const FEEDBACK_SECONDS = 0.3;
const RESULT_SECONDS = 0.8;
const EPSILON = 1e-9;
type Phase = "idle" | "sending" | "executing" | "returning" | "done";

export function makeAction(): Stage {
  const quiz = createGuidedQuiz("action_builder");
  let g!: GameContext;
  const link = new CommunicationBuilder("Action", [
    { node: "nav_client", channel: "/navigate_to_pose", type: "nav2_msgs/action/NavigateToPose" },
    { node: "nav_server", channel: "/navigate_to_pose", type: "nav2_msgs/action/NavigateToPose" },
  ]);
  const particles = new Particles();
  let robotX = START_X;
  let elapsed = 0;
  let phase: Phase = "idle";
  let offLang: (() => void) | undefined;
  let sinceGoal = 0;
  let nextFeedback = FEEDBACK_SECONDS;
  let feedback: number | undefined;

  function publishActionEvent(event: string, detail: Record<string, string | number> = {}) {
    const data = JSON.stringify({ action: "/navigate_to_pose", event, ...detail });
    g.publish("/action_builder/events", `std_msgs/msg/String data: ${JSON.stringify(data)}`);
  }

  function learningHint() {
    switch (phase) {
      case "idle":
        if (link.connected)
          return {
            ja: "「移動を頼む」を押すと、目的地を1回送ります。",
            en: "Press “Send Goal” to send the destination once.",
          };
        return link.selecting
          ? { ja: "もう片方を押すと接続できます。", en: "Tap the other circle to connect." }
          : {
              ja: "今度はゴールまでの移動をまるごと頼んでみよう。",
              en: "This time, ask the robot to make the whole trip.",
            };
      case "sending":
        return {
          ja: "Clientが目的地を送信。Serverが受け付けるのを待っています。",
          en: "The client sent the goal and is waiting for the server to accept it.",
        };
      case "executing":
        return {
          ja: "移動の依頼を受け付けました。L2で聞いた距離が、今度は途中経過として届きます。",
          en: "Goal accepted. The distance you asked for in L2 now arrives as Feedback during the trip.",
        };
      case "returning":
        return {
          ja: "ロボットが到着しました。Serverが最後に移動の結果を返します。",
          en: "The robot has arrived. The server sends back the final Result.",
        };
      case "done":
        return {
          ja: "移動は成功。途中経過（Feedback）に続いて、結果（Result）を受け取りました。",
          en: "After the Feedback, the client received the final Result. The trip succeeded.",
        };
    }
  }

  function status() {
    const hint = learningHint();
    const prompt = tx(hint.ja, hint.en);
    switch (phase) {
      case "idle":
        if (!link.connected) return link.showPorts(prompt);
        return link.show(
          tx("ゴールまで移動して", "Go to the goal"),
          tx("Actionで移動を頼もう", "Request the trip with an action"),
          prompt,
          tx("移動を頼む", "Send Goal"),
        );
      case "sending":
        return link.show(
          tx("Goal → ゴールまで移動して", "Goal → Go to the goal"),
          tx("受付を待っています", "Waiting for acceptance"),
          prompt,
        );
      case "executing":
        if (feedback === undefined)
          return link.show(
            tx("移動を開始", "Starting the trip"),
            tx("Goalを受け付けました", "Goal accepted"),
            prompt,
          );
        return link.show(
          tx(
            `Feedback ← あと ${feedback.toFixed(1)} m`,
            `Feedback ← ${feedback.toFixed(1)} m to go`,
          ),
          tx("移動中の残りの距離", "Remaining distance during the trip"),
          prompt,
        );
      case "returning":
        return link.show(
          tx("Result ← ゴールに到着", "Result ← Goal reached"),
          tx("結果を返しています", "Returning the result"),
          prompt,
        );
      case "done":
        return link.show(tx("Result ← ゴールに到着", "Result ← Goal reached"), "SUCCEEDED", prompt);
    }
  }

  function sendGoal() {
    if (!link.connected || phase !== "idle") return;
    link.locked = true;
    phase = "sending";
    publishActionEvent("goal_sent");
    g.sfx.click();
    status();
  }

  function init(ctx: GameContext) {
    g = ctx;
    quiz.mount();
    link.init(g, status, sendGoal);
    offLang = onLangChange(status);
    reset();
  }

  function dispose() {
    quiz.dispose();
    link.dispose();
    offLang?.();
  }

  function reset() {
    quiz.reset();
    link.reset();
    particles.reset();
    robotX = START_X;
    elapsed = sinceGoal = 0;
    nextFeedback = FEEDBACK_SECONDS;
    feedback = undefined;
    phase = "idle";
    g.ghost.startRecording();
    status();
  }

  function update(dt: number) {
    particles.update(dt);
    if (phase === "done") return;
    elapsed += dt;
    link.poll();
    if (phase !== "idle") sinceGoal += dt;
    const travel = sinceGoal - GOAL_SECONDS;
    if (phase === "sending" && travel + EPSILON >= 0) {
      phase = "executing";
      publishActionEvent("goal_accepted");
      status();
    }
    if (phase === "executing") {
      robotX = START_X + Math.max(0, Math.min(travel, TRAVEL_SECONDS)) * SPEED * PX_PER_M;
      while (nextFeedback <= travel + EPSILON && nextFeedback < TRAVEL_SECONDS) {
        feedback = Number(((TRAVEL_SECONDS - nextFeedback) * SPEED).toFixed(2));
        publishActionEvent("feedback", { distance_remaining: feedback });
        nextFeedback += FEEDBACK_SECONDS;
        status();
      }
      if (travel + EPSILON >= TRAVEL_SECONDS) {
        robotX = GOAL_X;
        phase = "returning";
        particles.burst(GOAL_X, TRACK_Y, COLORS.OK, 30);
        status();
      }
    }
    if (phase === "returning" && travel + EPSILON >= TRAVEL_SECONDS + RESULT_SECONDS) {
      phase = "done";
      publishActionEvent("result", { error_code: 0, status: "SUCCEEDED" });
      status();
      const timeSeconds = elapsed;
      const stars = quiz.finish();
      g.setTimeout(() => {
        g.sfx.clear();
        g.showClear(
          stars,
          tx(
            "移動の依頼は1回。途中で残りの距離が届き、最後に成功がわかりました。",
            "One Goal requested the trip. Feedback tracked the distance and the Result confirmed success.",
          ),
          { timeSeconds },
        );
      }, 1400);
    }
    g.setHud([
      "action: /navigate_to_pose",
      `phase: ${phase}`,
      `progress: ${Math.floor(((robotX - START_X) / (GOAL_X - START_X)) * 100)}%`,
      `last feedback (m): ${feedback ?? "—"}`,
      `result: ${phase === "done" ? "SUCCEEDED" : "—"}`,
    ]);
  }

  function draw() {
    link.draw({
      roles: [
        tx("Client　移動を頼む", "Client   Request a trip"),
        tx("Server　移動を実行", "Server   Execute the trip"),
      ],
      flow:
        phase === "sending"
          ? { label: "Goal", progress: sinceGoal / GOAL_SECONDS }
          : phase === "executing" && feedback !== undefined
            ? {
                label: "Feedback",
                reverse: true,
                progress: 1 - (nextFeedback - (sinceGoal - GOAL_SECONDS)) / FEEDBACK_SECONDS,
              }
            : phase === "returning"
              ? {
                  label: "Result",
                  reverse: true,
                  progress: (sinceGoal - GOAL_SECONDS - TRAVEL_SECONDS) / RESULT_SECONDS,
                }
              : undefined,
      progress: phase !== "idle" ? (robotX - START_X) / (GOAL_X - START_X) : undefined,
      robotX,
      elapsed,
    });
    particles.draw(g.ctx);
  }

  return {
    id: "action_builder",
    name: "Action Builder",
    learningHint,
    lesson: "Action Goal",
    lessonCmd: "ros2 action list",
    ros2: {
      title: tx(
        "Action — 移動を頼んで進み具合と結果を受け取る",
        "Action — request a trip and track its progress",
      ),
      summary: tx(
        "L2で聞いた残りの距離が、今度は移動中のFeedbackとして繰り返し届きます。最後にResultで結果がわかります。/action_builder/events はこの教材の観察用ログです。",
        "The distance you asked for in L2 now arrives repeatedly as Feedback while the robot moves. A Result reports the outcome. This lesson uses /action_builder/events to log the exchange.",
      ),
      msgTypes: ["nav2_msgs/action/NavigateToPose", "std_msgs/msg/String"],
      cli: [
        "ros2 action list",
        "ros2 action info /navigate_to_pose",
        "ros2 topic echo /action_builder/events",
      ],
      state: {
        nodes: ["/nav_client", "/nav_server"],
        topics: [
          { name: "/action_builder/events", type: "std_msgs/msg/String", pub: ["/nav_client"] },
        ],
        actions: [
          {
            name: "/navigate_to_pose",
            type: "nav2_msgs/action/NavigateToPose",
            clients: ["/nav_client"],
            servers: ["/nav_server"],
          },
        ],
      },
      realWorld: tx(
        "Nav2やMoveIt 2では、完了まで時間のかかる処理にActionが使われます。Goalの受付、途中経過のFeedback、完了時のResult、キャンセル要求を扱える点がServiceとの大きな違いです。",
        "Nav2 and MoveIt 2 use Actions for tasks that take time to finish. Actions separate goal acceptance from the final result and support progress feedback and cancellation requests during execution.",
      ),
    },
    init,
    update,
    draw,
    reset,
    dispose,
  };
}

export default defineStage({
  mode: "lesson",
  order: 3,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "依頼はGoal、途中経過はFeedback、最後の返事はResult。",
        en: "Goal requests the task, Feedback reports progress, and Result finishes it.",
      },
      steps: [
        {
          icon: "goal",
          title: {
            ja: "Goalを送る",
            en: "Send a Goal",
          },
          text: {
            ja: "「移動を頼む」で目的地を送ります。",
            en: "Press “Send Goal” to request the trip.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "Feedbackを見る",
            en: "Watch Feedback",
          },
          text: {
            ja: "受付後、移動中に残りの距離が届きます。",
            en: "After acceptance, distance updates arrive as the robot moves.",
          },
        },
        {
          icon: "goal",
          title: {
            ja: "Resultで完了",
            en: "Finish with Result",
          },
          text: {
            ja: "到着時に成功の結果を受け取る。",
            en: "Arrival returns a successful result.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "Action — 移動を頼む",
      en: "Action — request a trip",
    },
    learn: {
      ja: "L2では残りの距離をその都度聞きました。今度はゴールまでの移動を1回頼みます。移動中の距離（Feedback）と、最後の結果（Result）を見比べましょう。",
      en: "In L2 you asked for each distance. Now send one Goal to request the whole trip. Compare the distance updates (Feedback) with the final outcome (Result).",
    },
    goal: {
      ja: "ロボットがゴールに着き、最後に移動の結果が届いたらクリアです。",
      en: "Finish when the robot reaches the goal and the final result arrives.",
    },
    first: {
      ja: "左右の丸をつないで「移動を頼む」を押します。ロボットは依頼を受け付けてから動き始めます。",
      en: "Connect the circles and press “Send Goal”. The robot starts moving once the goal is accepted.",
    },
    details: {
      ja: "この教材は移動が成功する例です。実際のActionでは、ServerはGoalを受け付けるか拒否するかを判断します。受け付けた処理では、Feedbackの有無や頻度は実装によって異なります。終了時には結果のデータに加えて、成功・中断・キャンセルなどの状態（Goal Status）を扱います。途中でキャンセルを要求することもできますが、受け付けるかどうかはServerが判断します。",
      en: "This lesson shows a successful trip. In a real Action, the server decides whether to accept or reject a goal. For accepted work, whether and how often Feedback is sent depends on the implementation. Completion includes result data and a Goal Status such as succeeded, aborted or canceled. A client can request cancellation; the server decides whether to accept it.",
    },
  },
  build: makeAction,
});
