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
      "ロボットのプログラムを組み立て、情報をやり取りさせるための道具の集まりです。この教材では、その通信のしくみをブラウザ内で再現しています。",
      "A collection of tools for building robot programs and exchanging information between them. This lesson simulates the communication inside the browser.",
    ],
  },
  node: {
    short: "Node",
    full: "Node",
    meaning: [
      "センサーを読む、移動を指示するなど、役割ごとに処理をまとめる単位です。1つのNodeが情報の送信と受信の両方を行うこともあります。",
      "A unit of related processing, such as reading a sensor or commanding motion. One node can both send and receive information.",
    ],
  },
  topic: {
    short: "Topic",
    full: "Topic",
    meaning: [
      "メッセージをやり取りする、名前の付いた通信経路です。たとえば/cmd_velは速度指令の送り先の名前です。送信側と受信側でTopic名とメッセージ型を合わせます。",
      "A named channel for exchanging messages. For example, /cmd_vel names the channel for velocity commands. Senders and receivers use matching topic names and message types.",
    ],
  },
  message_type: {
    short: "Message type",
    full: "Message type",
    meaning: [
      "メッセージに入れる情報の項目と形式を決めるものです。たとえばTwist型には直進や回転の速度を入れます。通信名が同じでも、型が違うと情報を正しく受け取れません。",
      "The fields and data formats in a message. For example, Twist contains linear and angular velocity. A matching channel name alone is insufficient when the types differ.",
    ],
  },
  client: {
    short: "Client",
    full: "Client",
    meaning: [
      "処理を依頼する側です。Serviceでは要求を送り、返ってきた応答を受け取ります。この教材のCALLは、Clientから要求を送る操作です。",
      "The side that requests work. A service client sends a request and receives a response. CALL sends a request from the client in this lesson.",
    ],
  },
  server: {
    short: "Server",
    full: "Server",
    meaning: [
      "依頼を受けて処理する側です。Serviceでは要求に対して応答を返し、Actionでは必要に応じて途中経過を伝え、最後に結果を返します。ここではロボットを動かす側にあります。",
      "The side that carries out requested work. A service server sends a response; an action server may report progress and returns a final result. Here it is on the side that moves the robot.",
    ],
  },
  pubsub: {
    short: "Pub/Sub",
    full: "Publish/Subscribe",
    meaning: [
      "送信側（Publisher）がTopicへメッセージを送り、そのTopicを読む受信側（Subscriber）が受け取る方式です。送受信は、処理をまとめる単位であるNodeの中に置きます。",
      "A sender (Publisher) sends messages to a topic, and receivers (Subscribers) subscribed to it receive them. These senders and receivers belong to nodes, units of related processing.",
    ],
  },
  qos: {
    short: "QoS",
    full: "Quality of Service",
    meaning: [
      "届かなかった情報を再送するか、過去の情報を何件残すかなどを決める通信の設定です。実際のROS 2では、送信側と受信側の設定が組み合わせて使えることも必要です。",
      "Communication settings, such as whether to retry lost messages and how many past messages to keep. In real ROS 2, sender and receiver settings must also be compatible.",
    ],
  },
  service: {
    short: "Service",
    full: "Service — request/response communication",
    meaning: [
      "依頼する側（Client）が要求を送り、処理する側（Server）が応答を返す仕組みです。Service型は、要求と応答に入れる情報の形式を決めます。この教材では、接続後にCALLを押すと1回のやり取りが始まります。",
      "The requester (Client) sends a request, and the worker (Server) returns a response. A service type defines the data formats of both. In this lesson, pressing CALL after connecting starts one exchange.",
    ],
  },
  action: {
    short: "Action",
    full: "Action — goal, feedback and result",
    meaning: [
      "目標を送って処理を依頼し、受理された処理の最終結果や、必要に応じた途中経過を受け取る仕組みです。キャンセル要求も扱い、Serverが受理するかを判断します。",
      "A mechanism for sending a goal and receiving a final result and optional progress feedback for an accepted goal. It also supports cancellation requests, which the server may accept or reject.",
    ],
  },
  parameter: {
    short: "Parameter",
    full: "Parameter",
    meaning: [
      "処理の振る舞いを調整する設定値です。ROS 2ではNodeが持ちます。この教材では速度の上限などを変え、走り方の変化を観察します。",
      "A setting that adjusts how a process behaves. In ROS 2, a node owns the setting. Here you change values such as a speed limit and observe the motion.",
    ],
  },
  feedforward: {
    short: "Feedforward",
    full: "Feedforward control",
    meaning: [
      "動き方の見積もりや、あらかじめ分かっている条件から指令を決める方法です。この教材では「距離＝速度×時間」を使い、進んだ結果による修正をせずに動かします。",
      "Choosing commands from a model of motion or known conditions. Here distance = speed × time sets the motion, without using its result to correct the command.",
    ],
  },
  feedback: {
    short: "Feedback",
    full: "Feedback control",
    meaning: [
      "測った結果や推定した結果を、次の指令や動作の終了判断に使う方法です。この教材では「どれだけ進んだか」の推定値を読み、目標の距離や角度に達すると止めます。",
      "Using measured or estimated results to choose commands or decide when a motion ends. Here the robot reads an estimate of how far it has moved and stops at the target distance or angle.",
    ],
  },
  odometry: {
    short: "Odometry",
    full: "Odometry",
    meaning: [
      "車輪の回転などの移動情報から、どれだけ進み、向きがどれだけ変わったかを見積もることです。実機では車輪の滑りなどによるずれが積み重なります。",
      "Estimating how far a robot moved and turned from motion information such as wheel rotation. On real robots, errors such as wheel slip can accumulate.",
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
      "センサーを基準にした位置を、ロボットを基準にした位置へ直すなど、座標系の関係を扱うROS 2のライブラリです。座標系とは、位置や向きを数で表すための基準です。",
      "The ROS 2 library for coordinate-frame relationships, such as expressing a sensor-relative point relative to the robot. A coordinate frame is a reference for expressing positions and directions with numbers.",
    ],
  },
  slam: {
    short: "SLAM",
    full: "Simultaneous Localization and Mapping",
    meaning: [
      "自分がいる位置を見積もりながら、周囲の地図も作ることです。地図作成Lessonでは位置と向きは分かっているものとして地図だけを作るため、SLAM全体は実行しません。",
      "Estimating where the robot is while also building a map. The mapping lesson assumes known positions and headings and builds only the map, so it does not run a complete SLAM system.",
    ],
  },
  mcl: {
    short: "MCL",
    full: "Monte Carlo Localization",
    meaning: [
      "既知の地図の中で「ここにいるかもしれない」という位置と向きの候補を、多数の粒子で表す自己位置推定の方法です。移動や、地図と距離の観測との照合によって候補の分布を更新します。",
      "A localization method that represents possible positions and headings within a known map as many particles. Movement and comparisons between observations and the map update the distribution of these candidates.",
    ],
  },
  amcl: {
    short: "AMCL",
    full: "Adaptive Monte Carlo Localization",
    meaning: [
      "既知の地図で位置と向きを推定する、粒子フィルタに基づく方法です。Nav2のAMCLは推定の分布に応じて粒子数を適応的に調整します。この教材は粒子数を固定した簡略なMCLで、AMCLそのものではありません。",
      "Particle-filter localization of position and heading in a known map. Nav2's AMCL adapts the particle count to the estimated distribution. This lesson uses a fixed-count simplified MCL filter, not AMCL itself.",
    ],
  },
  nav2: {
    short: "Nav2",
    full: "Navigation2",
    meaning: [
      "ROS 2でロボットを目的地まで移動させるためのプロジェクトです。この教材は、通る経路を決める計画と、その経路に沿って動く制御を簡略化して再現しています。",
      "A ROS 2 project for moving robots to destinations. This lesson simplifies planning a route and controlling motion to follow that route.",
    ],
  },
  astar: {
    short: "A*",
    full: "A-star search",
    meaning: [
      "ここまで進むための費用と、目標までに残る費用の見積もりを合わせ、経路を探す方法です。費用（コスト）は、移動距離などの数値で表します。",
      "A way to search for a path using the cost so far plus an estimate of the remaining cost. Cost is a number, such as travel distance.",
    ],
  },
  pixel: {
    short: "Pixel",
    full: "Picture element",
    meaning: [
      "デジタル画像を構成する小さな要素で、日本語では画素と呼びます。pixelという名前はpicture elementに由来します。この教材の画像は横220×縦160、35,200個の画素からなり、拡大すると色のマスとして見えます。この拡大表示は、元の画像にない細部を新たに増やすものではありません。",
      "A small element of a digital image; the name comes from picture element. The lesson's image is 220 pixels wide and 160 high, or 35,200 pixels. Magnifying them reveals coloured cells without adding detail that was absent from the original.",
    ],
  },
  rgb: {
    short: "RGB",
    full: "Red, Green, Blue",
    meaning: [
      "赤・緑・青の光を組み合わせて色を表す方法で、絵の具を混ぜる場合とは異なります。この教材では各成分を0から255で表し、すべて0なら黒、255なら白、赤255・緑255・青0なら黄色です。各成分8ビット、色の情報は3成分合わせて24ビットです。",
      "Representing colour by combining red, green and blue light, which differs from mixing paints. Each component here ranges from 0 to 255: all zero is black, all 255 is white, and red 255, green 255, blue 0 is yellow. Each component uses 8 bits, or 24 bits in total for the three colour components.",
    ],
  },
  grayscale: {
    short: "Grayscale",
    full: "Grayscale",
    meaning: [
      "各画素を、明るさを表す1つの値で表現した画像です。白と黒の2色だけでなく、その間の灰色の濃淡も使います。この教材では0が黒、255が白です。色の違いは失われるため、違う色が同じ灰色になることもあります。",
      "An image represented by one brightness value per pixel. It includes intermediate shades of grey, not just black and white. Here 0 is black and 255 is white. Colour differences are discarded, so different colours can become the same grey.",
    ],
  },
  gaussian: {
    short: "Gaussian smoothing",
    full: "Gaussian smoothing",
    meaning: [
      "近くの画素の値を、近いほど大きな重みで平均し、画像をなめらかにする処理です。細かなノイズを抑えられますが、細い線や境目もぼけます。sigma（シグマ）は平均に使う重みの広がりを表します。",
      "Smoothing an image by averaging nearby pixel values, giving more weight to closer pixels. It can suppress fine noise but also blurs thin lines and boundaries. Sigma describes the spread of the averaging weights.",
    ],
  },
  opencv: {
    short: "OpenCV",
    full: "Open Source Computer Vision Library",
    meaning: [
      "画像を加工したり、画像から情報を取り出したりする処理の部品集（ライブラリ）です。この教材は代表的な処理をJavaScriptで簡略化して再現しています。",
      "A library of reusable operations for processing images and extracting information from them. This lesson uses simplified JavaScript versions of representative operations.",
    ],
  },
  nms: {
    short: "NMS",
    full: "Non-Maximum Suppression",
    meaning: [
      "近くの候補を比べ、強い反応を残してそれ以外を抑える処理です。Cannyの輪郭抽出では、明るさが変化する方向で反応が極大の点を残し、線を細くします。この教材の簡易Cannyでは、この処理を省略しています。",
      "Comparing nearby candidates and keeping strong responses while suppressing the rest. In Canny edge detection, it keeps local peaks along the brightness-gradient direction to thin the edges. This lesson's simplified Canny omits that step.",
    ],
  },
  f1: {
    short: "F1",
    full: "F1 score",
    meaning: [
      "「見つけた輪郭がどれだけ正しいか」と「正解の輪郭をどれだけ拾えたか」を合わせた点数です。前者を適合率、後者を再現率と呼び、その調和平均がF1です。どちらか一方だけ高くても、F1は高くなりません。",
      "A score combining how many detected edges are correct (precision) and how many reference edges were found (recall). F1 is their harmonic mean; a high value needs both to be high.",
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
      "条件と行動のブロックを、枝分かれする木構造につないだ仕組みです。各処理が返す実行中・成功・失敗を使って、次に実行する処理を決めます。この教材では直進か迂回かを選び、条件の成立と移動の完了を区別します。",
      "A tree of condition and action blocks whose running, success and failure statuses determine what executes next. Here you choose straight motion or a detour and distinguish a true condition from completed movement.",
    ],
  },
  fallback: {
    short: "Fallback",
    full: "Fallback",
    meaning: [
      "下につながる処理（子ノード）を順に試し、失敗したら次を試します。成功なら成功を返し、実行中なら後の処理へ進まず待ちます。すべて失敗すると失敗を返します。",
      "Tries the connected child tasks in order, moving to the next after failure. It returns success when one succeeds and waits when one is running; later tasks do not start. It fails if all children fail.",
    ],
  },
  sequence: {
    short: "Sequence",
    full: "Sequence",
    meaning: [
      "下につながる処理（子ノード）を順に実行し、成功したら次へ進みます。実行中なら待ち、失敗したらそこで止めて失敗を返します。すべて成功すると成功を返します。",
      "Runs the connected child tasks in order, advancing after success. It waits while one is running, stops and returns failure if one fails, and succeeds when all succeed.",
    ],
  },
  fk: {
    short: "FK",
    full: "Forward Kinematics",
    meaning: [
      "関節の角度などから、アームの手先がどこを向き、どこに来るかを求める順運動学です。この教材では肩と肘の角度を変えて確かめます。",
      "Forward kinematics finds where an arm's end effector is and how it is oriented from its joint values. Here you change the shoulder and elbow angles to observe this relationship.",
    ],
  },
  ik: {
    short: "IK",
    full: "Inverse Kinematics",
    meaning: [
      "「手先をここへ動かしたい」という目標から、必要な関節の角度などを求める逆運動学です。同じ目標へ届く姿勢が複数ある場合や、届く姿勢がない場合もあります。",
      "Inverse kinematics works back from a desired end-effector position and orientation to the joint values needed. There may be several arm configurations that reach a target, or none.",
    ],
  },
  il: {
    short: "IL",
    full: "Imitation Learning",
    meaning: [
      "お手本のデータから行動を学ぶ模倣学習です。この教材では「そのときの状況」と「選んだ操作」を組にして記録し、学習に使います。",
      "Learning behavior from demonstrations. Here each record pairs the situation at that moment with the action chosen, and those pairs are used for training.",
    ],
  },
  bc: {
    short: "BC",
    full: "Behavioral Cloning",
    meaning: [
      "お手本の「状況と操作」の組を使い、状況に合う操作を予測するよう学ぶ方法です。記録した操作を順番に再生するのではなく、その時点の状況を見て操作を出します。",
      "Learning to predict an action from demonstration pairs of situations and actions. The learned model uses the current situation to produce an action, rather than replaying a recorded sequence.",
    ],
  },
  rl: {
    short: "RL",
    full: "Reinforcement Learning",
    meaning: [
      "動作を試し、その結果として受け取る報酬を手掛かりに行動を学ぶ強化学習です。報酬は結果の評価を数値で表したもので、何に点を付けるかが学ぶ行動に影響します。",
      "Learning behavior by trying actions and receiving rewards for their results. A reward is numerical feedback; what receives a reward influences the behavior learned.",
    ],
  },
  qlearning: {
    short: "Q-learning",
    full: "Q-learning",
    meaning: [
      "ある状況で行動し、その後も最善の行動を選んだ場合の報酬を見積もる方法です。この教材では将来の報酬ほど重みを小さくし、今回の報酬と次の位置で最も高いQ値を使って表を更新します。",
      "Learning the expected return from taking an action and then acting optimally. Here future rewards receive smaller weights, and table updates use the current reward and the highest Q value at the next position.",
    ],
  },
  vla: {
    short: "VLA",
    full: "Vision-Language-Action",
    meaning: [
      "画像と言葉による指示を受け取り、動作を出すモデルの構成です。この教材では簡略な画像と赤・青の2種類の指示を使います。学習は事前に済んでおり、自由な文章に対応するモデルではありません。",
      "A model structure that receives images and language instructions and produces actions. This lesson uses simplified images and two instruction codes, red or blue. It is pretrained and does not handle unrestricted text.",
    ],
  },
  worldmodel: {
    short: "World model",
    full: "World model",
    meaning: [
      "周囲の状態がどう変わるかを表す内部モデルです。この教材では、箱の位置や速度、押す力から、その後の位置や速度を予測するよう事前に学習したモデルを使います。",
      "An internal model of how the surroundings change. Here a pretrained model predicts a box's later position and velocity from its current position, velocity and the applied force.",
    ],
  },
};

export function getGlossaryTerm(id: string, lang: "ja" | "en"): GlossaryTerm | undefined {
  const term = Object.hasOwn(terms, id) ? terms[id] : undefined;
  return (
    term && { short: term.short, full: term.full, meaning: term.meaning[lang === "ja" ? 0 : 1] }
  );
}
