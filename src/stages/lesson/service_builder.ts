// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { GameContext, Stage } from "../../types";
import { defineStage } from "../../core/stage_def";
import { createGuidedQuiz } from "../../lib/guided_stars";
import { onLangChange, tx } from "../../i18n";
import { lessonFlow } from "../../learning/lesson_flow";
import { CommunicationBuilder, GOAL_X, START_X, PX_PER_M } from "../../lib/communication_builder";
import { COMMAND_PERIOD } from "../../learning/velocity_stream";
import { fmtTwist } from "../../lib/draw";

const channel = "/get_distance";
const type = "rsq_interfaces/srv/GetDistance";
const targets = { goal: GOAL_X };
type Request = { target: keyof typeof targets };
type Response = { distance_m: number };
function getDistance(request: Request, robotX: number): Response {
  return { distance_m: Math.abs(targets[request.target] - robotX) / PX_PER_M };
}

// Each leg is slowed down to show the direction of the exchange.
const TRANSIT = 1.2;
const LOOKUP = 0.6;
const OBSERVE_SECONDS = 3;
const EPSILON = 1e-9;
const SPEED = 1;
type Phase =
  | "idle"
  | "connected"
  | "request"
  | "processing"
  | "answer"
  | "response"
  | "measured"
  | "moving"
  | "ready"
  | "waiting"
  | "waited"
  | "review"
  | "summary"
  | "done";

