// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Stage, GameContext } from "../../types";
import { defineStage } from "../../core/stage_def";
import { createGuidedQuiz } from "../../lib/guided_stars";
import { onLangChange, tx } from "../../i18n";
import { lessonFlow } from "../../learning/lesson_flow";
import {
  CommunicationBuilder,
  VELOCITY_PORTS,
  START_X,
  GOAL_X,
  TRACK_Y,
  PX_PER_M,
} from "../../lib/communication_builder";
import { COMMAND_PERIOD } from "../../learning/velocity_stream";
import { fmtTwist } from "../../lib/draw";

const LINEAR_SPEED_MPS = 0.8;
const EPSILON = 1e-9;

export function makePubsub(): Stage {
  const quiz = createGuidedQuiz("pubsub_builder");
  let g!: GameContext;
  const link = new CommunicationBuilder("Topic", VELOCITY_PORTS);
  let robotX = START_X;
  let elapsed = 0;
  let pubAcc = 0;
  let commandAge = Infinity;
  let sent = 0;
  let speed = 0;
  let cleared = false;
  let offLang: (() => void) | undefined;

  function status() {
    if (!link.connected)
      return link.showPorts(
        sent
          ? tx(
              "停止しました。もう一度つなぐと、速度を送り始めます。",
              "Stopped. Reconnect to resume the stream.",
            )
          : tx(
              "速度を繰り返し送って、ロボットをゴールまで動かそう。",
              "Send a stream of speeds to drive the robot to the goal.",
            ),
      );
    const count = String(sent).padStart(2, "\u2007");
    link.show(
      tx(`速度の指令 → ${speed.toFixed(1)} m/s`, `Velocity → ${speed.toFixed(1)} m/s`),
      tx(`/cmd_vel　送信 ${count} 回`, `/cmd_vel   ${count} sent`),
      cleared
        ? tx(
            "ゴールに着いたので、速度を0にしました。",
            "Goal reached. The last command sets the speed to zero.",
          )
        : link.animatePackets
          ? tx(
              "点1つが速度の指令1回分です。ここでは0.5秒ごとに送ります。",
              "Each dot is one command. This lesson sends one every half second.",
            )
          : tx(
              "0.5秒ごとに速度の指令を送ります。送信回数を見てみましょう。",
              "Watch the count increase as a speed command is sent every half second.",
            ),
    );
  }

  // Sample the distance alongside /odom so the digits change only on sends.
  function updateHud() {
    g.setHud([
      "topic: /cmd_vel",
      `sent: ${sent}`,
      `linear.x: ${speed.toFixed(1)} m/s`,
      `distance at send: ${((robotX - START_X) / PX_PER_M).toFixed(2)} m`,
    ]);
  }

  function send(value: number, age = 0) {
    commandAge = age;
    speed = value;
    sent++;
    g.publish("/cmd_vel", fmtTwist(speed, 0));
    g.publish(
      "/odom",
      `nav_msgs/msg/Odometry x:${(robotX / PX_PER_M).toFixed(2)} y:${(TRACK_Y / PX_PER_M).toFixed(2)} theta:0.00`,
    );
    updateHud();
    status();
  }

  function init(ctx: GameContext) {
    g = ctx;
    quiz.mount();
    link.init(g, () => {
      if (link.connected) {
        pubAcc = 0;
        send(LINEAR_SPEED_MPS);
      } else if (speed) send(0);
      else status();
    });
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
    robotX = START_X;
    speed = sent = pubAcc = elapsed = 0;
    commandAge = Infinity;

    cleared = false;
    g.ghost.startRecording();
    updateHud();
    status();
  }

  function update(dt: number) {
    if (!cleared) link.poll();
    commandAge += dt;
    if (cleared) return;
    elapsed += dt;
    if (link.connected) {
      // Send the first command before moving, then sample odometry on the
      // same command clock even when a frame straddles more than one tick.
      while (dt > EPSILON) {
        const step = Math.min(dt, COMMAND_PERIOD - pubAcc);
        robotX += speed * PX_PER_M * step;
        dt -= step;
        pubAcc += step;
        if (robotX + EPSILON >= GOAL_X) {
          robotX = GOAL_X;
          cleared = link.locked = true;
          send(0, dt);
          const timeSeconds = elapsed;
          const stars = quiz.finish();
          g.setTimeout(() => {
            g.sfx.clear();
            g.showClear(
              stars,
              tx(
                "ゴールで速度を0にして停止。次はこのTopicを残して、距離を聞くServiceを加えます。",
                "A speed of zero stopped the robot. Next, keep this topic and add a service to ask for distance.",
              ),
              { timeSeconds },
            );
          }, 800);
          break;
        }
        if (pubAcc + EPSILON >= COMMAND_PERIOD) {
          pubAcc = 0;
          send(LINEAR_SPEED_MPS, dt);
        }
      }
    }
  }

  function draw() {
    link.draw({
      roles: [
        tx("Publisher　速度を送る", "Publisher   Send velocity"),
        tx("Subscriber　速度を受け取る", "Subscriber   Get velocity"),
      ],
      commandAge,
      robotX,
      elapsed,
    });
  }

  return {
    id: "pubsub_builder",
    name: "Pub/Sub Builder",
    learningHint() {
      if (cleared)
        return {
          ja: "メッセージを受けてロボットがゴールへ到達しました。配信側と受信側の役割を図で確かめられます。",
          en: "The robot reached the goal while receiving messages. Use the diagram to check the sender's and receiver's roles.",
        };
      if (link.connected)
        return {
          ja: "接続できました。この教材では速度のメッセージを繰り返し送り、ロボットが動きます。Topic Monitorの/cmd_velを観察してください。",
          en: "Connected. This lesson repeatedly sends velocity messages to move the robot. Watch /cmd_vel in Topic Monitor.",
        };
      if (link.selecting)
        return {
          ja: "片方の丸を選びました。もう片方の丸を押してつなぎましょう。",
          en: "One endpoint is selected. Choose the matching endpoint on the other node to connect it.",
        };
      return {
        ja: "まだ接続していません。左右の丸を順に押してつなぎましょう。",
        en: "Not connected yet. Select the sender's endpoint, then the matching receiver endpoint.",
      };
    },
    lesson: "Pub/Sub Basics",
    lessonCmd: "ros2 topic echo /cmd_vel",
    ros2: {
      title: tx("Pub/Sub — NodeをTopicでつなぐ", "Pub/Sub — link nodes via topics"),
      summary: tx(
        "Topic名とメッセージの型をそろえると、この教材ではcommand_nodeが速度を繰り返し送り、robot_nodeがその速度でロボットを動かします。",
        "Match the topic name and message type. In this lesson command_node then streams velocity commands and robot_node uses them to move the robot.",
      ),
      msgTypes: ["geometry_msgs/msg/Twist", "nav_msgs/msg/Odometry"],
      cli: [
        "ros2 node list",
        "ros2 topic list",
        "ros2 topic info /cmd_vel",
        "ros2 topic echo /cmd_vel",
      ],
      state: {
        nodes: ["/command_node", "/robot_node"],
        topics: [
          {
            name: "/cmd_vel",
            type: "geometry_msgs/msg/Twist",
            pub: ["/command_node"],
            sub: ["/robot_node"],
          },
          { name: "/odom", type: "nav_msgs/msg/Odometry", pub: ["/robot_node"] },
        ],
      },
      realWorld: tx(
        "実機のROS 2では、Launch Fileで複数のNodeを起動し、rqt_graphで接続を可視化できます。通信できない場合は、Topic名とMessage型に加えてQoSの互換性も確認します。",
        "Real ROS 2: bring up nodes via launch files, then visualize the graph in rqt_graph. If data does not flow, check the topic name, message type, and QoS compatibility.",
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
  order: 1,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "青い線を動く点1つが、速度の指令1回分です。",
        en: "Each moving dot on the blue line represents one velocity command.",
      },
      steps: [
        {
          icon: "connect",
          title: {
            ja: "送信側",
            en: "Publisher",
          },
          text: {
            ja: "command_nodeが速度のメッセージを配信。",
            en: "command_node publishes velocity messages.",
          },
        },
        {
          icon: "connect",
          title: {
            ja: "速度のTopic",
            en: "Velocity topic",
          },
          text: {
            ja: "/cmd_vel に0.5秒ごとに指令を送ります。",
            en: "One command travels on /cmd_vel every half second.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "受信して進む",
            en: "Receive and move",
          },
          text: {
            ja: "robot_nodeが指令を受け取り、最後の0 m/sで止まります。",
            en: "robot_node follows each command and stops at 0 m/s.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "Topic — 速度の指令を届ける",
      en: "Topic — send velocity commands",
    },
    learn: {
      ja: "ロボットに「この速さで進んで」と繰り返し伝えます。メッセージの通り道がTopicです。ここでは /cmd_vel という名前を使います。",
      en: "Keep telling the robot how fast to go. The messages travel on a named channel called a topic. Here, the topic is /cmd_vel.",
    },
    goal: {
      ja: "送信回数が増えていく様子と、ゴールで最後の指令が0 m/sになるところを見ましょう。",
      en: "Watch the command count increase and the final command set the speed to 0 m/s at the goal.",
    },
    first: {
      ja: "左右の丸を順に押して、送る側（Publisher）と受け取る側（Subscriber）をつなぎます。",
      en: "Tap the two circles to connect the sender (Publisher) and receiver (Subscriber).",
    },
    details: {
      ja: "この教材では速度の指令を0.5秒に1回（2 Hz）送ります。送信のタイミングは配信側のプログラムで決まります。丸をつなぐ操作は通信の相手を示すための演出です。実際のROS 2では通信相手を自動的に見つけます。Node（ノード）は、関連する処理をまとめる単位です。1つのNodeに送信と受信の両方を持たせることもできます。実際の通信では、Topic名とMessage型に加えてQoS（Quality of Service：通信の振る舞いを定める設定）の互換性も必要です。この教材で確認するのは名前と型の一致です。",
      en: "The publisher controls the timing. In this lesson it sends a command every half second (2 Hz). The circles illustrate who communicates. In ROS 2, nodes discover each other automatically. A node groups related processing and can both publish and subscribe. Real communication also needs compatible QoS (Quality of Service) policies, which govern communication behavior. This lesson checks matching topic names and message types.",
    },
  },
  build: makePubsub,
});
