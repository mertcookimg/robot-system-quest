// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Lang } from "../i18n";

// Display captions only. The graph and terminal share the names and edges in Ros2State.
type Captions = Record<string, [ja: string, en: string]>;

const roles: Captions = {
  "/command_node": ["速度を指示する", "Sends speed commands"],
  "/robot_node": ["ロボットを動かす", "Moves the robot"],
  "/nav_client": ["目的地を送る", "Sends the goal"],
  "/nav_server": ["目的地へ進む", "Drives to the goal"],
  "/waypoint_driver": ["目標点へ走らせる", "Drives to waypoints"],
  "/feedforward_controller": ["計画どおりに指示する", "Runs a preset plan"],
  "/robot_feedback_control": ["移動量で指示を変える", "Uses motion feedback"],
  "/robot_lidar_control": ["距離を見て障害物を避ける", "Avoids obstacles"],
  "/lidar_node": ["周囲の距離を測る", "Measures distances"],
  "/static_tf_pub": ["取り付け位置と向きを伝える", "Reports sensor mounting"],
  "/scan_viewer": ["測定点を表示する", "Plots scan points"],
  "/teleop": ["手動操作を伝える", "Sends user controls"],
  "/map_builder": ["地図を作る", "Builds a map"],
  "/mcl_localizer": ["自己位置を推定する", "Estimates robot pose"],
  "/goal_input": ["目的地を指定する", "Sets a destination"],
  "/nav2_planner": ["経路を計画する", "Plans a path"],
  "/nav2_controller": ["経路に沿って走らせる", "Follows the path"],
  "/bt_engine": ["行動を選ぶ", "Selects a behavior"],
  "/camera": ["画像を送る", "Sends images"],
  "/image_processing": ["画素を調べる", "Examines pixels"],
  "/edge_observer": ["輪郭を調べる", "Examines edges"],
  "/object_detector": ["物体を検出する", "Detects objects"],
  "/joint_teleop": ["関節を手動で動かす", "Moves joints manually"],
  "/robot_state_publisher": ["関節角から姿勢を求める", "Computes link poses"],
  "/target_input": ["手先の目標を指定する", "Sets the tip target"],
  "/ik_reach": ["目標から関節角を求める", "Solves for joint angles"],
  "/pick_place": ["手先の動きを指示する", "Directs the arm"],
  "/arm_controller": ["アームを動かす", "Moves the arm"],
  "/gripper_controller": ["つかんだ状態を伝える", "Reports grip state"],
  "/lane_sim": ["コース上で走らせる", "Simulates driving"],
  "/demo_recorder": ["状況と操作を記録する", "Records demonstrations"],
  "/bc_trainer": ["お手本から操作を学ぶ", "Learns from examples"],
  "/driving_policy": ["学んだ操作で操縦する", "Predicts steering"],
  "/drive_evaluator": ["走行結果を比べる", "Compares runs"],
  "/rl_lab": ["条件を設定し結果を表示", "Sets up and shows results"],
  "/rl_agent": ["行動を選び、報酬から学ぶ", "Acts and learns"],
  "/grid_world": ["マス上で動かす", "Simulates the grid"],
  "/reward_model": ["移動に点数をつける", "Scores each move"],
  "/rl_evaluator": ["3地点から試す", "Tests three starts"],
  "/instruction_input": ["目標の色を伝える", "Sends the target color"],
  "/vla_camera": ["盤面を画像にする", "Captures the scene"],
  "/vla_policy": ["画像と指示で一手を選ぶ", "Chooses the next move"],
  "/robot_simulator": ["ロボットを動かす", "Simulates motion"],
  "/vla_evaluator": ["指定した箱への到達を判定", "Checks arrival"],
  "/experiment_panel": ["目標を設定し結果を表示", "Sets goal, shows result"],
  "/world_simulator": ["箱の動きを再現する", "Simulates box motion"],
  "/world_model": ["押し方ごとに位置を予測", "Predicts each outcome"],
  "/world_model_planner": ["目標に近い押し方を選ぶ", "Plans the push"],
  "/world_evaluator": ["予測と実測を比べる", "Checks the prediction"],
};

