// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Shared teaching copy. Library names retain their official names, rather than
 * being expanded into invented acronyms. Nothing here imports stage runtimes. */
export interface GlossaryTerm {
  short: string;
  full: string;
  meaning: string;
}

type Term = { short: string; full: string; meaning: [string, string] };
const terms: Record<string, Term> = {
  ros2: {
    short: "ROS 2",
    full: "Robot Operating System 2",
    meaning: [
      "ロボットのソフトウェアを組み立てるためのライブラリとツール群。この教材の通信はブラウザ内のシミュレーションです。",
      "Libraries and tools for building robot software. Communication in this lesson is simulated inside the browser.",
    ],
  },
  pubsub: {
    short: "Pub/Sub",
    full: "Publish/Subscribe",
    meaning: [
      "送信側がTopicへメッセージを配信し、購読している受信側が受け取る通信方式です。",
      "A communication pattern in which publishers send messages to a topic and subscribers receive them.",
    ],
  },
  qos: {
    short: "QoS",
    full: "Quality of Service",
    meaning: [
      "信頼性や履歴など、通信の振る舞いを定める設定です。実際の通信には送受信側の設定の互換性も必要です。",
      "Policies controlling communication, such as reliability and history. Real publishers and subscribers also need compatible policies.",
    ],
  },
  service: {
    short: "Service",
    full: "Service — request/response communication",
    meaning: [
      "Clientが処理を要求し、Serverが応答を返す仕組みです。接続しただけでは要求は送られません。",
      "A client requests an operation and a server returns a response. Connecting alone does not send a request.",
    ],
  },
  action: {
    short: "Action",
    full: "Action — goal, feedback and result",
    meaning: [
      "目標を送って処理を依頼し、途中経過と最終結果を受け取る仕組みです。キャンセル要求も扱えます。",
      "A mechanism for sending a goal and receiving progress feedback and a final result. It also supports cancellation requests.",
    ],
  },
  parameter: {
    short: "Parameter",
    full: "Parameter",
    meaning: [
      "Nodeが持つ設定値です。この教材では操作欄で値を変え、走り方の変化を観察します。",
      "A setting owned by a node. Here you change settings in the controls and observe the robot's motion.",
    ],
  },
  feedforward: {
    short: "Feedforward",
    full: "Feedforward control",
    meaning: [
      "モデルや既知の条件から、必要な入力をあらかじめ決める制御です。この教材では移動結果を戻さず、速度と時間で動かします。",
      "Control that determines inputs from a model or known conditions. This lesson uses speed and time without feeding back the resulting motion.",
    ],
  },
  feedback: {
    short: "Feedback",
    full: "Feedback control",
    meaning: [
      "観測・推定した結果を制御に戻す方法です。この教材では推定移動量で、各動作を終える時点を決めます。",
      "Control that uses observed or estimated results. Here, estimated displacement determines when each motion ends.",
    ],
  },
  odometry: {
    short: "Odometry",
    full: "Odometry",
    meaning: [
      "移動情報から位置・姿勢の変化を推定することです。実機では車輪の滑りなどで誤差が蓄積します。",
      "Estimating changes in position and orientation from motion information. Real robots accumulate errors, for example from wheel slip.",
    ],
  },
  lidar: {
    short: "LiDAR",
    full: "Light Detection and Ranging",
    meaning: [
      "光を使って距離を測る技術です。この教材では、周囲への測距をシミュレーションします。",
      "A technology that measures distance using light. This lesson simulates range measurements to the surroundings.",
    ],
  },
  tf2: {
    short: "TF / tf2",
    full: "tf2 — transform library",
    meaning: [
      "座標系どうしの位置・向きの関係を扱うROS 2のライブラリです。この教材は座標変換の考え方を再現します。",
      "The ROS 2 library for relationships between coordinate frames. This lesson illustrates the idea of coordinate transforms.",
    ],
  },
  slam: {
    short: "SLAM",
    full: "Simultaneous Localization and Mapping",
    meaning: [
      "自己位置推定と地図作成を同時に行うことです。地図作成Lessonは位置を既知とするため、SLAM全体は実行しません。",
      "Jointly estimating location and constructing a map. The mapping lesson assumes known poses, so it does not run a complete SLAM system.",
    ],
  },
  mcl: {
    short: "MCL",
    full: "Monte Carlo Localization",
    meaning: [
      "多数の位置・姿勢の候補を粒子で表し、移動と観測に応じて更新する自己位置推定の方法です。",
      "Localization that represents possible poses as particles and updates them using motion and observations.",
    ],
  },
  amcl: {
    short: "AMCL",
    full: "Adaptive Monte Carlo Localization",
    meaning: [
      "粒子による自己位置推定を適応的に行う方法で、Nav2では粒子数も調整します。この教材は固定数の粒子を使う簡略版で、Nav2のAMCLそのものではありません。",
      "An adaptive particle-based localization method; Nav2 also adapts the particle count. This lesson uses a fixed-count simplified filter, not Nav2's AMCL implementation.",
    ],
  },
  nav2: {
    short: "Nav2",
    full: "Navigation2",
    meaning: [
      "ROS 2のナビゲーションのためのプロジェクトです。この教材は経路計画と追従を簡略化したブラウザ内の再現です。",
      "A ROS 2 navigation project. This lesson is a simplified browser illustration of planning and path following.",
    ],
  },
  astar: {
    short: "A*",
    full: "A-star search",
    meaning: [
      "到達済みのコストと残りの推定コストを使って経路を探索する方法です。",
      "A search method that uses the cost so far and an estimated remaining cost to find a path.",
    ],
  },
  opencv: {
    short: "OpenCV",
    full: "Open Source Computer Vision Library",
    meaning: [
      "画像処理・コンピュータビジョンのライブラリです。この教材は代表的な処理をJavaScriptで簡略化して再現します。",
      "A computer vision library. This lesson uses simplified JavaScript implementations of representative operations.",
    ],
  },
  nms: {
    short: "NMS",
    full: "Non-Maximum Suppression",
    meaning: [
      "極大でない応答を抑える処理です。この教材の簡易Cannyでは、輪郭を細くするこの処理を省略しています。",
      "Suppressing responses that are not local maxima. This lesson's simplified Canny omits this edge-thinning step.",
    ],
  },
  f1: {
    short: "F1",
    full: "F1 score",
    meaning: [
      "適合率と再現率の調和平均です。ここでの適合率は「抽出した輪郭のうち正しい割合」、再現率は「正解の輪郭を拾えた割合」で、両方を使って抽出結果を評価します。",
      "The harmonic mean of precision and recall. Here, precision is the fraction of extracted edges that are correct; recall is the fraction of reference edges recovered. F1 combines both to evaluate the result.",
    ],
  },
  confidence: {
    short: "Confidence",
    full: "Confidence score",
    meaning: [
      "検出の確からしさを表すスコアです。正解である確率と常に一致するわけではありません。この教材では模擬値を使います。",
      "A score expressing a detection's confidence; it is not necessarily a calibrated probability of correctness. Scores here are simulated.",
    ],
  },
  bt: {
    short: "BT",
    full: "Behavior Tree",
    meaning: [
      "条件や行動を木構造で組み合わせ、実行中・成功・失敗の状態を使って処理を進める仕組みです。この教材では2つの親ノードと枝の順序を変え、条件に応じて直進と迂回を選びます。条件の成功と、移動の完了は区別します。",
      "A tree of conditions and actions whose running, success and failure statuses determine execution. Here you edit two parent nodes and branch order to choose straight motion or a detour. A successful condition and completed movement are distinct.",
    ],
  },
  fallback: {
    short: "Fallback",
    full: "Fallback",
    meaning: [
      "子ノードを順に実行し、失敗したら次を試します。成功または実行中なら後続には進まず、すべて失敗すると失敗を返します。",
      "Tries children in order, moving to the next after failure. Success or running stops further children from being ticked; it fails if all children fail.",
    ],
  },
  sequence: {
    short: "Sequence",
    full: "Sequence",
    meaning: [
      "子ノードを順に実行し、成功したら次へ進みます。実行中なら待ち、失敗したらそこで止めます。すべて成功すると成功を返します。",
      "Runs children in order, advancing after success. It waits while a child is running, stops on failure, and succeeds when all children succeed.",
    ],
  },
  fk: {
    short: "FK",
    full: "Forward Kinematics",
    meaning: [
      "関節角などから、手先の位置・姿勢を求める順運動学です。",
      "Forward kinematics computes an end effector's pose from joint values.",
    ],
  },
  ik: {
    short: "IK",
    full: "Inverse Kinematics",
    meaning: [
      "目標とする手先の位置・姿勢から関節角などを求める逆運動学です。解が複数ある場合や、存在しない場合があります。",
      "Inverse kinematics finds joint values for a target end-effector pose. There may be multiple solutions or none.",
    ],
  },
  il: {
    short: "IL",
    full: "Imitation Learning",
    meaning: [
      "お手本のデータから行動を学ぶ模倣学習です。この教材では観測と操作の組を使います。",
      "Learning behavior from demonstrations. This lesson uses observation–action pairs.",
    ],
  },
  bc: {
    short: "BC",
    full: "Behavioral Cloning",
    meaning: [
      "お手本の観測から操作を予測するよう学習する、模倣学習の方法です。操作列の単純な再生とは異なります。",
      "An imitation-learning method that learns to predict demonstrated actions from observations, rather than simply replaying an action sequence.",
    ],
  },
  rl: {
    short: "RL",
    full: "Reinforcement Learning",
    meaning: [
      "環境とのやり取りで得る報酬をもとに行動を学ぶ強化学習です。報酬の設計が学習する行動に影響します。",
      "Learning behavior from rewards obtained through interaction with an environment. Reward design influences the resulting behavior.",
    ],
  },
  qlearning: {
    short: "Q-learning",
    full: "Q-learning",
    meaning: [
      "状態と行動の価値を、報酬と次の状態の価値から更新する強化学習の方法です。",
      "A reinforcement-learning method that updates state–action values using rewards and values at the next state.",
    ],
  },
  vla: {
    short: "VLA",
    full: "Vision-Language-Action",
    meaning: [
      "画像と言語の入力から動作を出力するモデルの構成です。この教材は画像と2種類の指示コードを使う限定された学習済みモデルです。",
      "A model architecture with visual and language inputs and action outputs. This lesson uses a restricted pretrained model with images and two instruction codes.",
    ],
  },
  worldmodel: {
    short: "World model",
    full: "World model",
    meaning: [
      "環境の状態変化を表す内部モデルです。この教材では、状態と力から次の状態を予測する学習済みの順モデルを使います。",
      "An internal model of how an environment changes. This lesson uses a pretrained forward model predicting the next state from state and force.",
    ],
  },
};

export function getGlossaryTerm(id: string, lang: "ja" | "en"): GlossaryTerm | undefined {
  const term = Object.hasOwn(terms, id) ? terms[id] : undefined;
  return (
    term && { short: term.short, full: term.full, meaning: term.meaning[lang === "ja" ? 0 : 1] }
  );
}
