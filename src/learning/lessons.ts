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
  introTerms?: string[];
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
  introTerms?: string[];
  nextReason?: Copy;
}

const lessons: Record<string, LessonSource> = {
  pubsub_builder: {
    group: "communication",
    purpose: [
      "速度を送り続けてロボットを動かす",
      "Drive the robot with a stream of speed commands",
    ],
    observe: [
      "左右の青い丸をつなぎます。線を流れる点1つが速度の指令1件です。ゴールで速度が0になるところまで見ましょう。",
      "Connect the blue circles. Each moving dot is one speed command. Watch the speed drop to zero at the goal.",
    ],
    question: [
      "ロボットはゴールでどうして止まったのでしょうか？",
      "Why did the robot stop at the goal?",
    ],
    answer: [
      "教材のプログラムは0.5秒に1回（2 Hz）、/cmd_vel に速度の指令を送ります。0.8 m/sの指令が15回届いた後、0 m/sの指令が届いて止まります。",
      "The lesson sends a command on /cmd_vel every 0.5 seconds (2 Hz). The robot receives 15 commands at 0.8 m/s, then one at 0 m/s to stop.",
    ],
    terms: ["ros2", "pubsub", "topic", "message_type"],
    nextReason: [
      "Topicで速度を送り続けると、ロボットが進みました。次はServiceで、ゴールまであと何mか聞いてみましょう。",
      "The robot moved as you sent speed commands on a topic. Next, ask how far it is from the goal using a service.",
    ],
  },
  service_builder: {
    group: "communication",
    purpose: ["距離を聞く側と答える側を体験する", "Try both sides of a distance request"],
    observe: [
      "青い線の下にある黄色の丸をつなぎ、「距離を聞く」を押します。返事の向きを確かめるため、初回だけ自分で「答えを返す」を押します。",
      "Connect the yellow circles below the blue line. Press “Ask distance”. The first time, press “Send reply” yourself to see which way the reply travels.",
    ],
    question: [
      "半分進んだら、待っているだけで新しい返事が届くでしょうか？",
      "After moving halfway, will you get a new reply just by waiting?",
    ],
    answer: [
      "6.0 mの返事で最初のやりとりは完了です。3秒待っても返事は1つのままです。「もう一度聞く」と、今度は自動で3.0 mと返ってきます。",
      "The 6.0 m reply completed the first call. After 3 seconds you still have one reply. Press “Ask again” and the server automatically replies with 3.0 m.",
    ],
    terms: ["node", "service", "client", "server", "topic"],
    introTerms: ["node", "service"],
    nextReason: [
      "距離を見続けたいだけなら、距離を配信するTopicも使えます。次はActionでゴールまでの移動を任せ、途中経過と結果を受け取ります。",
      "To monitor distance, you could subscribe to a topic that publishes it. Next, use an action to ask the robot to drive to the goal and report its progress and result.",
    ],
  },
  action_builder: {
    group: "communication",
    purpose: ["ゴールまでの移動をロボットに任せる", "Ask the robot to drive to the goal"],
    observe: [
      "左右の丸いポートをつなぎ、「移動を頼む」を1回押します。走行中に何度も届く残りの距離と、到着時の結果を見比べましょう。",
      "Connect the round ports and press “Send Goal” once. Compare the distance updates during the move with the result at the end.",
    ],
    question: [
      "Feedbackを受け取ったら、処理は完了したと言えるでしょうか？",
      "Does receiving feedback mean the operation is complete?",
    ],
    answer: [
      "いいえ。移動の依頼（Goal）が受理されると、ロボットが走り始めます。残りの距離は途中経過（Feedback）です。到着したら結果（Result）と成功の表示を確認します。",
      "No. The robot starts moving once the server accepts the Goal. Feedback reports the remaining distance. At the destination, look for the Result and the success status.",
    ],
    terms: ["action", "client", "server"],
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
    terms: ["node", "parameter"],
    nextReason: [
      "設定を調整する経験を使い、速度と時間から移動量を計算します。",
      "Use your experience with settings to calculate motion from speed and time.",
    ],
  },
  feedforward_controller: {
    group: "motion",
    purpose: ["速度と時間から移動量を決める", "Determine motion from speed and time"],
    observe: [
      "直進の時間（duration）を同じにして、速度（linear）だけを変えます。「距離＝速度×時間」で予想し、実際に進む距離と比べましょう。",
      "Keep the straight block's time (duration) fixed and change only its speed (linear). Predict the distance using distance = speed × time, then compare with the motion.",
    ],
    question: [
      "一定速度で同じ距離を進むとき、速度を2倍にしたら時間はどうなりますか？",
      "For constant speed over the same distance, how does time change when speed doubles?",
    ],
    answer: [
      "加減速や滑りを考えない一定速度のモデルでは、時間は半分です。「距離＝速度×時間」を使います。たとえば0.5 m/sで2秒、または1 m/sで1秒進むと、どちらも1 mです。m/sは1秒あたりに進むメートル数です。",
      "In a constant-speed model without acceleration or slip, time halves: distance = speed × time. For example, 0.5 m/s for 2 seconds and 1 m/s for 1 second both give 1 metre. m/s means metres travelled per second.",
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
      "まずRUNで曲がり始める位置を見ます。最初の直進ブロックの時間（duration）だけを変え、同じ開始位置から通った道筋を比べましょう。",
      "First press RUN and watch where turning begins. Change only the first straight block's time (duration), then compare the paths travelled from the same start.",
    ],
    question: [
      "途中で進む距離が予定より短くなった場合、この方式は自動で補正するでしょうか？",
      "If a move falls short of the planned distance, does this method correct it automatically?",
    ],
    answer: [
      "自動では補正しません。決めた時間が来たら次へ進むため、実際に進んだ距離を確認していないからです。実機で車輪が滑るなどして距離がずれても、この方法だけでは修正できません。",
      "No. The command ends when its set time expires, without checking the distance actually travelled. On real robots, this alone cannot correct distance errors such as those caused by wheel slip.",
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
      "同じ開始位置で目標距離（distance）を固定し、速度（velocity）を0より大きい範囲で変えます。止まるまでの距離と時間を比べましょう。",
      "From the same start, keep the target distance fixed and vary positive velocity (speed). Compare the distance travelled and time taken before stopping.",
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
      "まずRUNで前方・左右の距離を見ます。threshold（動作を切り替える境目の距離。閾値）だけを変え、どこで前進をやめ、曲がるか止まるかを比べましょう。",
      "First press RUN and watch the front and side distances. Change only threshold, the distance boundary for changing action. Compare where forward motion ends and whether the robot turns or stops.",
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
      "まずyaw（向き）の設定だけを変え、測った点と壁のずれを見ましょう。点の位置を表す基準の関係（座標変換）を調整しており、センサーの実際の取り付け位置は変わりません。",
      "First change only yaw, the orientation setting, and watch measured points shift relative to the walls. You are changing the relationship between position references (a coordinate transform); the actual sensor mount stays fixed.",
    ],
    question: [
      "距離の測定が正しくても、座標変換が違うと点は正しい場所に表示されますか？",
      "If range measurements are correct but the transform is wrong, are points displayed in the right place?",
    ],
    answer: [
      "正しく表示されません。同じ距離の点でも、どこからどの向きに測ったかで位置が変わるためです。センサーとロボットの位置・向きの関係も必要です。",
      "No. A point at the same measured distance can be in different places depending on where the measurement starts and which direction it faces. The sensor's position and orientation relative to the robot are also needed.",
    ],
    terms: ["tf2", "lidar"],
    nextReason: [
      "位置を対応付けた観測を重ねて、地図を作ります。",
      "Combine positioned observations to build a map.",
    ],
  },
  mapping_mission: {
    group: "spatial",
    purpose: ["観測を重ねてマス目の地図を作る", "Build a grid map from observations"],
    observe: [
      "WASDまたは矢印キーでロボットを動かし、まだ見ていない場所へ進みます。地図の未知のマスが、空き・障害物の観測で更新される様子を見ましょう。",
      "Use WASD or the arrow keys to move into an unexplored area. Watch unknown map cells update as free or occupied space is observed.",
    ],
    question: [
      "この教材では地図を作りながら、自己位置も推定しているでしょうか？",
      "Does this lesson estimate the robot's location while building its map?",
    ],
    answer: [
      "この教材では、ロボットの位置と向きは分かっているものとして地図だけを作ります。自分の居場所も同時に見積もるSLAM全体は実行していません。",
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
      "必ずとは言えません。似た形の部屋や測定のずれによって、間違った場所に候補が集まることもあります。地図の壁と、実際に観測した壁の位置関係が合うかも確かめます。",
      "No. Similar-looking rooms or measurement errors can concentrate candidates in the wrong place. Also check whether the mapped walls agree with the walls observed by the robot.",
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
      "目標の位置と向きを指定します。計算された予定の道筋（経路）と、実際に通った道筋（軌跡）を見比べましょう。",
      "Set a goal position and heading. Compare the planned path with the trace of the robot's actual movement.",
    ],
    question: [
      "経路を計算することと、その経路に沿って動くことは同じ処理でしょうか？",
      "Are calculating a path and moving along it the same operation?",
    ],
    answer: [
      "異なります。計画器は「どの道を通るか」を求め、制御器は「その道に沿うには、どの速さで進み、曲がるか」を決めます。この教材は両方を簡略化して再現しています。",
      "No. A planner finds which route to take; a controller chooses how fast to move and turn to follow it. Both are simplified in this lesson.",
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
      "同じ木を、通路が空いている場合と、ふさがっている場合で動かします。「通路が空いている？」の判定結果と、その後に実行される枝を見ましょう。",
      "Run the same tree with the passage open and blocked. Watch the result of “Is the passage open?” and which branch executes next.",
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
    purpose: [
      "画像のマスと色のしくみを知り、ざらつきを減らす",
      "Explore how cells and colours form an image, then reduce graininess",
    ],
    observe: [
      "カップとレモンの境目を拡大し、色のマスを見つけましょう。次に赤・緑・青で色をつくり、白黒の画像と比べます。ノイズ低減では、背景のざらつきと布の細い模様に注目します。",
      "Magnify the cup–lemon boundary to find coloured cells. Then make colours with red, green and blue, and compare a grayscale image. For noise reduction, watch the background's speckles and the cloth's fine pattern.",
    ],
    question: [
      "ざらつきを減らすために強くぼかすと、細い線はどうなるでしょうか？",
      "What happens to fine lines when you use stronger blur to reduce graininess?",
    ],
    answer: [
      "ざらつきが目立たなくなる一方、細い線や物の境目もぼやけます。近くの画素の値を混ぜる処理は、ノイズだけを選んで消すわけではありません。処理前後の同じ場所を比べましょう。",
      "Graininess becomes less noticeable, but fine lines and object boundaries also become blurred. Combining nearby pixel values does not selectively remove only noise. Compare the same area before and after processing.",
    ],
    terms: ["pixel", "rgb", "grayscale", "gaussian"],
    introTerms: [],
    nextReason: [
      "次は、明るさが大きく変わる場所（エッジ）を取り出し、どの境目が残るかを比べます。",
      "Next, extract edges where image brightness changes sharply.",
    ],
  },
  edge_detection: {
    group: "vision",
    purpose: [
      "明るさの変化から、画像の境目を取り出す",
      "Find image edges from changes in brightness",
    ],
    observe: [
      "調整するときは「画像を固定して比べる」で同じ画像を使い、「細かな変化も拾う」と「検出を絞る」を比べましょう。次に、L15で試したなめらかにする強さだけを変えてみます。",
      "When adjusting settings, choose Freeze image to compare. Compare Pick up fine changes with Narrow detection on the same image. Then change only the smoothing strength you explored in L15.",
    ],
    question: [
      "検出を絞ると、必要な線だけが残るでしょうか？",
      "Does narrowing detection leave only the edges you need?",
    ],
    answer: [
      "そうとは限りません。明るさの変化が弱い線を除くと、ざらつきの反応が減る一方、残したい物の境目も消えることがあります。処理は線の意味を判断していません。同じ画像で設定を比べてから、見る向きや距離を変えて確かめましょう。",
      "Not necessarily. Rejecting weaker brightness changes can reduce responses to noise, but also remove object boundaries you want to keep. The processing does not understand what an edge means. Compare settings on one image before changing viewing angle or distance.",
    ],
    terms: ["opencv", "nms"],
    introTerms: [],
    nextReason: [
      "輪郭を取り出す処理と、物体の種類・領域を出力する検出を比べます。",
      "Compare extracting edges with detecting object classes and regions.",
    ],
  },
  object_detection: {
    group: "vision",
    purpose: [
      "物体の種類・位置・信頼度を読み、残す基準を比べる",
      "Read object classes, positions and confidence, then compare selection thresholds",
    ],
    observe: [
      "枠が位置、ラベルが種類、数値が信頼度スコアを表します。対象の近くで止まり、model（模擬検出器の設定）を変えずにthreshold（残すスコアの下限）だけを調整しましょう。正しい枠を残しながら、破線の誤検出を除けるか確かめます。",
      "Boxes show positions, labels show classes, and numbers are confidence scores. Stop near a target, keep model (the simulated detector setting) unchanged, and adjust only threshold, the minimum retained score. Try removing the dashed false box while keeping a real target.",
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
      "まず肩の角度だけを変え、肘と手先も動く様子を見ます。次に肘だけを動かし、関節の間の棒状の部分（リンク）のどこが動くかを比べましょう。",
      "First change only the shoulder angle and watch the elbow and end effector move too. Then move only the elbow and compare which rigid arm segments (links) move.",
    ],
    question: [
      "根元に近い肩の関節を動かすと、肘と手先はどうなるでしょうか？",
      "What happens to the elbow and end effector when you move the shoulder joint near the base?",
    ],
    answer: [
      "その関節につながる先の部分も一緒に動くため、肘や手先の位置・向きが変わります。関節の角度から手先の位置や向きを求める計算を、順運動学と呼びます。",
      "The connected parts farther along the arm move too, changing the elbow and end-effector positions and orientations. Computing the end-effector position and orientation from joint angles is called forward kinematics.",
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
      "見つかるとは限りません。アームの長さや関節の曲がる範囲によって、届かない位置があります。同じ位置に、違う関節の組み合わせで届く場合もあります。",
      "No. Arm lengths and how far joints can turn limit which positions are reachable. Different joint-angle combinations can sometimes reach the same target.",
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
      "まだ完了ではありません。つかむ、運ぶ、目的の場所で放す操作が必要です。物体をつかんで保持することを把持と呼び、この教材ではその動作を簡略化しています。",
      "Not yet. You also need to grasp the object, carry it and release it at the destination. Grasping means taking and holding an object; it is simplified in this lesson.",
    ],
    terms: ["ik", "ros2"],
    nextReason: [
      "ここからは動作を直接指定する経験を使い、お手本から行動を学ぶ方法を試します。",
      "Next, use your experience specifying actions to explore learning from demonstrations.",
    ],
  },
  imitation_learning: {
    group: "learning",
    purpose: ["自分の操作をロボットにまねさせる", "Teach a robot to imitate your driving"],
    observe: [
      "上下の操作を記録し、ロボットに学習させます。お手本との操作のずれは小さくなりましたか？ 次に、3つの条件で何回コースを走り切れたか確かめましょう。",
      "Record your up and down controls and train the robot. How closely does it match your steering? Then count successful runs across three test conditions.",
    ],
    question: [
      "お手本との操作のずれが小さくなれば、どのコースでも成功しますか？",
      "Does lower action error on demonstrations guarantee success on every course?",
    ],
    answer: [
      "保証されません。操作を少し間違えると、お手本では通らなかった場所へ進むことがあるためです。記録した操作との一致に加え、違うコースや開始条件でも走れるかを確かめる必要があります。",
      "No. A small action error can take the robot to a situation absent from the demonstrations. Check driving on other courses and starting conditions as well as the match to recorded actions.",
    ],
    terms: ["il", "bc"],
    nextReason: [
      "お手本の操作から学ぶ方法と、報酬から学ぶ方法を比べます。",
      "Compare learning demonstrated actions with learning from rewards.",
    ],
  },
  reinforcement_learning: {
    group: "learning",
    purpose: ["点数の付け方でロボットの動きが変わる", "See how rewards change the robot’s route"],
    observe: [
      "「学習する」のあとに「動きを見る」を押し、3つの出発点からゴールに着いた回数を比べます。★にボーナスを付けて学び直すと、どこへ向かうでしょうか？",
      "Select Learn, then Watch the robots. Compare goals reached from three starting points. Where will the robot go if you train again with a bonus for visiting the star?",
    ],
    question: [
      "報酬の合計が高ければ、必ず意図した行動を学んだと言えますか？",
      "Does a higher total reward always mean the intended behavior was learned?",
    ],
    answer: [
      "必ずとは言えません。点数を集める行動と、ゴールへ向かう行動が一致しないことがあります。どこへ動いたか、ゴールへ着いたかも確かめます。",
      "Not necessarily. Collecting points and moving toward the goal can lead to different behavior. Also check where the robot moves and whether it reaches the goal.",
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
      "学習済みのロボットが最初に動く方向に注目します。まず指示を赤から青に変え、次は青のまま箱の配置だけを変えましょう。",
      "Watch the pretrained model’s first move. Change the instruction from red to blue, then keep blue and change only the box layout.",
    ],
    question: [
      "この教材で何度も実行すれば、その場でモデルが学び直すでしょうか？",
      "Does repeatedly running this lesson retrain the model?",
    ],
    answer: [
      "学び直しません。人工的に作ったお手本で事前に学んだ数値（重み）を固定して使います。入力は簡略な画像と赤・青の2種類の指示で、自由な文章を理解するモデルではありません。",
      "No. It uses frozen weights, numerical settings learned in advance from synthetic demonstrations. Inputs are simplified images and two instruction codes, red or blue; it does not understand unrestricted text.",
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
      "「予想を見る」で、箱を弱く押す・強く押す・押さない場合を比べます。選んだ方法で2秒間試して、予測した移動量と実際の移動量を同じ行で見比べましょう。",
      "Select See predictions to compare a gentle push, a firm push and no push. Try one for two seconds, then compare predicted and actual travel in the same row.",
    ],
    question: [
      "未来を予測するモデルと、どの動作を選ぶか決める計画器は同じ役割でしょうか？",
      "Do a model predicting the future and a planner choosing actions have the same role?",
    ],
    answer: [
      "役割は異なります。モデルは「この押し方ならどこへ動くか」を予測します。計画器は、その予測位置が目標に近い押し方を選びます。比べるのは2秒後の位置で、止まった位置ではありません。",
      "No. The model predicts where each push would move the box. The planner chooses the push whose predicted position is closest to the target. Results are compared at two seconds, not at rest.",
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
    introTerms: source.introTerms ? [...source.introTerms] : undefined,
    next: nextId && source.nextReason ? { id: nextId, reason: source.nextReason[i] } : undefined,
  };
}