// In L2 both nodes retain their L1 topic roles alongside their service roles.
const distanceRoles: Captions = {
  "/command_node": ["速度を指示し、距離を聞く", "Sends speed commands and asks for distance"],
  "/robot_node": ["速度指令を受け、距離を答える", "Receives speed commands and returns distance"],
};

// Short captions describe what travels on a channel.
const captions: Captions = {
  "/cmd_vel": ["速度指令", "Velocity command"],
  "/robot/manual_control/cmd_vel": ["速度指令", "Velocity command"],
  "/odom": ["ロボットの位置と向き", "Robot pose"],
  "/get_distance": ["ゴールまでの距離", "Distance to the goal"],
  "/navigate_to_pose": ["目標・進み具合・結果", "Goal, feedback, result"],
  "/action_builder/events": ["実行の記録", "Execution log"],
  "/parameter_events": ["設定変更の通知", "Parameter changes"],
  "/waypoint_driver/get_parameters": ["設定値の読み取り", "Read parameters"],
  "/waypoint_driver/set_parameters": ["設定値の変更", "Set parameters"],
  "/robot/odom": ["位置と向きの記録", "Recorded pose"],
  "/robot/odometry/odometry": ["位置と向きの計測値", "Measured pose"],
  "/robot/lidar/scan": ["方向ごとの距離", "Range by direction"],
  "/tf_static": ["センサーの取り付け", "Sensor mount"],
  "/scan": ["周囲の距離", "Scan distances"],
  "/map": ["障害物の地図", "Occupancy grid"],
  "/amcl_pose": ["推定した位置と向き", "Estimated pose"],
  "/particle_cloud": ["位置と向きの候補", "Pose candidates"],
  "/reinitialize_global_localization": ["自己位置の再探索", "Restart localization"],
  "/localization/events": ["再探索の記録", "Restart log"],
  "/goal_pose": ["目的地と向き", "Goal pose"],
  "/plan": ["計画した経路", "Planned path"],
  "/bt/active_node": ["行動ツリーの実行状況", "Tree status"],
  "/robot/front_camera/image_raw": ["元の画像", "Original image"],
  "/image_processing/result": ["処理結果の記録", "Processing log"],
  "/image_raw": ["カメラ画像", "Camera image"],
  "/scan_target": ["撮影結果", "Capture result"],
  "/obj_detection/image": ["検出枠つき画像", "Annotated image"],
  "/obj_detection/objects": ["検出した物体の一覧", "Detected objects"],
  "/joint_states": ["現在の関節角", "Joint angles"],
  "/tip_target": ["手先の目標位置", "Tip target"],
  "/target_pose": ["手先の目標位置", "Tip target"],
  "/gripper/events": ["つかんだ結果", "Grip status"],
  "/imitation/manual_cmd": ["人の操作", "Manual steering"],
  "/imitation/observation": ["ずれと相対速度", "Offset and speed"],
  "/imitation/data": ["保存したお手本の件数", "Sample counts"],
  "/imitation/dataset": ["学習に使うお手本", "Selected data"],
  "/imitation/training": ["学習完了と誤差", "Model ready and error"],
  "/imitation/policy_cmd": ["AIの操作", "Predicted steering"],
  "/imitation/run": ["条件ごとの走行記録", "Run outcomes"],
  "/imitation/evaluation": ["走行の成功数", "Successful runs"],
  "/rl/config": ["報酬と学習の設定", "Training settings"],
  "/rl/action": ["選んだ一手", "Chosen move"],
  "/rl/observation": ["移動後の状態", "Next state"],
  "/rl/reward": ["一手の点数", "Step reward"],
  "/rl/policy": ["各マスで選ぶ行動", "Learned moves"],
  "/rl/evaluate": ["比較する条件", "Test conditions"],
  "/learning": ["学習の進み具合と報酬", "Progress and reward"],
  "/rl/evaluation": ["ゴール到達数", "Goals reached"],
  "/vla/instruction": ["目標の色", "Target color"],
  "/vla/scene": ["ロボットと箱の位置", "Scene positions"],
  "/vla/image": ["7×5画素の画像", "7 × 5 RGB image"],
  "/vla/command": ["次の一手", "Next move"],
  "/vla/action": ["実行した一手と到達判定", "Move and arrival"],
  "/world_model/goal": ["箱の目標位置", "Target position"],
  "/world_model/observation": ["初期位置と初速", "Initial state"],
  "/world_model/forecasts": ["3通りの予測", "Three predictions"],
  "/world_model/trial": ["選んだ押し方と予測", "Push and prediction"],
  "/world_model/measurement": ["2秒後の位置", "Position at 2 s"],
  "/world_model/result": ["2秒後の結果と誤差", "Outcome at 2 s"],
};