export function makeService(): Stage {
  const quiz = createGuidedQuiz("service_builder");
  const link = new CommunicationBuilder("Service", [
    { node: "command_node", channel, type },
    { node: "robot_node", channel, type },
  ]);
  let g!: GameContext;
  let offLang: (() => void) | undefined;
  let phase: Phase = "idle";
  let elapsed = 0;
  let time = 0;
  let robotX = START_X;
  let nextCommand = 0;
  let commandAge = Infinity;
  let triedSingleCall = false;
  let pending: Response | undefined;
  const replies: Response[] = [];
  const metres = (reply: Response) => reply.distance_m.toFixed(1) + " m";

  function step() {
    switch (phase) {
      case "idle":
      case "connected":
        return tx("1/5　聞く", "1/5   Ask");
      case "measured":
      case "moving":
        return tx("3/5　動かす", "3/5   Drive");
      case "ready":
      case "waiting":
      case "waited":
        return tx("4/5　試す", "4/5   Try it");
      case "review":
      case "summary":
      case "done":
        return tx("5/5　振り返る", "5/5   Review");
      default:
        if (replies.length) return tx("4/5　試す", "4/5   Try it");
        return phase === "request"
          ? tx("1/5　聞く", "1/5   Ask")
          : tx("2/5　答える", "2/5   Reply");
    }
  }

  function learningHint() {
    switch (phase) {
      case "idle":
        return link.selecting
          ? { ja: "もう片方を押すと接続できます。", en: "Tap the other circle to connect." }
          : {
              ja: "同じ2つのNodeに、距離を聞くための黄色い線を加えよう。",
              en: "Add a yellow link between the same two nodes to ask for distance.",
            };
      case "connected":
        return {
          ja: "半分まで進みたい。左のClientから、ゴールまでの距離を聞いてみよう。",
          en: "How far is halfway? Use the client on the left to ask for the distance to the goal.",
        };
      case "request":
        return {
          ja: "左から右へ、質問が届きます。これが「要求」です。",
          en: "The question travels to the right. This is the request.",
        };
      case "processing":
        return {
          ja: "右のNodeが、今の位置からゴールまでの距離を計算します。",
          en: "The server calculates the distance from the robot to the goal.",
        };
      case "answer":
        return {
          ja: "普段は右のServerが自動で答えます。最初だけ、代わりに返してみよう。",
          en: "The server normally replies automatically. Take its role for this first reply.",
        };
      case "response":
        return {
          ja: "右から左へ、答えが戻ります。これが「応答」です。",
          en: "The response travels back from the server to the client.",
        };
      case "measured":
        return {
          ja: `これで1往復。L1のTopicで、答えの半分の${(replies[0].distance_m / 2).toFixed(1)} mだけ進もう。`,
          en: `Service complete. Use the L1 topic to drive half that distance (${(replies[0].distance_m / 2).toFixed(1)} m).`,
        };
      case "moving":
        return {
          ja: "上の青い線だけに速度が流れています。さっきの答えは変わるかな？",
          en: "Only the blue topic carries speed commands. Does the first reply change?",
        };
      case "ready":
        return {
          ja: "ゴールまでの残りの距離を知るには、どうする？",
          en: "How can you find out how far it is to the goal now?",
        };
      case "waiting":
        return {
          ja: "線を見てみよう。新しい答えが届くかな？",
          en: "Watch the line. Does another reply arrive?",
        };
      case "waited":
        return {
          ja: "最初の質問にはもう答えが返りました。今の距離を聞いてみよう。",
          en: "The first request already got its reply. Ask for a new reading.",
        };
      case "review":
        if (triedSingleCall)
          return {
            ja: "1回の質問で届く答えは1つ。距離を繰り返し届けるには？",
            en: "One call gives one reading. How could you keep sending updates?",
          };
        return {
          ja: "今度は走りながら、残りの距離を毎秒知りたい。どうやって届ける？",
          en: "How would you send the remaining distance every second as the robot moves?",
        };
      case "summary":
      case "done":
        return {
          ja: "正解！ 必要なときに聞くならService。送り続けるなら、距離用のTopicを作ります。",
          en: "Correct! Use a service to ask once. For continuous updates, publish the distance on its own topic.",
        };
    }
  }

  function refresh() {
    const hint = learningHint();
    const prompt = tx(hint.ja, hint.en);
    const question = tx("ゴールまであと何m？", "How far to the goal?");
    const request = tx("要求 → ", "Request → ") + question;
    const askAgain = tx("もう一度聞く", "Ask again");
    const response = tx("応答 ← ", "Response ← ");
    switch (phase) {
      case "idle":
        return link.showPorts(prompt);
      case "connected":
        return link.show(
          question,
          tx("下の黄色い線で質問します", "Ask via the yellow service below"),
          prompt,
          tx("距離を聞く", "Ask distance"),
        );
      case "request":
        return link.show(
          request,
          replies.length
            ? tx("2回目は自動で答えが返ります", "This time the server replies automatically")
            : tx("答えを待っています", "Waiting for the response"),
          prompt,
        );
      case "processing":
        return link.show(request, tx("ロボットが計算中…", "Calculating…"), prompt);
      case "answer":
        return link.show(
          tx("右のNodeで計算できました", "The server has the answer"),
          tx("返す距離　", "Distance to return   ") + metres(pending!),
          prompt,
          tx("答えを返す", "Send reply"),
        );
      case "response":
        return link.show(request, response + metres(pending!), prompt);
      case "measured":
        return link.show(
          request,
          response + metres(replies[0]),
          prompt,
          tx("半分まで進む", "Move halfway"),
        );
      case "moving":
        return link.show(
          tx("1回目の応答　", "First reply   ") + metres(replies[0]),
          tx("L1のTopicで走行中　1.0 m/s", "Driving via the L1 topic · 1.0 m/s"),
          prompt,
        );
      case "ready":
      case "waiting":
      case "waited": {
        const seconds = Math.ceil(OBSERVE_SECONDS - time);
        const detail =
          phase === "ready"
            ? tx(
                `${((robotX - START_X) / PX_PER_M).toFixed(1)} m 進みました`,
                `Moved ${((robotX - START_X) / PX_PER_M).toFixed(1)} m`,
              )
            : phase === "waiting"
              ? tx(`待っています　あと${seconds}秒`, `Waiting · ${seconds} s left`)
              : tx("3秒後も、届いた答えは1つ", "After 3 s, still only one reply");
        return link.show(
          tx("1回目の応答　", "First reply   ") + metres(replies[0]),
          detail,
          prompt,
          phase === "ready"
            ? { options: [tx("待ってみる", "Wait and see"), askAgain], select: tryDistance }
            : phase === "waited"
              ? askAgain
              : undefined,
        );
      }
      case "review":
      case "summary":
      case "done":
        return link.show(
          tx(
            `1回目 ${metres(replies[0])}　→　2回目 ${metres(replies[1])}`,
            `First ${metres(replies[0])} → Second ${metres(replies[1])}`,
          ),
          tx("Service　質問2回、応答は1回ずつ", "Service · One reply per request"),
          prompt,
          phase === "review"
            ? {
                options: [
                  tx("Serviceで1回聞く", "One service call"),
                  tx("Topicで定期配信", "Stream on a topic"),
                ],
                incorrect: triedSingleCall ? 0 : undefined,
                select: checkCommunication,
              }
            : phase === "summary"
              ? tx("L2を完了", "Finish L2")
              : undefined,
        );
    }
  }
  function enter(next: Phase, duration = time) {
    time = Math.max(0, time - duration);
    phase = next;
    refresh();
  }
  function tryDistance(index: number) {
    if (phase !== "ready") return;
    g.sfx.click();
    enter(index === 0 ? "waiting" : "request");
  }
  function checkCommunication(index: number) {
    if (phase !== "review") return;
    if (index === 1) {
      g.sfx.pickup();
      enter("summary");
    } else {
      triedSingleCall = true;
      g.sfx.bump();
      refresh();
    }
  }
  function confirm() {
    if (phase === "connected" || phase === "waited") enter("request");
    else if (phase === "answer") enter("response");
    else if (phase === "measured") enter("moving");
    else if (phase === "summary") return finish();
    else return;
    g.sfx.click();
  }

  function init(ctx: GameContext) {
    g = ctx;
    quiz.mount();
    link.init(
      g,
      () => {
        if (!link.connected) return refresh();
        link.locked = true;
        enter("connected");
      },
      confirm,
    );
    offLang = onLangChange(refresh);
    reset();
  }

  function reset() {
    quiz.reset();
    link.reset();
    elapsed = nextCommand = 0;
    commandAge = Infinity;
    robotX = START_X;
    replies.length = 0;
    triedSingleCall = false;
    pending = undefined;
    enter("idle");
    g.ghost.startRecording();
  }

  function dispose() {
    quiz.dispose();
    offLang?.();
    link.dispose();
  }

  function sendSpeed(speed: number, sentAt: number) {
    commandAge = Math.max(0, time - sentAt);
    g.publish("/cmd_vel", fmtTwist(speed, 0), {
      ja: speed
        ? "L1と同じ /cmd_vel に、今回は1.0 m/sの速度を送ります。"
        : "コースの中間で停止します。",
      en: speed
        ? "Send 1.0 m/s on /cmd_vel, the velocity topic from L1."
        : "Stop halfway to the goal.",
    });
  }

  function finish() {
    enter("done");
    g.sfx.clear();
    g.showClear(
      quiz.finish(),
      tx(
        `1回目　${metres(replies[0])}　→　2回目　${metres(replies[1])}<br>Serviceは、聞いたときの距離を1回ずつ返しました。`,
        `First reply　${metres(replies[0])}　→　Second reply　${metres(replies[1])}<br>Each request returned the distance at that moment.`,
      ),
      { timeSeconds: elapsed },
    );
  }

  function update(dt: number) {
    link.poll();
    elapsed += dt;
    commandAge += dt;
    time += dt;
    // No outstanding request here. Only the observation timer changes.
    if (phase === "waiting") {
      if (time + EPSILON >= OBSERVE_SECONDS) enter("waited", OBSERVE_SECONDS);
      else if (Math.floor(time) !== Math.floor(time - dt)) refresh();
    }
    if (phase === "request" && time + EPSILON >= TRANSIT) enter("processing", TRANSIT);
    if (phase === "processing" && time + EPSILON >= LOOKUP) {
      pending = getDistance({ target: "goal" }, robotX);
      // Only the first call pauses to let the learner play the server.
      enter(replies.length ? "response" : "answer", LOOKUP);
    }
    if (phase === "response" && pending && time + EPSILON >= TRANSIT) {
      replies.push(pending);
      pending = undefined;
      g.sfx.pickup();
      enter(replies.length === 2 ? "review" : "measured", TRANSIT);
    }
    // The client keeps a snapshot. Motion changes the robot's position only.
    if (phase === "moving") {
      const driveSeconds = replies[0].distance_m / 2 / SPEED;
      while (nextCommand < driveSeconds - EPSILON && nextCommand <= time + EPSILON) {
        sendSpeed(SPEED, nextCommand);
        nextCommand += COMMAND_PERIOD;
      }
      robotX = START_X + Math.min(time, driveSeconds) * SPEED * PX_PER_M;
      if (time + EPSILON >= driveSeconds) {
        sendSpeed(0, driveSeconds);
        enter("ready", driveSeconds);
      }
    }
    g.setHud([
      "service: /get_distance",
      `type: ${type}`,
      `phase: ${phase}`,
      "target: goal",
      `replies: ${replies.length} / 2`,
      `distance_m: ${replies.at(-1)?.distance_m.toFixed(1) ?? "—"}`,
    ]);
  }

  function draw() {
    link.draw({
      commandAge,
      driving: phase === "moving",
      step: step(),
      activeNode:
        phase === "connected" || phase === "request" || phase === "waited"
          ? 0
          : phase === "processing" || phase === "answer" || phase === "response"
            ? 1
            : undefined,
      roles: [tx("距離を聞く", "Ask for distance"), tx("距離を答える", "Reply with distance")],
      flow:
        phase === "request"
          ? { progress: time / TRANSIT }
          : phase === "response"
            ? { reverse: true, progress: time / TRANSIT }
            : undefined,
      robotX,
      elapsed,
    });
  }

  return {
    id: "service_builder",
    name: "Service Builder",
    lesson: "Service",
    learningHint,
    lessonCmd: "ros2 service type /get_distance",
    ros2: {
      title: tx("Service — ゴールまであと何m？", "Service — how far to the goal?"),
      summary: tx(
        "L1の2つのNodeが、速度を送るTopicと、距離を聞くServiceの両方を使います。距離を1回聞くと、そのときの答えが1回返ってきます。",
        "The same two nodes use a topic for speed commands and a service for distance. Each request gets one reading.",
      ),
      msgTypes: [type, "geometry_msgs/msg/Twist"],
      cli: [
        "ros2 service type /get_distance",
        "ros2 service list",
        `ros2 interface show ${type}`,
        "ros2 node info /robot_node",
        "ros2 topic echo /cmd_vel",
      ],
      state: {
        nodes: ["/command_node", "/robot_node"],
        services: [{ name: channel, type, node: "/robot_node", clients: ["/command_node"] }],
        topics: [
          {
            name: "/cmd_vel",
            type: "geometry_msgs/msg/Twist",
            pub: ["/command_node"],
            sub: ["/robot_node"],
          },
        ],
      },
      realWorld: tx(
        "必要なときに短い計算を頼み、その結果を受け取るのがServiceの使いどころです。/get_distance は教材用の例です。次のL3では移動そのものをActionで頼み、走行中の残りの距離をFeedbackで受け取ります。",
        "Use a service to request a quick calculation on demand. This lesson defines its own /get_distance example. In L3, an action requests the whole trip and reports the remaining distance as feedback.",
      ),
    },
    init,
    reset,
    dispose,
    draw,
    update,
  };
}

