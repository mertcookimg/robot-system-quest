// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Shared by the playable app and Guide; deliberately independent of runtimes. */
export interface LessonLearning {
  purpose: string;
  group: string;
  observe: string;
  question: string;
  answer: string;
  terms: string[];
  next?: { id: string; reason: string };
}

type Copy = [ja: string, en: string];
interface LessonSource {
  group: string;
  purpose: Copy;
  observe: Copy;
  question: Copy;
  answer: Copy;
  terms: string[];
  nextReason?: Copy;
}

const lessons: Record<string, LessonSource> = {
  pubsub_builder: {
    group: "communication",
    purpose: ["メッセージを送り、受け取る", "Send and receive messages"],
    observe: [
      "まずTopic名とMessage型が同じ端子どうしをつなぎ、流れるメッセージとロボットの動きを見ましょう。",
      "First connect endpoints with matching topic names and message types, then watch the messages and the robot's motion.",
    ],
    question: [
      "Topic名が同じなら、Message型が違っていてもつなげられるでしょうか？",
      "Can endpoints connect if their topic names match but message types differ?",
    ],
    answer: [
      "この教材ではTopic名とMessage型の両方が一致する必要があります。実際のROS 2ではQoS設定の互換性なども必要です。",
      "Both the topic name and message type must match here. Real ROS 2 communication also requires compatible QoS policies and other conditions.",
    ],
    terms: ["ros2", "pubsub", "qos"],
    nextReason: [
      "Topicへ配信する方式と、要求ごとに応答を受け取る方式を比べます。",
      "Compare publishing to a topic with receiving a response to each request.",
    ],
  },
  service_builder: {
    group: "communication",
    purpose: ["要求と応答を1往復させる", "Exchange a request and response"],
    observe: [
      "まず名前と型が一致するClientとServerをつなぎ、CALLを押します。接続だけでは送られなかった要求と、その応答を見ましょう。",
      "First connect a Client and Server with matching names and types, then press CALL. Watch the request and response; connecting alone did not send a request.",
    ],
    question: [
      "接続しただけで、要求は繰り返し送られるでしょうか？",
      "Does connecting alone repeatedly send requests?",
    ],
    answer: [
      "送られません。ClientがCALLで要求を送り、その要求に対してServerが応答します。",
      "No. The client sends a request with CALL, and the server responds to that request.",
    ],
    terms: ["ros2", "service"],
    nextReason: [
      "処理の途中経過も受け取れるActionへ進みます。",
      "Explore actions, which can also report progress during execution.",
    ],
  },
  action_builder: {
    group: "communication",
    purpose: ["処理の途中経過と結果を受け取る", "Receive progress and a final result"],
    observe: [
      "まず名前と型が一致するClientとServerをつなぎます。この教材では接続するとGoalが送られます。途中のFeedbackと完了時のResultを見分けましょう。",
      "First connect a Client and Server with matching names and types. This lesson then sends a Goal automatically. Distinguish progress Feedback from the final Result.",
    ],
    question: [
      "Feedbackを受け取ったら、処理は完了したと言えるでしょうか？",
      "Does receiving feedback mean the operation is complete?",
    ],
    answer: [
      "Feedbackは途中経過です。完了時のResultとは役割が異なります。Actionはキャンセル要求も扱えます。",
      "Feedback reports progress; it has a different role from the final result. Actions also support cancellation requests.",
    ],
    terms: ["ros2", "action"],
    nextReason: [
      "通信の種類を比べた後は、Nodeの設定値と動きの関係を試します。",
      "After comparing communication patterns, explore node settings and motion.",
    ],
  },
  param_tuner: {
    group: "communication",
    purpose: ["設定値で走り方を調整する", "Tune motion through settings"],
    observe: [
      "まずRUNで走り方を見てから、max_speed（速度上限）だけを変えます。同じ開始位置から走らせ、曲がる場所での動きを比べましょう。",
      "First press RUN to observe the motion, then change only max_speed, the speed limit. Run from the same start and compare motion at the turns.",
    ],
    question: [
      "速度の上限だけを上げれば、いつでも速くゴールできるでしょうか？",
      "Will increasing only the speed limit always lead to a faster finish?",
    ],
    answer: [
      "そうとは限りません。旋回や加速との組み合わせで経路から外れたり、衝突したりします。同じ条件で1つずつ変えて確かめましょう。",
      "Not necessarily. Turning and acceleration also matter; the robot may leave the path or collide. Compare one change at a time under the same conditions.",
    ],
    terms: ["ros2", "parameter"],
    nextReason: [
      "設定を調整する経験を使い、速度と時間から移動量を計算します。",
      "Use your experience with settings to calculate motion from speed and time.",
    ],
  },
  feedforward_controller: {
    group: "motion",
    purpose: ["速度と時間から移動量を決める", "Determine motion from speed and time"],
    observe: [
      "直進の時間を同じにしてlinearだけ変え、進む距離を比べましょう。",
      "Keep a straight block's duration fixed, change only linear, and compare distance travelled.",
    ],
    question: [
      "一定速度で同じ距離を進むとき、速度を2倍にしたら時間はどうなりますか？",
      "For constant speed over the same distance, how does time change when speed doubles?",
    ],
    answer: [
      "加減速や滑りを考えない一定速度のモデルでは、時間は半分です。距離＝速度×時間の関係を使います。",
      "In a constant-speed model without acceleration or slip, time halves: distance = speed × time.",
    ],
    terms: ["feedforward", "ros2"],
    nextReason: [
      "速度と時間の組み合わせを、壁を避ける走行に使います。",
      "Apply speed–time combinations to driving around walls.",
    ],
  },
  feedforward_mission: {
    group: "motion",
    purpose: ["時間で区切った指令で壁を避ける", "Navigate around walls using timed commands"],
    observe: [
      "まずRUNで曲がり始める位置を見ます。最初の直進ブロックの時間だけを変え、同じ開始位置から軌跡を比べましょう。",
      "First press RUN and watch where turning begins. Change only the first straight block's duration, then compare paths from the same start.",
    ],
    question: [
      "途中で進む距離が予定より短くなった場合、この方式は自動で補正するでしょうか？",
      "If a move falls short of the planned distance, does this method correct it automatically?",
    ],
    answer: [
      "この教材の時間ベースの指令は、移動結果を停止条件に使いません。実機で滑りなどが起きても、それだけでは距離を補正できません。",
      "These timed commands do not use the resulting motion as a stopping condition. On a real robot, this alone cannot correct distance errors such as those caused by slip.",
    ],
    terms: ["feedforward", "ros2"],
    nextReason: [
      "次は移動量の推定を読み、時間に頼らず動作を終える方法を試します。",
      "Next, use estimated displacement rather than elapsed time to end a motion.",
    ],
  },
  feedback_controller: {
    group: "motion",
    purpose: ["推定した移動量で動作を終える", "End motion using estimated displacement"],
    observe: [
      "同じ開始位置でdistanceを固定し、velocityを0より大きい範囲で変えて、距離と動作時間を比べましょう。",
      "From the same start, keep distance fixed and vary positive velocity; compare travelled distance and motion time.",
    ],
    question: [
      "障害物に阻まれず同じ距離を直進するとき、速度を上げると何が変わるでしょうか？",
      "When travelling the same straight distance without obstruction, what changes if you increase speed?",
    ],
    answer: [
      "推定移動量が目標に達すると停止するので、主に動作時間が短くなります。速度0では進みません。実機では推定誤差や停止までの移動も考慮が必要です。",
      "Motion ends when estimated displacement reaches the target, so mainly its duration decreases. At zero speed it cannot advance. Real robots also need to account for estimation error and stopping motion.",
    ],
    terms: ["feedback", "odometry"],
    nextReason: [
      "距離と角度による停止条件を、壁のあるコースで使います。",
      "Apply distance and angle stopping conditions on a course with walls.",
    ],
  },
  feedback_mission: {
    group: "motion",
    purpose: ["距離と角度を指定して壁を避ける", "Navigate around walls using distance and angle"],
    observe: [
      "まず最初の直進ブロックのdistance（距離）だけを変え、RUNで終わる位置を比べます。旋回の開始位置がどう変わるか見ましょう。",
      "First change only distance in the first straight block, then press RUN to compare where that motion ends. Watch how this changes where the turn starts.",
    ],
    question: [
      "移動量で停止できれば、障害物の位置も自動でわかるでしょうか？",
      "Does stopping by displacement also tell the robot where obstacles are?",
    ],
    answer: [
      "移動量を推定するだけでは障害物の位置はわかりません。この教材ではコースに合わせて動作を組み立てます。",
      "Estimated displacement alone does not locate obstacles. Here you assemble motions to suit the course.",
    ],
    terms: ["feedback", "odometry"],
    nextReason: [
      "次は周囲の距離を読み、その場で前進や旋回を選びます。",
      "Next, use surrounding range measurements to choose forward motion or turns.",
    ],
  },
  lidar_avoidance: {
    group: "motion",
    purpose: ["周囲の距離から進む向きを選ぶ", "Choose motion from surrounding distances"],
    observe: [
      "まずRUNで前方・左右の距離を見ます。threshold（切り替えの閾値）だけを変え、前進をやめる距離と、その後の旋回・停止を比べましょう。",
      "First press RUN and watch the front and side ranges. Change only threshold; compare where forward motion ends and whether the robot then turns or stops.",
    ],
    question: [
      "障害物を避けられれば、必ず目的地へ到着できるでしょうか？",
      "Does avoiding obstacles guarantee reaching the destination?",
    ],
    answer: [
      "必ずとは言えません。この方法は現在の距離に反応するため、袋小路や繰り返し動作に陥る場合があります。経路計画とは役割が異なります。",
      "No. Reacting to current ranges can lead to dead ends or repeated motion. It has a different role from path planning.",
    ],
    terms: ["lidar", "ros2"],
    nextReason: [
      "距離の観測を正しい場所へ表示するために、座標系の関係を確かめます。",
      "Explore coordinate-frame relationships needed to place range observations correctly.",
    ],
  },
  tf_puzzle: {
    group: "spatial",
    purpose: ["観測点を別の座標系で表す", "Express observations in another coordinate frame"],
    observe: [
      "まずyaw（向き）の設定だけを変え、壁に対するスキャン点のずれを見ましょう。変えているのは座標変換の設定で、センサーの実際の取り付け位置ではありません。",
      "First change only yaw, the orientation setting, and watch scan points shift relative to the walls. You are editing the coordinate transform, not moving the actual sensor mount.",
    ],
    question: [
      "距離の測定が正しくても、座標変換が違うと点は正しい場所に表示されますか？",
      "If range measurements are correct but the transform is wrong, are points displayed in the right place?",
    ],
    answer: [
      "正しく表示されません。距離だけでなく、センサーの位置と向きの関係も必要です。",
      "No. Correct placement needs the sensor's relative position and orientation as well as the ranges.",
    ],
    terms: ["tf2", "lidar"],
    nextReason: [
      "位置を対応付けた観測を重ねて、地図を作ります。",
      "Combine positioned observations to build a map.",
    ],
  },
  mapping_mission: {
    group: "spatial",
    purpose: ["観測を重ねて格子地図を作る", "Build a grid map from observations"],
    observe: [
      "WASDまたは矢印キーでロボットを動かし、まだ見ていない場所へ進みます。地図の未知のマスが、空き・障害物の観測で更新される様子を見ましょう。",
      "Use WASD or the arrow keys to move into an unexplored area. Watch unknown map cells update as free or occupied space is observed.",
    ],
    question: [
      "この教材では地図を作りながら、自己位置も推定しているでしょうか？",
      "Does this lesson estimate the robot's location while building its map?",
    ],
    answer: [
      "この教材では位置・姿勢を既知として地図だけを作ります。地図と自己位置を同時に推定するSLAM全体とは区別します。",
      "This lesson assumes known poses and constructs only the map. Distinguish this from full SLAM, which jointly estimates location and a map.",
    ],
    terms: ["lidar", "slam"],
    nextReason: [
      "今度は地図がわかっている状態から、ロボットの居場所を推定します。",
      "Next, start with a known map and estimate the robot's location.",
    ],
  },
  localization_mission: {
    group: "spatial",
    purpose: ["観測と地図から居場所を絞る", "Narrow down location using observations and a map"],
    observe: [
      "WASDまたは矢印キーで、★で示した特徴のある壁へ近づきます。2つの部屋に分かれた位置の候補（粒子）が、壁までの距離の観測でどう変わるか見ましょう。",
      "Use WASD or the arrow keys to approach the distinctive wall marked by ★. Watch how wall-range measurements change the location hypotheses (particles) spread across the two rooms.",
    ],
    question: [
      "粒子が1か所に集まったら、必ず正しい位置を推定できたと言えますか？",
      "Does a concentrated particle cloud always mean the estimated position is correct?",
    ],
    answer: [
      "必ずとは言えません。似た形の場所や観測の誤りで、違う候補へ集中する場合もあります。地図と観測の対応を確かめます。",
      "No. Similar-looking places or observation errors can concentrate particles at an incorrect hypothesis. Check agreement between map and observations.",
    ],
    terms: ["amcl", "mcl", "lidar", "slam"],
    nextReason: [
      "位置と地図の考え方を使い、目的地までの経路と走行を確かめます。",
      "Use the ideas of pose and map to explore planning and driving to a goal.",
    ],
  },
  navigation: {
    group: "behavior",
    purpose: ["目標までの経路と走行を確かめる", "Explore planning and motion to a goal"],
    observe: [
      "目標の位置と向きを指定し、計算された経路と実際の走行軌跡を区別して見ましょう。",
      "Set a goal position and heading; distinguish the planned path from the travelled trajectory.",
    ],
    question: [
      "経路を計算することと、その経路に沿って動くことは同じ処理でしょうか？",
      "Are calculating a path and moving along it the same operation?",
    ],
    answer: [
      "異なります。計画器が経路を求め、制御器が追従する速度指令を決めます。この教材は両者を簡略化しています。",
      "No. A planner finds a path; a controller chooses velocity commands to follow it. Both are simplified in this lesson.",
    ],
    terms: ["nav2", "astar", "odometry"],
    nextReason: [
      "次は条件の結果を使い、直進と迂回のどちらを実行するか組み立てます。",
      "Next, use condition results to choose between moving straight and taking a detour.",
    ],
  },
  behavior_tree: {
    group: "behavior",
    purpose: [
      "条件に応じて、直進と迂回を選ぶ",
      "Choose straight motion or a detour from a condition",
    ],
    observe: [
      "条件の返り値と、親ノードが次に選ぶ枝。同じ木で通路が空いている場合と、ふさがっている場合を確かめます。",
      "The condition's return status and the parent's next branch. Test the same tree with the passage open and blocked.",
    ],
    question: [
      "「通路が空いている？」がSUCCESSを返したら、ゴールに着いたと言えるでしょうか？",
      "If “Is the passage open?” returns SUCCESS, has the robot reached the goal?",
    ],
    answer: [
      "いいえ。条件のSUCCESSは「条件が成立した」という意味です。移動は別の行動です。Fallbackは子のSUCCESSで後続へ進まずに成功を返すので、木全体がSUCCESSでも到着したとは限りません。",
      "No. A condition's SUCCESS means the condition is true; movement is a separate action. A Fallback returns SUCCESS without trying later children after a child succeeds, so tree success does not necessarily mean arrival.",
    ],
    terms: ["bt", "fallback", "sequence"],
    nextReason: [
      "ここからは画像を扱い、観測から必要な情報を取り出す方法を学びます。",
      "Next, turn to images and explore extracting useful information from observations.",
    ],
  },
  image_processing: {
    group: "vision",
    purpose: ["ノイズを減らし、輪郭を取り出す", "Reduce noise and extract edges"],
    observe: [
      "まずRUNで抽出した輪郭とお手本を見比べます。ぼかしのsigmaだけを変え、残るノイズ・失われる輪郭・F1スコアの変化を見ましょう。",
      "First press RUN and compare the extracted edges with the reference. Change only the blur's sigma; watch remaining noise, missing edges and the F1 score.",
    ],
    question: [
      "ぼかしを強めれば、輪郭の抽出はいつでも良くなるでしょうか？",
      "Does stronger blur always improve edge extraction?",
    ],
    answer: [
      "ノイズは減っても、細かい輪郭も失われる場合があります。正解との一致を見ながら調整します。簡易Cannyでは非最大値抑制を省略しています。",
      "Blur can reduce noise but also remove fine edges. Compare with reference edges when tuning. This simplified Canny omits non-maximum suppression.",
    ],
    terms: ["opencv", "nms", "f1"],
    nextReason: [
      "同じ画像処理を、視点が変わる走行中の画像で試します。",
      "Apply the same operations to images whose viewpoint changes while driving.",
    ],
  },
  edge_detection: {
    group: "vision",
    purpose: ["視点と設定を変えて輪郭を比べる", "Compare edges across viewpoints and settings"],
    observe: [
      "設定を固定して位置や向きを変え、入力画像と輪郭画像の変化を比べましょう。",
      "Keep processing settings fixed, change position or heading, and compare input and edge images.",
    ],
    question: [
      "設定が同じでも、見る向きや距離が変わると輪郭は変わるでしょうか？",
      "With identical settings, can viewing angle and distance change the edges?",
    ],
    answer: [
      "変わります。視点によって画像内の形・大きさ・見える範囲が変わるためです。設定の影響と視点の影響を分けて確かめましょう。",
      "Yes. Viewpoint changes image shapes, sizes and visibility. Check viewpoint effects separately from setting effects.",
    ],
    terms: ["opencv", "nms"],
    nextReason: [
      "輪郭を取り出す処理と、物体の種類・領域を出力する検出を比べます。",
      "Compare extracting edges with detecting object classes and regions.",
    ],
  },
  object_detection: {
    group: "vision",
    purpose: [
      "信頼度の閾値で検出結果を比べる",
      "Compare detections at different confidence thresholds",
    ],
    observe: [
      "視点とmodelを固定し、thresholdだけを変えて残る検出枠を比べます。模擬の検出結果は毎回揺らぐため、1回の増減だけで判断せず何度か見ましょう。",
      "Keep the viewpoint and model fixed; change only threshold and compare retained boxes. Simulated detections vary between evaluations, so compare several results rather than a single increase or decrease.",
    ],
    question: [
      "信頼度の閾値を上げれば、物体をより多く見つけられるでしょうか？",
      "Does a higher confidence threshold find more objects?",
    ],
    answer: [
      "同じ出力に対しては、残る検出が減るか同じになります。誤検出を除けても、正しい検出を落とす場合があります。ここでは検出器の出力を模擬しています。",
      "For the same outputs, a higher threshold retains fewer or the same detections. It may reject false detections and also correct ones. Detector outputs here are simulated.",
    ],
    terms: ["confidence", "ros2"],
    nextReason: [
      "ここからはアームを扱い、関節角と手先の位置の関係を調べます。",
      "Next, explore an arm and the relationship between joint angles and end-effector position.",
    ],
  },
  joint_teleop: {
    group: "action",
    purpose: [
      "関節を動かして手先の位置を変える",
      "Move joints to change the end-effector position",
    ],
    observe: [
      "まず肩の角度だけを変え、肘と手先も動く様子を見ます。次に肘だけを動かし、動くリンクの違いを比べましょう。",
      "First change only the shoulder angle and watch the elbow and end effector move too. Then move only the elbow and compare which links move.",
    ],
    question: [
      "根元の関節を動かすと、その先のリンクはどうなるでしょうか？",
      "What happens to downstream links when you move a joint near the base?",
    ],
    answer: [
      "その関節より先のリンクと手先の位置・向きが変わります。関節角から手先を求めるのが順運動学です。",
      "The positions and orientations of downstream links and the end effector change. Computing the end effector from joint values is forward kinematics.",
    ],
    terms: ["fk", "ros2"],
    nextReason: [
      "今度は手先の目標から、必要な関節角を求めます。",
      "Next, work back from an end-effector target to the required joint values.",
    ],
  },
  ik_reach: {
    group: "action",
    purpose: ["手先の目標から関節角を求める", "Find joint values for an end-effector target"],
    observe: [
      "目標位置を動かし、関節角の変化と届く範囲を確認しましょう。",
      "Move the target; observe changing joint angles and the reachable region.",
    ],
    question: [
      "目標位置を指定すれば、必ずそこへ届く関節角が見つかるでしょうか？",
      "Does every target position have a reachable set of joint angles?",
    ],
    answer: [
      "見つかるとは限りません。リンクの長さや関節の制約で届かない位置があり、届く位置でも複数の解がある場合があります。",
      "No. Link lengths and joint constraints limit reachability; a reachable target may also have multiple solutions.",
    ],
    terms: ["ik", "fk"],
    nextReason: [
      "手先の移動とつかむ操作を組み合わせ、物体を運びます。",
      "Combine end-effector motion with grasping to move an object.",
    ],
  },
  pick_place: {
    group: "action",
    purpose: ["つかんで運び、目的の場所で放す", "Grasp, transport and release an object"],
    observe: [
      "手先と物体の位置関係を見ながら、つかむ・移動する・放す順序を確かめましょう。",
      "Watch the end effector relative to the object as you grasp, move and release.",
    ],
    question: [
      "物体の場所に手先が届けば、運搬は完了でしょうか？",
      "Is reaching the object sufficient to complete transport?",
    ],
    answer: [
      "到達に加えて、つかむ操作、運搬先への移動、適切な場所での解放が必要です。この教材で表す把持は簡略化されています。",
      "You also need to grasp, move to the destination and release at the right place. Grasping is simplified in this lesson.",
    ],
    terms: ["ik", "ros2"],
    nextReason: [
      "ここからは動作を直接指定する経験を使い、お手本から行動を学ぶ方法を試します。",
      "Next, use your experience specifying actions to explore learning from demonstrations.",
    ],
  },
  imitation_learning: {
    group: "learning",
    purpose: ["お手本から学んだ行動を確かめる", "Evaluate behavior learned from demonstrations"],
    observe: [
      "まず自分の操作を記録して学習し、学習前後を同じ3条件で走らせます。記録した操作への適合と、実際の走行の変化を分けて見ましょう。",
      "First record your driving and train a model, then compare before and after training under the same three conditions. Distinguish fitting the recorded actions from changes in actual driving.",
    ],
    question: [
      "お手本との操作のずれが小さくなれば、どのコースでも成功しますか？",
      "Does lower action error on demonstrations guarantee success on every course?",
    ],
    answer: [
      "保証されません。学習記録への適合と、走行での成功は別です。違うコースや開始条件でも動きを確かめる必要があります。",
      "No. Fitting demonstration records differs from succeeding during a rollout. Check behavior on other courses and starting conditions.",
    ],
    terms: ["il", "bc"],
    nextReason: [
      "お手本の操作から学ぶ方法と、報酬から学ぶ方法を比べます。",
      "Compare learning demonstrated actions with learning from rewards.",
    ],
  },
  reinforcement_learning: {
    group: "learning",
    purpose: ["報酬から学んだ行動を確かめる", "Evaluate behavior learned from rewards"],
    observe: [
      "学習前後を同じ開始位置で比べ、報酬の合計とゴールへの到達を分けて見ましょう。",
      "Compare before and after training from identical starts, distinguishing total reward from goal reaching.",
    ],
    question: [
      "報酬の合計が高ければ、必ず意図した行動を学んだと言えますか？",
      "Does a higher total reward always mean the intended behavior was learned?",
    ],
    answer: [
      "報酬の設計によっては一致しません。報酬値だけでなく、実際の軌跡とゴールへの到達を確認します。",
      "Not necessarily; it depends on reward design. Inspect trajectories and goal reaching as well as reward values.",
    ],
    terms: ["rl", "qlearning"],
    nextReason: [
      "次は画像と言葉を入力にして動作を出す、学習済みモデルを観察します。",
      "Next, observe a pretrained model producing actions from images and language input.",
    ],
  },
  vla_lab: {
    group: "learning",
    purpose: ["画像と指示による動きの違いを比べる", "Compare motion from images and instructions"],
    observe: [
      "同じ場面で赤・青の指示を変え、同じ指示で箱の配置を変えて動きを比べましょう。",
      "Switch red/blue instructions in the same scene, then change box layout while keeping the instruction fixed.",
    ],
    question: [
      "この教材で何度も実行すれば、その場でモデルが学び直すでしょうか？",
      "Does repeatedly running this lesson retrain the model?",
    ],
    answer: [
      "学び直しません。合成したお手本から事前学習した重みを固定して使います。入力は画像と2種類の指示コードで、自由な文章を理解するモデルではありません。",
      "No. It uses frozen weights pretrained on synthetic demonstrations. Inputs are images and two instruction codes, not unrestricted natural-language understanding.",
    ],
    terms: ["vla", "il"],
    nextReason: [
      "動作を直接出すモデルに続き、動かした後の状態を予測するモデルを試します。",
      "After a model that outputs actions, explore one that predicts future states.",
    ],
  },
  world_model: {
    group: "learning",
    purpose: ["動かす前の予測と結果を比べる", "Compare predictions with resulting motion"],
    observe: [
      "まず「予想を見る」で、各候補の2秒後の予測位置を見ます。実行した候補について、予測と2秒後のシミュレーション結果を同じ表で比べましょう。",
      "First select “See predictions” to inspect each candidate's predicted position at two seconds. For the executed candidate, compare its prediction and simulated result at two seconds in the same table.",
    ],
    question: [
      "未来を予測するモデルと、どの動作を選ぶか決める計画器は同じ役割でしょうか？",
      "Do a model predicting the future and a planner choosing actions have the same role?",
    ],
    answer: [
      "役割は異なります。学習済みモデルは各候補の未来を予測し、計画器は予測位置と目標の距離で候補を選びます。結果との比較は2秒時点で、停止位置ではありません。",
      "No. The pretrained model predicts each candidate's future; the planner selects using predicted distance to the goal. Results are compared at two seconds, not at rest.",
    ],
    terms: ["worldmodel"],
  },
};