export function channelCaption(name: string, lang: Lang): string {
  return captions[name]?.[lang === "ja" ? 0 : 1] ?? "";
}

const overviews: Captions = {
  pubsub_builder: [
    "この教材では、つなぐと0.5秒に1回（2 Hz）、/cmd_vel に速度指令が流れます。操作画面で動く点1つが指令1回分です。到着時は 0 m/s を送ります。",
    "In this lesson, connecting the ports sends a speed command on /cmd_vel every 0.5 seconds (2 Hz). Each moving dot in the lesson represents one command. The final command is 0 m/s.",
  ],
  service_builder: [
    "操作画面の四角はL1と同じ2つのNode（図の楕円）です。青いTopic（図の実線）には移動中、0.5秒に1回（2 Hz）速度指令が流れます。青い線上の点1つが指令1回分です。黄色いService（図の点線）で距離を聞き、答えを受け取ります。",
    "The boxes in the lesson are the nodes from L1 (ovals here). The blue topic (solid arrows here) carries speed commands every 0.5 seconds (2 Hz) during motion. Each dot on the blue line is one command. The yellow service (dashed arrows here) carries the distance request and reply.",
  ],
  action_builder: [
    "「移動を頼む」で目的地（Goal）を送ります。サーバーが受け付けると、走行中は残りの距離（Feedback）が繰り返し届き、最後に結果（Result）が返ります。",
    "Select “Send Goal” to request the whole trip. Once the server accepts the goal, it reports the remaining distance as feedback along the way and returns a final result.",
  ],
  imitation_learning: [
    "走行中のずれと人の操作をペアで記録し、そのお手本でAIを訓練します。手動走行と学習後の走行で、操作の送り手がどう変わるか見てみましょう。",
    "Record each observation with the driver’s input, then train on these pairs. Compare who sends steering commands during manual and learned driving.",
  ],
  reinforcement_learning: [
    "一手を選ぶ → マスを移動する → 点数を受け取る。この繰り返しで行動を学びます。学習後は同じ3地点から試し、点数が高いほどゴールに着きやすいか確かめましょう。",
    "The agent picks a move, observes the next cell and receives a reward. After training, test from three starts. Does a higher score mean more goals reached?",
  ],
  vla_lab: [
    "カメラ画像と「赤・青」の指示が学習済みモデルに届きます。モデルが一手を選んでロボットが動くと、次の画像には新しい位置が写ります。",
    "The pretrained model combines the camera image and a red or blue instruction to pick a move. After the robot moves, the next image shows its new position.",
  ],
  world_model: [
    "学習済みモデルは3通りの押し方で箱の位置を予測し、計画器は目標に最も近い案を選びます。実際に試すのは1通りです。2秒後の位置を予測と比べましょう。",
    "A pretrained model forecasts three pushes. The planner suggests the one closest to the goal. Only one push runs in the simulator. Compare the forecast with the position after 2 s.",
  ],
};

export function graphOverview(id: string, lang: Lang): string {
  return overviews[id]?.[lang === "ja" ? 0 : 1] ?? "";
}

const velocity: [string, string] = [
  "前後の速度を linear.x（m/s）、旋回の角速度を angular.z（rad/s）で指示します。",
  "linear.x commands forward speed in m/s. angular.z commands turning speed in rad/s.",
];