export default defineStage({
  mode: "lesson",
  order: 2,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "要求と応答で1往復。次の距離がほしいときは、もう一度聞きます。",
        en: "One request, one reply. Ask again to get a new measurement.",
      },
      steps: [
        {
          icon: "connect",
          title: { ja: "要求を送る", en: "Send a request" },
          text: {
            ja: "「距離を聞く」でcommand_nodeが質問を送ります。",
            en: "Press “Ask distance” to send a request from command_node.",
          },
        },
        {
          icon: "sense",
          title: { ja: "距離を計算する", en: "Measure the distance" },
          text: {
            ja: "robot_nodeが今いる場所からゴールまでの距離を計算します。",
            en: "robot_node measures from its current position to the goal.",
          },
        },
        {
          icon: "compare",
          title: { ja: "応答を受け取る", en: "Receive a response" },
          text: {
            ja: "最初は「答えを返す」を押します。左に距離が届けば1往復です。",
            en: "Press “Send reply” the first time. The call ends when the client receives the distance.",
          },
        },
      ],
    }),
  lessonModal: {
    title: { ja: "Service — ゴールまであと何m？", en: "Service — How far to the goal?" },
    learn: {
      ja: "L1と同じ2つのNodeに、今度は距離を聞く役割と答える役割を加えます。上の青い線は速度のTopic、下の黄色い線は距離を聞くServiceです。",
      en: "The same two nodes from L1 now have two roles each. The blue topic carries speed commands. The yellow service lets one node ask for the distance and the other reply.",
    },
    first: {
      ja: "下の丸をつないで「距離を聞く」を押します。初回だけ「答えを返す」を押して、返事が戻る向きを見ましょう。",
      en: "Connect the lower circles and press “Ask distance”. For the first call, press “Send reply” and watch it travel back.",
    },
    goal: {
      ja: "半分まで進んだら、今の距離を知る方法を試します。最後に、距離を何度も受け取る方法を考えましょう。",
      en: "Drive halfway and try to get a new reading. Then decide how you would keep receiving updates while driving.",
    },
    details: {
      ja: "Nodeは、処理を担当するソフトウェアの単位です。左右のNodeは、速度を送受信する役割と、距離を問い合わせて答える役割を同時に持てます。「距離を聞く」を押すと /command_node のClientが /get_distance に要求を送ります。target は goal です。/robot_node のServerが距離を計算し、distance_m に入れて返します。最初の「答えを返す」は、応答の向きを見るための教材用の操作です。実際はServerのプログラムが応答を返します。「半分まで進む」では、答えの半分の距離を進む時間を計算し、L1のTopic（/cmd_vel）で速度を繰り返し送ります。/get_distance は教材独自のServiceです。Pythonのrclpyではcall_asyncで要求を送り、Executorが応答を処理します。",
      en: "A node is a unit of software. “Ask distance” sends a request from the client in /command_node to /get_distance with target set to goal. The server in /robot_node returns the calculated distance in distance_m. “Send reply” pauses the first exchange for practice. Normally the server code sends the response. “Move halfway” uses that answer to calculate how long to send speeds on /cmd_vel, the topic from L1. This service is a teaching example. In Python’s rclpy, call_async sends a request and the Executor processes the response.",
    },
  },
  build: makeService,
});