export const lessonLearningIds = Object.keys(lessons);

const groups: Record<string, Copy> = {
  communication: ["通信と設定のしくみを知る", "Understand communication and settings"],
  motion: ["移動を組み立て、制御する", "Build and control motion"],
  spatial: [
    "座標系・地図・自己位置を理解する",
    "Understand coordinate frames, maps and localization",
  ],
  behavior: ["経路と行動の選び方を学ぶ", "Explore path planning and action selection"],
  vision: ["画像から情報を取り出す", "Extract information from images"],
  action: ["関節と手先の動きを調べる", "Explore joints and end-effector motion"],
  learning: ["データから行動や予測を学ぶ", "Learn behavior and predictions from data"],
};

export function lessonGroupLabel(group: string, lang: "ja" | "en"): string {
  return groups[group]?.[lang === "ja" ? 0 : 1] ?? group;
}

export function getLessonLearning(id: string, lang: "ja" | "en"): LessonLearning | undefined {
  const source = Object.hasOwn(lessons, id) ? lessons[id] : undefined;
  if (!source) return undefined;
  const i = lang === "ja" ? 0 : 1;
  const nextId = lessonLearningIds[lessonLearningIds.indexOf(id) + 1];
  return {
    purpose: source.purpose[i],
    group: source.group,
    observe: source.observe[i],
    question: source.question[i],
    answer: source.answer[i],
    terms: [...source.terms],
    next: nextId && source.nextReason ? { id: nextId, reason: source.nextReason[i] } : undefined,
  };
}