const notes: Captions = {
  "/cmd_vel": velocity,
  "/robot/manual_control/cmd_vel": velocity,
  "/odom": [
    "速度指令を受けたロボットの位置と向きを伝えます。",
    "Reports the robot’s position and heading after a velocity command.",
  ],
  "/get_distance": [
    "教材用のServiceです。要求の target は「goal」、応答の distance_m はゴールまでの距離（m）です。教材では初回だけ計算後に一時停止します。「答えを返す」で応答を送ります。2回目は自動です。",
    "This lesson’s custom service takes a request with target set to “goal”. The response gives the distance in meters (distance_m). The lesson pauses after the first calculation. Select “Send reply” once. The second reply is automatic.",
  ],
  "/navigate_to_pose": [
    "目的地を送ると、サーバーから進み具合と最後の結果が返ります。",
    "Send a goal to receive progress feedback and a final result from the server.",
  ],
  "/action_builder/events": [
    "Clientが残す教材用の記録です。目標の送信、受け付け、途中経過、結果の順に確認できます。",
    "The client logs the exchange for this lesson. Look for goal_sent, goal_accepted, feedback and result.",
  ],
  "/parameter_events": [
    "設定値が変わったとき、どのノードの何が変わったかを知らせます。",
    "Reports which node and parameter changed when you edit a setting.",
  ],
  "/waypoint_driver/get_parameters": [
    "名前を指定して、現在の設定値を読み取ります。",
    "Reads the current values of named parameters.",
  ],
  "/waypoint_driver/set_parameters": [
    "設定値の変更を依頼し、それぞれの変更が成功したかを受け取ります。",
    "Requests parameter changes and returns a result for each one.",
  ],
  "/robot/odom": [
    "ロボットの移動量を観察できます。この制御では移動量を指令の計算に使いません。",
    "You can observe motion here. The preset commands run independently of this measurement.",
  ],
  "/robot/odometry/odometry": [
    "制御ノードが移動距離と回転角を読み取り、止まるタイミングを決めます。/robot/odometry が名前空間で、最後の odometry がトピックの短い名前です。",
    "The controller uses distance and rotation to decide when to stop. The namespace is /robot/odometry and the topic’s base name is odometry.",
  ],
  "/robot/lidar/scan": [
    "方向ごとに測った距離から、障害物を避ける動きを決めます。",
    "The controller uses distances in different directions to avoid obstacles.",
  ],
  "/tf_static": [
    "ロボットの基準座標系（base_link）から見たセンサーの座標系（laser）の位置と向きです。",
    "Describes the laser mount relative to the robot base. base_link and laser are coordinate frame names.",
  ],
  "/scan": [
    "LiDAR が方向ごとに測った距離を送ります。",
    "Carries the distance measured by the LiDAR in each direction.",
  ],
  "/map": [
    "地図の各マスに、障害物があるか、空いているか、まだ不明かを記録します。",
    "Each map cell represents occupied, free or unknown space.",
  ],
  "/amcl_pose": [
    "地図上の位置と向きの推定値です。教材では粒子数を固定した MCL を使い、出力名を Nav2 に合わせています。",
    "Estimated position and heading on the map. This lesson uses fixed-count particle localization (MCL) with Nav2’s topic name.",
  ],
  "/particle_cloud": [
    "粒子の一つひとつが、ロボットの位置と向きの候補です。",
    "Each particle represents a possible position and heading of the robot.",
  ],
  "/reinitialize_global_localization": [
    "粒子を地図上にまき直し、自己位置を探し直すよう依頼します。",
    "Asks the localizer to spread particles across the map and search again.",
  ],
  "/localization/events": [
    "自己位置推定をやり直したときの記録です。",
    "Records when the localization search restarts.",
  ],
  "/goal_pose": [
    "地図上で指定した目的地を経路計画に渡します。",
    "Passes the destination you set on the map to the planner.",
  ],
  "/plan": [
    "経路を点列で渡します。制御ノードはその経路に沿う速度を決めます。",
    "The planner sends a sequence of poses. The controller chooses velocities to follow this path.",
  ],
  "/bt/active_node": [
    "行動ツリーのどの部分を実行しているかを記録します。ツリー内の要素は /bt_engine の中で動きます。",
    "Identifies the active part of the behavior tree. Its tree nodes run inside the ROS node /bt_engine.",
  ],
  "/robot/front_camera/image_raw": [
    "画素の色や明るさを調べるための、処理前の画像です。",
    "The original image you use to explore pixel colors and brightness.",
  ],
  "/image_processing/result": [
    "選んだ画素や処理の結果を文字列で記録します。",
    "Reports the selected pixel and processing results as text.",
  ],
  "/image_raw": ["輪郭を調べる前のカメラ画像です。", "The camera image before edge detection."],
  "/scan_target": [
    "撮影した対象の名前とスコアを記録します。",
    "Records the captured target and its score.",
  ],
  "/obj_detection/image": [
    "検出した物体を枠で囲んだ出力画像です。",
    "The output image with boxes around detected objects.",
  ],
  "/obj_detection/objects": [
    "検出した物体の一覧を文字列で送ります。",
    "Sends the list of detected objects as text.",
  ],
  "/joint_states": [
    "関節の名前と現在の角度（rad）を、同じ順番で対応させて読みます。",
    "Match each joint name to its current angle in radians at the same index.",
  ],
  "/tip_target": [
    "手先をどこに動かしたいかを、逆運動学の計算に渡します。",
    "Sends the desired tip position to the inverse kinematics solver.",
  ],
  "/target_pose": [
    "アームの手先が目指す位置を制御ノードに伝えます。",
    "Sends the desired tip position to the arm controller.",
  ],
  "/gripper/events": [
    "グリッパーの開閉や、物をつかめたかを記録します。",
    "Records the gripper state and whether it holds an object.",
  ],
  "/imitation/manual_cmd": [
    "人が出した上下の操作です。負は上、正は下、0は入力なし。同じ時点の観測と組にしてお手本にします。",
    "The driver’s input is paired with the observation at that instant. Negative steers up, positive down, and zero means no input.",
  ],
  "/imitation/observation": [
    "コースの中心からのずれと上下の相対速度です。記録時は人の操作と組にし、走行時はAIが次の操作を決めるために使います。",
    "Lane offset and relative vertical speed are paired with manual input during recording. The policy uses these same features to steer.",
  ],
  "/imitation/data": [
    "記録を終えると、状況と操作の組を何件保存したかが届きます。total は保存した全件数で、学習に使う件数は選択で変わります。",
    "After recording, total counts all saved observation–action pairs. You choose which samples to train on.",
  ],
  "/imitation/dataset": [
    "今回使うお手本の識別子と件数を学習側に伝えます。操作と観測の全データはブラウザ内に保持しています。",
    "The trainer gets a reference to the chosen examples and their counts. The full observation and steering pairs stay in browser memory.",
  ],
  "/imitation/training": [
    "学習の完了と操作の平均二乗誤差（MSE）を伝えます。値が小さいほどお手本に近い操作です。モデルの重みはブラウザ内に保持しています。",
    "Signals that the model is ready. Lower mean squared error (MSE) means steering closer to the examples. The weights stay in browser memory.",
  ],
  "/imitation/policy_cmd": [
    "観測からAIが決めた上下の操作です。人の操作と同じく、負は上、正は下です。",
    "The policy’s steering prediction from the observation. As with manual input, negative steers up and positive down.",
  ],
  "/imitation/run": [
    "コースごとに、比較する2台が完走したか、コース外に何秒いたかを評価側に渡します。",
    "For each course, the evaluator receives finish status and time spent off the course for both robots.",
  ],
  "/imitation/evaluation": [
    "同じ3条件で走行を比較します。完走し、コース外の合計時間が0.8秒未満なら成功です。",
    "Compare driving under the same three conditions. Success requires finishing with less than 0.8 s off course in total.",
  ],
  "/rl/config": [
    "練習を始めると、選んだ報酬の条件と学習の設定が届きます。★にも点をつけると何が変わるでしょうか。",
    "Starting training sends the reward rule and learning settings. What changes when a visit to the star also earns points?",
  ],
  "/rl/action": [
    "学習中に選んだ一手の抜粋です。同じ episode（試行番号）と step（手数）の観測・報酬と比べましょう。",
    "A sampled training move. Match episode and step with the corresponding observation and reward.",
  ],
  "/rl/observation": [
    "一手を試した結果です。列と行は左上を1列目・1行目と数えます。次の行動を選ぶ側と点数をつける側の両方が受け取ります。",
    "The result of trying a move. Columns and rows start at 1 in the top left. Both the agent and the reward model use this observation.",
  ],
  "/rl/reward": [
    "選んだ一手に対する点数です。エージェントはこの点数と移動先を使って、元のマスでその行動を選ぶ価値を更新します。",
    "Points earned on this step. The agent uses this reward and the next cell to update the value of the move in the original cell.",
  ],
  "/learning": [
    "学習中は試行回数、完了時は最後の1回の合計点と到達判定が届きます。グラフの平均点は25回分です。",
    "Shows training progress, then points and arrival for the last episode. The training chart averages 25 episodes at a time.",
  ],
  "/rl/policy": [
    "学習後に各マスでどの方向を選ぶかをまとめた方策です。評価ではランダムな探索をせず、この方策に従います。",
    "The policy lists the learned move for each cell. Evaluation follows it without random exploration.",
  ],
  "/rl/evaluate": [
    "「動きを見る」を押すと、同じ3つの出発地点と、1地点80手までの比較条件を送ります。",
    "Watch the robots sends the test conditions, using the same three starts and a limit of 80 moves per start.",
  ],
  "/rl/evaluation": [
    "学習中のランダムな探索を止め、同じ3地点から各80手以内にゴールした回数を比べます。",
    "With exploration off, count how many of the same three starts reach the goal within 80 moves.",
  ],
  "/vla/instruction": [
    "どの色の箱に行くかをモデルと判定側に知らせます。同じ画像でも指示を変えるとどう動くでしょうか。",
    "The policy and evaluator receive the target color. Try changing the instruction while keeping the image fixed.",
  ],
  "/vla/scene": [
    "ロボットと箱のマス座標を画像の生成と到達判定に使います。モデルが見るのはこの座標から作った画像です。",
    "The camera and evaluator use the robot and box coordinates. The model sees an image rendered from these coordinates.",
  ],
  "/vla/image": [
    "モデルに渡す横7×縦5画素の画像です。各画素を赤・緑・青の3つの値で表します。指示と組み合わせて次の動きを決めます。",
    "The model receives a 7 × 5 image with red, green and blue values for each pixel. It combines this with the instruction to choose a move.",
  ],
  "/vla/command": [
    "モデルが選んだ次の一手を実行前に送ります。動いた後の判定は /vla/action で確認できます。",
    "The policy sends a move before it is executed. Check /vla/action for what happened afterwards.",
  ],
  "/vla/action": [
    "ここでの action は実行した一手の記録です。ROS 2 のトピックに文字列で送ります。at_target は目標への到達、completed は試行の終了を示します。",
    "Here, action means the move just taken. It is recorded on a string topic. at_target means the goal was reached. completed means the run ended.",
  ],
  "/world_model/goal": [
    "箱をどこまで動かしたいか、目標の位置をm単位で計画器に伝えます。目標を変えるとどの案を選ぶでしょうか。",
    "The planner receives the target position in meters. Which push does it suggest when the target changes?",
  ],
  "/world_model/observation": [
    "押す前の位置（m）と速度（m/s）です。モデルはこの状態から3通りの動きを予測します。",
    "The model starts all three forecasts from the same initial position in meters and velocity in meters per second.",
  ],
  "/world_model/forecasts": [
    "3通りの押し方で2秒後にどこにいるかを予測します。計画器がそれぞれの位置を目標と比べます。",
    "The model predicts the position after 2 s for three possible pushes. The planner compares each position with the goal.",
  ],
  "/world_model/trial": [
    "実行開始時に、選んだ押し方の予測を記録します。predicted_x は2秒後の座標（m）。画面には開始位置からの移動量を示します。",
    "Starting a run records the chosen push. predicted_x is the forecast coordinate in meters after 2 s. The experiment shows travel from the starting position.",
  ],
  "/world_model/measurement": [
    "選んだ押し方をシミュレーターで実行し、2秒後の箱の位置をm単位で測った値です。",
    "The simulator measures the position of the box in meters 2 s after the selected push.",
  ],
  "/world_model/result": [
    "同じ実行番号で予測と結果を比べます。予測誤差は2秒後の予測位置と実際の位置の差です。目標までの距離は別に測ります。",
    "Match the run numbers. Prediction error is the gap between predicted and actual positions at 2 s. Distance to the target is a separate measure.",
  ],
};

export function nodeRole(name: string, lang: Lang, stageId?: string): string {
  const role = stageId === "service_builder" ? (distanceRoles[name] ?? roles[name]) : roles[name];
  return role?.[lang === "ja" ? 0 : 1] ?? "";
}

export function channelNote(name: string, lang: Lang): string {
  return notes[name]?.[lang === "ja" ? 0 : 1] ?? "";
}
