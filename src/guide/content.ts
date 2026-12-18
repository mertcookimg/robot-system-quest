// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { StageMeta } from "../types";
import { getLang } from "../i18n";

export interface GuideCopy {
  overview: string;
  goals: [string, string, string];
  steps: string[];
  exercise: string;
  insight: string;
  details?: string[];
}

export interface CardPreview {
  icon: string;
  action: string;
}

const CARD_PREVIEW: Record<string, CardPreview> = {
  delivery: { icon: "📦", action: "荷物を拾ってゴールへ届ける" },
  follower: { icon: "◎", action: "動くターゲットを追いかける" },
  lidar_explorer: { icon: "⌁", action: "LiDARで障害物を避けて探索する" },
  patrol: { icon: "◈", action: "監視を避けて機能を停止する" },
  racing: { icon: "⚑", action: "経路を追従して最速ラップを狙う" },
  robo_soccer: { icon: "⚽", action: "仲間と連携してゴールを決める" },
  treasure_map: { icon: "◆", action: "地図を作りながら宝を集める" },
  tag_chase: { icon: "◉", action: "追跡ロボットから30秒逃げる" },
  sumo_battle: { icon: "土", action: "境界を守りながら相手を押し出す" },
  battery_rush: { icon: "▰", action: "配達とドックでの充電を両立する" },
  robo_kitchen: { icon: "☷", action: "アームで食材を正しく積み上げる" },
  swarm_rescue: { icon: "⋈", action: "3台で役割分担して仲間を救う" },
  robo_baseball: { icon: "⚾", action: "投球を追跡し、照準とタイミングを合わせて打つ" },
  robo_tennis: { icon: "🎾", action: "ボールの高さと着地点を読み、ラリーを続ける" },
  pubsub_builder: { icon: "⇄", action: "速度を送り続けてロボットを動かす" },
  service_builder: { icon: "↔", action: "距離を聞く側と答える側を体験する" },
  tf_puzzle: { icon: "⌗", action: "センサーの位置と向きを調整し、壁に点群を合わせる" },
  feedforward_controller: { icon: "△", action: "速度と時間を計算して正三角形を描く" },
  feedforward_mission: { icon: "┄", action: "速度と時間を組み合わせ、壁を避けてGOALへ進む" },
  feedback_controller: { icon: "△", action: "距離と角度を測って同じ正三角形を描く" },
  feedback_mission: { icon: "⌖", action: "Odometryで距離と角度を測って目標へ進む" },
  lidar_avoidance: { icon: "⌁", action: "前方・右・左の距離から前進・旋回・停止を選ぶ" },
  param_tuner: { icon: "☷", action: "Parameterを変えて動きを調整する" },
  mapping_mission: { icon: "▦", action: "走行しながら部屋の地図を完成させる" },
  localization_mission: { icon: "⁙", action: "粒子を収束させて現在位置を見つける" },
  navigation: { icon: "⚑", action: "Goalを指定して経路を計画・走行する" },
  image_processing: { icon: "▧", action: "画像を拡大して色をつくり、ざらつきを減らす" },
  edge_detection: { icon: "◫", action: "明るさの変化を取り出し、カメラで5つの対象を捉える" },
  object_detection: { icon: "▣", action: "物体の種類・位置・信頼度を読み、残す結果を選ぶ" },
  joint_teleop: { icon: "⌇", action: "関節角を操作してアームを動かす" },
  ik_reach: { icon: "✣", action: "手先目標から必要な関節角を求める" },
  pick_place: { icon: "♢", action: "物体をつかんで指定場所へ運ぶ" },
  action_builder: { icon: "▷", action: "ゴールまでの移動を任せ、途中経過と結果を受け取る" },
  behavior_tree: { icon: "⑂", action: "条件に応じて、直進と迂回を選ぶ" },
};

interface EnglishGuideSeed {
  action: string;
  goal: string;
  observe: string;
  exercise: string;
  insight: string;
  goals?: [string, string, string];
  steps?: string[];
  details?: string[];
}

const ENGLISH_GUIDE: Record<string, EnglishGuideSeed> = {
  delivery: {
    action: "Pick up the parcel and deliver it to the goal",
    goal: "Distinguish the roles of a Publisher and a Subscriber",
    observe: "Watch how linear.x and angular.z change the robot's motion",
    exercise:
      "Compare holding the forward control with using short presses near walls. Observe how stopping between moves changes completion time and collision risk.",
    insight:
      "A Topic decouples the controller from the robot, so keyboard, gamepad, and autonomous control can share the same interface.",
  },
  follower: {
    action: "Drive behind the moving leader at a distance of 55–130 px for a total of 8 seconds",
    goal: "Relate the target pose, following distance, and manual velocity commands",
    observe: "Watch the distance and progress meter while your controls set the velocity command",
    exercise:
      "Follow near the inner edge, then the outer edge of the marked band. Compare how you steer through turns. Time outside the band pauses progress without erasing it.",
    insight:
      "You steer manually in this game. An autonomous follower could instead use the target pose and its own pose to calculate distance and heading errors, then generate velocity commands.",
  },
  lidar_explorer: {
    action: "Explore while avoiding obstacles with LiDAR",
    goal: "Read angles and ranges from a LaserScan",
    observe: "Compare the nearest ranges in front, left, and right",
    exercise:
      "Drive the route again while leaving more space around walls. Compare exploration time and collisions.",
    insight:
      "Reactive obstacle avoidance can reduce collision risk without requiring a map, but it does not guarantee safety.",
  },
  patrol: {
    action: "Avoid the patrol robots, activate all three terminals, and reach the exit",
    goal: "Choose between Topic, Service, and lifecycle state transitions",
    observe: "Track continuous state updates and one-shot shutdown requests",
    exercise:
      "Choose a different order for visiting the three terminals. Compare travel time and exposure to the patrols; each terminal slows the enemies, and the third stops them.",
    insight:
      "Real robots are collections of nodes. Managing components independently makes failures easier to isolate and recover from.",
  },
  racing: {
    action: "Pass CP1→CP2→CP3 on every lap and finish three laps; in 1P, rank determines the stars",
    goal: "Connect path tracking, odometry, and velocity control",
    observe:
      "Compare your manual steering and boost use with the opponents' automatic waypoint following",
    exercise:
      "Compare a run without boost with one that uses boost on straight sections. Pass all three checkpoints in order on every lap, and watch for time lost off the road.",
    insight:
      "The largest command is not always the fastest solution; sensing error and control rate determine the speed that remains stable.",
  },
  robo_soccer: {
    action: "Coordinate the team and score a goal",
    goal: "Share world state across multiple robot nodes",
    observe: "Watch the automatic teammates and opponents follow their attack and defense roles",
    exercise: "Change the opponent difficulty and observe chasing, defending, and shooting.",
    insight:
      "In multi-robot systems, shared information and role design often matter more than each robot's locally optimal action.",
  },
  treasure_map: {
    action: "Build a map while collecting the treasure",
    goal: "Understand how scans and a known robot pose reveal a grid map",
    observe: "Watch unknown cells become free space or obstacles",
    exercise:
      "Compare revisiting a mapped corridor with exploring a new one. Watch the known-cell percentage: revisiting known cells does not increase their confidence in this simplified map.",
    insight:
      "This game stores cells as unknown, wall, or free and assumes the robot pose is known. Probabilistic mapping and simultaneous pose estimation are extensions used in full SLAM systems.",
  },
  tag_chase: {
    action: "Evade the chasing robots for 30 seconds",
    goal: "Use live Pose updates from multiple robots",
    observe: "Watch how prediction changes the chosen escape direction",
    exercise:
      "Change direction around obstacles to make the chasers detour and preserve your distance. Compare watching their current position with also anticipating their movement.",
    insight:
      "For moving targets, predicting the near future is often more useful than responding only to the latest measurement.",
  },
  sumo_battle: {
    action: "Push the opponent out without crossing the boundary",
    goal: "Relate distance from the ring center to the risk of being pushed out",
    observe: "Watch the AI approach, wind up, charge, and recover while you steer manually",
    exercise:
      "At the same difficulty, compare staying near the center with attacking near the boundary. Record wins and losses over several rounds.",
    insight:
      "Even simple behavior becomes easier to test and tune when states and priorities are explicit.",
  },
  battery_rush: {
    action:
      "Deliver parcels and manually drive back to the charging dock before the battery runs out",
    goal: "Use BatteryState as a planning constraint",
    observe: "Compare estimated travel cost with remaining energy",
    exercise:
      "Choose to return to the dock earlier in one run and later in another. Compare deliveries and remaining battery.",
    insight:
      "Power, temperature, and communication quality are part of planning on a physical robot—not afterthoughts.",
  },
  robo_kitchen: {
    action: "Use the arm to stack ingredients in the correct order",
    goal: "Connect the hand target, inverse kinematics, and grasp execution",
    observe: "Watch the arm joints follow the hand target as ingredients move along the belt",
    exercise:
      "Try grasping an ingredient earlier and later along the belt. Adjust the hand target to meet it, then release it over the plate.",
    insight:
      "This game provides the ingredient position and computes joint angles from your hand target. A physical system would also need perception and frame transforms to obtain that target.",
  },
  swarm_rescue: {
    action: "Coordinate three robots to complete the rescue",
    goal: "Understand the fixed Scout, Carrier, and Relay roles and their shared state",
    observe: "Track how Scout, Relay, and Carrier exchange information",
    exercise:
      "Switch between Scout, Carrier, and Relay and observe how the other two keep working automatically. As a thought experiment, discuss what would change if one robot had to perform all three roles.",
    insight:
      "Distributed design must specify what happens when information is delayed or unavailable, not only how work is divided.",
  },
  robo_baseball: {
    action: "Track the pitch and match both aim and swing timing",
    goal: "Use a predicted PointStamped crossing position for fast interception",
    observe: "Compare the live ball path, predicted target, and bat contact timing",
    exercise: "Aim at the same course with early, perfect, and late swings and compare the result.",
    insight:
      "Fast interception depends on predicting where an object will be, not chasing where it was measured.",
  },
  robo_tennis: {
    action: "Read the ball height and landing point to continue the rally",
    goal: "Track a flying object's 3D position and bounce state",
    observe: "Watch how x, y, z, velocity, and gravity determine the next contact point",
    exercise:
      "Compare moving to the current ball position with moving to its predicted landing point.",
    insight:
      "A useful tracker combines position with motion dynamics so the robot can arrive before contact.",
  },
  pubsub_builder: {
    action: "Drive the robot with a stream of speed commands",
    goal: "See how a Publisher sends speed commands to a Subscriber",
    observe: "The robot moves at 0.8 m/s until it receives a zero speed command at the goal",
    exercise:
      "Compare the /cmd_vel messages during the drive and at the goal. Which command stops the robot?",
    goals: [
      "Identify the sender and receiver onscreen",
      "Trace a speed command along the blue /cmd_vel line",
      "Explain the change in messages and motion after connecting",
    ],
    steps: [
      "Connect the two blue circles by tapping each one or dragging between them",
      "Watch the dots travel along /cmd_vel. Each dot is one speed command",
      "Watch for repeated 0.8 m/s commands, then 0 m/s at the goal",
    ],
    insight:
      "The Publisher sends speed commands on the /cmd_vel topic. The Subscriber receives them and the robot follows each command, including the final stop.",
    details: [
      "Connecting ports by hand is an exercise in this lesson. In ROS 2, nodes discover each other automatically. Publishers and subscribers need matching topic names and message types and compatible QoS (Quality of Service) settings.",
      "The publisher program sets the rate. This lesson sends a Twist every 0.5 seconds (2 Hz) so you can follow each dot. During the 7.5-second drive, it sends 15 commands at 0.8 m/s, then one at 0 m/s to stop.",
      "Pub/Sub is loosely coupled, so logging, visualization, and control nodes can be added without changing the Publisher.",
    ],
  },
  service_builder: {
    action: "Try both sides of a distance request",
    goal: "Match each request with one response",
    observe: "Halfway to the goal, how would you check the remaining distance?",
    exercise: "How would you send regular distance updates while the robot moves?",
    steps: [
      "Connect the yellow circles below L1’s blue line. Press “Ask distance”",
      "At 6.0 m, press “Send reply”. This manual step helps you follow the first reply",
      "Press “Move halfway”. Watch the blue line and check the first reply",
      "Choose “Wait and see” for 3 seconds or “Ask again” right away",
      "Compare both replies, choose how to send regular updates and press “Finish L2”",
    ],
    insight:
      "The same two nodes use both lines. The yellow /get_distance service carries the question and reply. The blue /cmd_vel topic carries speed commands.",
    goals: [
      "Identify the question (request) and its reply (response)",
      "Compare the replies before and after moving",
      "Decide how to share the distance regularly",
    ],
    details: [
      "The client in /command_node calls the lesson’s custom service /get_distance (rsq_interfaces/srv/GetDistance). The server in /robot_node normally replies in code. Only the first exchange pauses for “Send reply”.",
      "The request names the destination in the string field target, set to “goal”. The response gives the distance in metres in the float32 field distance_m. This completes one service call.",
      "“Move halfway” uses L1’s /cmd_vel topic. The lesson sends six commands at 1.0 m/s, one every 0.5 seconds (2 Hz), then one at 0 m/s. Each dot on the blue line represents one command. The program sets this rate.",
    ],
  },
  tf_puzzle: {
    action: "Adjust the coordinate transform until observed points align with the walls",
    goal: "Explain why a position needs a reference origin and directions",
    observe:
      "A coordinate frame provides that reference; tx and ty shift the points, while yaw rotates them",
    exercise:
      "Change only yaw, then only tx or ty. Explain which setting rotates the scan and which shifts it.",
    goals: [
      "Explain why positions need a reference frame",
      "Distinguish shifting from rotating the observed points",
      "Change one setting at a time and compare points with walls",
    ],
    steps: [
      "Look at the direction in which scan points miss the walls",
      "Change tx or ty (position offset), or yaw (orientation), one at a time",
      "Check alignment and inspect the transform recorded under /tf_static",
    ],
    insight:
      "Correct distance measurements can appear in the wrong place if the frame relationship is wrong. You change the transform settings here, not the physical sensor mount.",
    details: [
      "Here base_link is the robot frame and laser is the sensor frame. Translation tx/ty and rotation yaw describe their relationship. The frame_id field identifies the frame in which data is expressed.",
      "A correct value in the wrong frame is still wrong. frame_id is part of the data.",
    ],
  },
  feedforward_controller: {
    action: "Draw a triangle by choosing a speed and a duration for each move",
    goal: "Use distance = speed × time and angle = angular speed × time",
    observe: "Angular speed means how much the heading changes each second",
    exercise:
      "If you double straight-line speed, how should time change to keep the same distance? Recalculate the time and compare the paths.",
    insight:
      "This method ends each move after a chosen time without checking the distance actually travelled. Speed and time let you predict its motion.",
    goals: [
      "Find travel time from distance and speed",
      "Find turn time from angle and angular speed",
      "Compare three forward moves and turns with a triangle",
    ],
    steps: [
      "For a 1.4 m side, calculate time as 1.4 ÷ speed; enter linear (speed) and duration (seconds)",
      "Change heading left by 120° at each corner; choose angular (angular speed) and duration",
      "Repeat the forward move and turn three times, RUN and check whether the robot returns to the start",
    ],
    details: [
      "An equilateral triangle has 60° internal angles, but the direction of travel changes by 120° at each corner. For angular speed in rad/s, use 120° = 2π/3 rad (about 2.09 rad) and divide angle by angular speed to find time.",
      "Open-loop motion is simple, but every side depends on the accuracy of the speed-and-time model.",
    ],
  },
  feedforward_mission: {
    action: "Combine timed forward moves and turns to reach the goal around walls",
    goal: "Relate the duration of a move to where the next turn begins",
    observe: "First adjust just the opening straight move and compare its ending position",
    exercise:
      "Change the speed of one straight segment and recalculate its duration to keep the same distance. Compare the route and whether the robot still avoids the walls.",
    steps: [
      "Decide where to stop driving straight and start turning",
      "Set linear (forward speed), angular (angular speed) and duration (seconds), then RUN",
      "Restart from the same place and change one duration to compare paths",
    ],
    insight:
      "Changing straight-line duration changes where a turn starts. This lesson does not automatically correct commands using walls or the current position.",
    goals: [
      "Arrange forward moves and turns in a useful order",
      "Relate duration to the start of a turn",
      "Explain what it means to stop by elapsed time",
    ],
    details: [
      "This lesson uses ideal motion without added disturbances. A physical robot may deviate because of model error or disturbances; a timed open-loop sequence does not correct those errors from measured pose.",
    ],
  },
  feedback_controller: {
    action: "Draw a triangle by stopping at a chosen distance or turn angle",
    goal: "Use estimated movement instead of elapsed time to end each move",
    observe: "Odometry estimates changes in position and heading from motion information",
    exercise:
      "Keep distance at 1.4 m and vary velocity above zero. What changes about the endpoint and the time taken to reach it?",
    insight:
      "The motion stops when the estimated displacement reaches its target, so a changed speed still aims for the same distance. This lesson adds no estimation error.",
    goals: [
      "Explain a stopping condition based on estimated movement",
      "Build a triangle from 1.4 m sides and 120° turns",
      "Keep distance fixed, change speed and compare duration and endpoints",
    ],
    steps: [
      "Set go_straight to distance = 1.4 m and a positive velocity (speed)",
      "Use turn_left to change heading left by 120°",
      "RUN three sides, then change only speed and compare from the same start",
    ],
    details: [
      "The Topic /robot/odometry/odometry carries nav_msgs/msg/Odometry, a data format containing position, orientation and velocity. Inspect it to connect the estimated movement with the stopping condition.",
      "Feedback decides when each motion ends. Here the simulator's pose acts as error-free odometry; encoder error and wheel slip are not modeled. The controller does not continuously adjust speed in proportion to position error.",
    ],
  },
  feedback_mission: {
    action: "Arrange distance-based moves and turns to drive around walls",
    goal: "End each move when estimated movement reaches its distance or angle target",
    observe: "Change the first straight distance and compare where turning begins",
    exercise: "Change velocity while keeping distance and angle targets, then compare the route.",
    insight:
      "Stopping by estimated movement does not tell the robot where obstacles are. You choose the sequence and distances by looking at the course.",
    goals: [
      "Build a sequence using distances and angles",
      "Relate distance to the start of the next turn",
      "Explain the difference from stopping by time",
    ],
    steps: [
      "Choose distance for the first straight move to suit the course",
      "Choose angle for a turn and RUN to observe the motion",
      "Restart from the same place and change just one distance or angle",
    ],
    details: [
      "The simulator's pose acts as error-free odometry, with no added disturbance. Feedback determines when each command ends; it does not continuously correct the route or adjust speed from position error.",
    ],
  },
  lidar_avoidance: {
    action: "Use LiDAR distance measurements to choose forward motion, turns or stopping",
    goal: "Relate front and side distances to the selected motion",
    observe:
      "LiDAR uses light to measure distance; threshold is the distance boundary for switching behavior",
    exercise:
      "Compare smaller and larger threshold values. How do wall clearance and accessible passages change? Does avoiding obstacles guarantee arrival at a goal?",
    steps: [
      "RUN and watch the front, right and left distances",
      "Change only threshold, the switching distance",
      "Compare where the robot turns or stops from the same start",
    ],
    insight:
      "Reacting to nearby obstacles can still lead to dead ends or repeated motion. This serves a different role from planning a route in advance.",
    goals: [
      "Relate front and side distances to motion",
      "Change the switching distance and compare behavior",
      "Distinguish avoiding a wall from reaching a goal",
    ],
    details: [
      "The Topic /robot/lidar/scan carries sensor_msgs/msg/LaserScan, which groups distance measurements by angle. This lesson uses the minimum ranges in the front, right and left sectors.",
      "Here the robot moves forward if front distance is greater than threshold. Otherwise it turns left if the right side is close, then right if the left side is close, and stops if none applies. When both sides are close, the left turn has priority.",
      "A distance threshold changes both collision risk and reachable space. Increasing it with speed can reduce risk, but does not by itself guarantee safety.",
    ],
  },
  param_tuner: {
    action: "Change one setting in the drive_params block and compare the motion",
    goal: "Relate Parameters, or settings, to the way the robot drives",
    observe: "Compare speed, turning and collisions under the same starting conditions",
    exercise:
      "Run the same course with the original and changed value. Compare turning and collisions as well as speed.",
    steps: [
      "RUN the drive_params block with its initial values",
      "Change just one value, such as max_speed, the speed limit",
      "Try the same start and compare turns and collisions",
    ],
    insight:
      "Changing one value at a time helps you identify what affected the result. A higher speed setting does not always lead to an earlier finish.",
    goals: [
      "Relate a setting to an observable change in motion",
      "Change one setting at a time under the same conditions",
      "Check how a higher speed affects turning",
    ],
    details: [
      "Settings can also change while the robot runs, and /parameter_events records the changes. This illustrates runtime changes such as ros2 param set on real robots. Here the terminal is for inspection; edit settings in the block.",
      "Good tuning is an experiment. If several values change at once, you lose the evidence needed to explain the result.",
    ],
  },
  mapping_mission: {
    action: "Drive through the room and record surrounding distances on a map",
    goal: "Distinguish unknown, free and occupied map cells",
    observe: "This lesson assumes the robot position and heading are already known",
    exercise:
      "Compare driving through the center with following the walls and measure map coverage.",
    insight:
      "An unobserved place is not necessarily empty. Where you move to observe matters when building a map. This lesson does not jointly estimate the map and the robot pose.",
    goals: [
      "Identify unknown, free and occupied cells",
      "Check that only observed areas update",
      "Compare remaining unknown areas after taking different routes",
    ],
    steps: [
      "Move the robot and watch the sensor range",
      "Watch map cells change as distances are observed",
      "Explore unobserved areas and compare map coverage",
    ],
    details: [
      "This lesson assumes the robot's pose is known and records unknown, free, and occupied cells. Full SLAM (Simultaneous Localization and Mapping) also estimates pose while building the map; that joint estimation is not performed here.",
    ],
  },
  localization_mission: {
    action: "Use wall distances to identify which of two similar rooms contains the robot",
    goal: "Read each particle as a possible position and heading",
    observe: "New observations help narrow down candidates that agree with the map",
    exercise:
      "Compare the two particle clusters in the similar rooms, then drive where the distinctive wall marked ★ is visible. Watch how the predicted and observed ranges distinguish the hypotheses. Press G to redistribute particles; this does not move the robot.",
    insight:
      "Distances to distinctive walls help distinguish similar locations. A concentrated particle cloud is not proof of a correct estimate. The star is a marker for you; the robot uses distances.",
    goals: [
      "Read particles as possible poses",
      "See why similar rooms leave more than one candidate",
      "Explain the change after observing a distinctive wall",
    ],
    steps: [
      "Look at the two particle clusters in the similar rooms",
      "Move where the distinctive wall marked ★ becomes visible",
      "Watch candidates change according to agreement with measured wall distances",
    ],
    details: [
      "MCL (Monte Carlo Localization) represents possible positions and headings as particles. Motion shifts the candidates; observations give higher weights to better-matching candidates, which are then sampled again. This last step is called resampling.",
      "Particles approximate uncertainty about the robot's pose. This lesson keeps 600 particles fixed; Nav2's AMCL (Adaptive Monte Carlo Localization) can adapt the particle count. The ★ labels a wall for you; the filter uses distance measurements, not recognition of the symbol.",
    ],
  },
  navigation: {
    action: "Set a destination and arrival heading, then watch the robot drive",
    goal: "Distinguish planning a route from moving along it",
    observe: "Compare the planned line with the path the robot actually travels",
    goals: [
      "Distinguish the destination from its planned route",
      "Distinguish route planning from following the route",
      "Change only the arrival heading and compare the final turn",
    ],
    exercise:
      "Reset before each run and send the same goal position with a different heading. Observe the same planned path followed by a different final rotation.",
    steps: [
      "Set position with the mouse, arrows, or left stick/D-pad; drag, hold Enter/Space + arrows, or hold A + stick/D-pad to choose heading, then release to send /goal_pose (Esc/B cancels the cursor drag)",
      "Inspect the A* path on /plan and the driving commands on /cmd_vel",
      "Reach five goals requiring movement or rotation; an already-satisfied goal does not count again",
    ],
    insight:
      "The goal position specifies where to arrive; its heading specifies which way to face afterward. This lesson simplifies planning and motion and does not run Nav2 (Navigation2) itself.",
    details: [
      "A* (A-star search) finds a route using the cost so far and an estimate of the remaining cost. The motion controller then updates speed commands toward a point a little farther along that route.",
      "This simplified model plans with A* and follows a lookahead point using heading-error control; it does not run Nav2. The goal heading controls the final in-place rotation. Full navigation systems can also replan as obstacles or pose estimates change.",
    ],
  },
  image_processing: {
    action: "Magnify an image, make colours and compare changes in appearance",
    goal: "Connect coloured cells with image data, then compare simple processing results",
    observe:
      "The small cells you reveal are pixels; begin with their colours and arrangement, then explore how colours are represented by numbers",
    exercise:
      "Magnify the boundary between the blue cup and yellow lemon. Predict the colour made by red = 255, green = 255 and blue = 0, then try it. In the noise view, compare the plain background with the cloth's thin stripes: does stronger smoothing improve both?",
    insight:
      "Changing numbers changes the image's appearance. Removing colour and reducing noise are different operations. Smoothing combines nearby pixel values, so it affects useful fine detail as well as noise.",
    goals: [
      "Explain how small coloured cells called pixels form an image",
      "Make colours by changing red, green and blue values, and compare colour with grayscale",
      "Compare smoothing's effect on added noise and on useful fine detail",
    ],
    steps: [
      "In the magnify view, select a place in the image and look for its individual coloured cells",
      "In the colour-making view, select an image colour or change the red, green and blue sliders",
      "In the grayscale view, compare the same area in colour and in shades of grey",
      "In the noise-reduction view, compare weak and strong blur, then finish the comparison",
    ],
    details: [
      "Pixel comes from picture element. The lesson's image is 220 pixels wide and 160 high: 35,200 pixels in total. This magnified display makes the existing pixels larger; it does not reveal additional detail absent from the original image.",
      "RGB means Red, Green, Blue. Screens combine light, unlike mixing paints. Here red = 255, green = 255 and blue = 0 produces yellow. Each component is an 8-bit integer from 0 to 255, so the three colour components total 24 bits per pixel. Transparency, if stored, is separate from those colour components.",
      "Grayscale includes intermediate shades of grey, not just black and white. Here one value is calculated from 0.299R + 0.587G + 0.114B. Colour differences are discarded, and different colours can become the same grey. This conversion does not itself reduce noise.",
      "The fruit, cup and cloth form a photograph-style generated image, not a robot-camera recording. Noise is deliberately added for comparison. Not every small variation is noise: texture and fine patterns may be useful information. Gaussian smoothing averages nearby pixel values with distance-dependent weights; sigma describes their spread. It does not distinguish noise from useful detail or perfectly restore the original image.",
    ],
  },
  edge_detection: {
    action: "Extract brightness edges and capture five targets with the camera",
    goal: "Connect the brightness and smoothing explored in L15 with edge detection",
    observe:
      "Edges mark sharp brightness changes: object boundaries, patterns and shadows can all produce them. Start driving with Standard settings; freeze an image whenever you want to compare adjustments",
    goals: [
      "Identify edges as brightness changes, including patterns and shadows",
      "Compare edge-selection and smoothing settings separately on the same image",
      "Use the capture indicators to collect all five targets",
    ],
    steps: [
      "To compare settings, choose Freeze image to compare, then switch between Pick up fine changes, Standard and Narrow detection",
      "Keep edge selection unchanged and adjust Smoothing strength (L15); compare small speckles and useful boundaries",
      "Check each target's capture indicator, then drive to GOAL after collecting all five",
    ],
    exercise:
      "On a frozen image, predict which lines will disappear with Narrow detection, then check. Can an object boundary disappear too? Return to Standard and vary smoothing alone. Choose Back to driving to try the same settings from another distance or angle.",
    insight:
      "Smoothing changes nearby pixel values; edge selection sets which brightness changes to retain. Neither operation knows which lines you need. Distance and viewing angle can also change the result, so examine their effects separately from setting changes.",
    details: [
      "Canny is an edge-detection method. Its thresholds apply to the strength of brightness changes, not to pixel brightness itself. Narrow detection raises both thresholds; it does not identify which lines are object outlines. Smoothing first can reduce noise responses, but excessive smoothing also weakens useful edges.",
      "Numbers and mechanism opens individual low and high settings. high marks strong edge responses. low is the minimum for weaker candidates, which are retained when linked to strong edges. These are two thresholds used together, not separate controls for dark and light pixels.",
      "This simplified Canny processes grayscale brightness changes, not colour classes. Capture checks edges around each target's known projected contour; this is not general object recognition. The Non-Maximum Suppression (NMS) thinning step is omitted, and linking weaker edges to strong ones is limited to two image sweeps.",
    ],
  },
  object_detection: {
    action: "Read object boxes, labels and confidence scores in simulated detections",
    goal: "Move from brightness edges in L16 to reading object classes, positions and scores",
    observe:
      "L16 showed where brightness changes. Here boxes show positions, labels show classes, and numbers are confidence scores. These outputs are simulated; no image-recognition model runs on the camera image",
    goals: [
      "Read the box, label and confidence of a detection",
      "Compare false detections and missed targets after changing the threshold",
      "Frame targets and check their capture indicators",
    ],
    steps: [
      "Use the supplied obj block (detect in the palette) and confidence_filter; start driving without changing their values",
      "Stop near a target, read the output boxes and labels, then change only threshold to compare retained detections",
      "Capture every target and drive to GOAL; removing every false positive is not required to clear",
    ],
    exercise:
      "Stop at one viewpoint, keep model unchanged and adjust only threshold, the minimum retained confidence score. Can removing unwanted boxes also hide a real target? Unlike the frozen comparison in L16, these simulated outputs keep fluctuating, so compare several frames. On a gamepad, Y switches between DRIVE and TUNE; RUN restarts from the initial position.",
    insight:
      "Threshold selects which detections remain; it does not make the detector understand the image better. For the same output, raising it retains fewer or the same detections and may hide real targets as well as false detections. Change model separately to compare the simulated processing time and score distribution.",
    details: [
      "A bounding box is a rectangular region; a class names the object type. An edge map alone does not tell you the class. Here boxes, classes, scores, false detections and latency are generated from known target positions and model settings. A confidence of 0.8 does not necessarily mean an 80% probability of being correct.",
      "model values 0–4 select the simulated detector settings det_n through det_x. Larger settings increase base scores and simulated processing time in this lesson. Real accuracy and speed also depend on training data, input images and hardware; a larger model is not always better. threshold only filters the generated outputs.",
    ],
  },
  joint_teleop: {
    action: "Move the shoulder and elbow and observe the arm tip",
    goal: "Relate joint angles to the resulting tip position",
    observe: "Finding tip position from joint angles is called forward kinematics",
    exercise:
      "Search for different joint configurations that place the end effector near the same point.",
    insight:
      "Moving a joint near the base also moves the arm connected beyond it. Watch the tip and consider which joint would move it toward the target.",
    goals: [
      "Identify which joint changed",
      "Relate a joint movement to tip movement",
      "Find cases where different arm shapes reach the same tip position",
    ],
    steps: [
      "Move only the shoulder and watch the downstream arm and tip",
      "Move only the elbow and compare the difference",
      "Adjust both angles to bring the tip toward a target",
    ],
    details: [
      "JointState records joint names and their positions, velocities and forces or torques. A rotating joint’s position is an angle. Joint space describes configurations through joint values; workspace describes positions at which tasks are carried out.",
      "The controller moves joints, while the task is usually described at the end effector; kinematics connects the two.",
    ],
  },
  ik_reach: {
    action: "Specify where the tip should go and let the model calculate joint angles",
    goal: "Compare choosing joint angles with choosing a tip position",
    observe:
      "This reverse calculation is inverse kinematics; a target can have multiple solutions or none",
    exercise:
      "Switch between elbow-up and elbow-down at the same target. Move the cursor beyond the workspace and near full extension, then compare the tip position, joint limits and manip indicator. If you have a Joint Teleop record, compare completion times in the results.",
    insight:
      "A tip target does not always determine one unique arm shape. Link lengths and joint motion limits can also make targets unreachable.",
    goals: [
      "Compare joint-angle control with tip-position control",
      "Find different elbow configurations for the same target",
      "Distinguish reachable and unreachable targets",
    ],
    steps: [
      "Specify a tip target and watch the joints change",
      "Switch elbow configuration while keeping the same target",
      "Move the target beyond reach and compare the result",
    ],
    details: [
      "At full extension, the tip loses an instantaneous direction of motion: this is a singular configuration. Near it, some small tip movements require large joint-angle changes. The onscreen manip value is a simplified indicator of proximity to this condition.",
      "This lesson models workspace and joint limits; it has no obstacles or collision task. The manip indicator smooths |sin(q2)| over time, so it approaches zero near a straight arm with a short display lag. A real robot also needs collision checking when selecting an IK solution.",
    ],
  },
  pick_place: {
    action: "Grasp parcels, carry each to the matching letter and colour, and release it",
    goal: "Break the task into approaching, grasping, carrying and releasing",
    observe:
      "Six correct placements finish the task; each missed parcel or wrong drop adds two seconds",
    goals: [
      "Identify the four parts of the task",
      "Match parcel letters and colours to docks A, B and C",
      "Compare the effects of grasp timing and release position",
    ],
    steps: [
      "Move the tip onto a parcel with the mouse or arrows",
      "Click, press Enter or use gamepad A to grasp; move to the matching dock",
      "Press again to release inside the dock and repeat until six parcels are sorted",
    ],
    exercise:
      "Compare grabbing early on the conveyor with grabbing later. Inspect where the tip is when you release and how escaped parcels or wrong drops affect the final time (+2 seconds each).",
    insight:
      "Reaching a parcel is only one part of moving it. You must grasp it, carry it to the destination and release it in the right place.",
    details: [
      "This lesson uses known parcel locations and distance-based grasp/release in 2D. Real robots additionally need perception, TF transforms, approach/lift/retreat poses and collision-aware planning; those are extensions, not controls or success tests in this task.",
    ],
  },
  action_builder: {
    action: "Ask the robot to drive to the goal and report its progress and result",
    goal: "Distinguish a Goal, progress Feedback and the final Result",
    observe:
      "Send one Goal to ask the robot to drive to the destination. Follow the distance updates and check the final Result",
    exercise:
      "Compare the records produced during motion and after arrival. Which information arrives repeatedly, and which marks completion?",
    goals: [
      "Identify when the server accepts the request to move",
      "Identify the goal, progress updates and final result",
      "Explain why progress updates help during a move",
    ],
    steps: [
      "Connect the round ports in the lesson. The robot waits for a Goal",
      "Press “Send Goal” once. The robot starts moving when the server accepts the Goal",
      "Follow the remaining distance (distance_remaining) in each Feedback update",
      "After arrival, find the Result and SUCCEEDED status",
    ],
    insight:
      "In L2 you asked for a single distance. Here you asked the robot to complete a trip. Feedback describes progress along the way. The Result tells you how the trip ended.",
    details: [
      "In ROS 2, an Action server accepts or rejects a Goal and can send optional Feedback while executing an accepted Goal. It also decides whether to accept a cancellation request. This lesson demonstrates acceptance, feedback and successful completion. Cancellation is not an available control here.",
    ],
  },
  behavior_tree: {
    action: "Build a branching diagram that chooses a straight route or a detour",
    goal: "Connect the result of a condition check to the action selected next",
    observe:
      "A Behavior Tree (BT) combines conditions and actions; step through it to see the decisions",
    exercise:
      "Using the same tree, move straight when the passage is open and take the detour when it is blocked, without trying the blocked straight route. Change either parent's Fallback/Sequence selection or the branch order, then check both scenes. Does the tree's SUCCESS always mean the robot reached the goal?",
    goals: [
      "Distinguish checking a condition from performing a movement",
      "Follow branches using success, failure and running statuses",
      "Use the same tree in both the open and blocked scenes",
    ],
    steps: [
      "Step through the initial tree and read each returned status and explanation",
      "Choose Fallback or Sequence for the top parent and the straight-route parent; adjust which branch comes first",
      "Test the same tree with the passage open and blocked, checking both arrival and the selected route",
    ],
    insight:
      "A successful “passage is open” check is different from completed movement. Check actual arrival and the chosen route as well as the tree’s SUCCESS status.",
    details: [
      "A parent node determines the order of the children below it. Sequence advances after a child succeeds; Fallback advances after one fails. RUNNING means that the current operation is still in progress and the parent waits.",
      "Behavior Tree (BT) parents interpret their children's return statuses. Sequence advances after SUCCESS; Fallback tries the next child after FAILURE. Both wait on RUNNING. A condition's FAILURE normally means false, not a robot fault. A Fallback can correctly return SUCCESS after a condition succeeds without performing movement; that may leave this task unfinished. The straight and detour motions are provided examples, not Nav2 or a path planner.",
    ],
  },
};

const COPY: Record<string, GuideCopy> = {
  delivery: {
    overview:
      "キーボード入力を速度指令へ変換し、ロボットへ届ける最初のミッションです。荷物を運ぶ操作の裏側では、teleopノードがTwistメッセージを継続的にpublishし、robotノードがそれをsubscribeして車輪を動かしています。",
    goals: [
      "PublisherとSubscriberの役割を区別する",
      "Twistのlinear.xとangular.zを動きと対応させる",
      "一定周期で指令を送り続ける理由を理解する",
    ],
    steps: [
      "WASD入力を速度と角速度へ変換する",
      "/robot/manual_control/cmd_velへTwistメッセージをpublishする",
      "ロボットが指令を受け取り、位置と向きを更新する",
    ],
    exercise:
      "前進キーを押し続ける操作と、壁の近くで短く押して止まる操作を比べましょう。移動の間に停止すると、所要時間と衝突しやすさはどう変わりますか。",
    insight:
      "ROS 2では操作方法とロボット本体をTopicで分離できます。同じロボットでキーボード、ゲームパッド、自律走行を切り替えて使えるのはこのためです。",
  },
  follower: {
    overview:
      "自分でロボットを操縦し、動くリーダーを追いかけます。距離が55〜130pxの範囲にいた時間が合計8秒になるとクリアです。範囲を外れている間は進捗が止まりますが、それまでの時間は失われません。",
    goals: [
      "PoseとTwistの違いを説明する",
      "リーダーとの距離を見て進行方向を決める",
      "操作による速度指令と追従の進捗を対応させる",
    ],
    steps: [
      "リーダーの位置と追従範囲を確認する",
      "前進・後退・旋回で範囲内に入る",
      "距離と進捗を見ながら追いかけ、合計8秒を達成する",
    ],
    exercise: "範囲の内側寄りと外側寄りを追走し、リーダーが曲がるときに必要な操作を比べましょう。",
    insight:
      "このゲームの操縦は手動です。自律追従では、リーダーと自分のPoseから距離・向きの誤差を求め、それを速度指令へ変換する制御を追加できます。",
  },
  lidar_explorer: {
    overview:
      "LiDARの距離データを読み、見えない障害物を避けながら探索します。LaserScanは多数の距離値を角度順に並べたメッセージで、前方・左右の最短距離を比較するだけでも反応型の自律走行を作れます。",
    goals: [
      "LaserScanの角度と距離配列を読み取る",
      "現在のスキャンで見える壁と見えない領域を区別する",
      "距離の観測を手動の進路選択に使う",
    ],
    steps: [
      "/scanから周囲の距離を受信する",
      "壁との距離を見て進む方向を選ぶ",
      "自分で前進・旋回し、3つのデータを集めてGOALへ向かう",
    ],
    exercise: "同じ経路で壁から大きく距離を取って走り、探索時間と衝突回数を比べましょう。",
    insight:
      "高度な地図がなくても現在のセンサー値に応じて動くことで衝突リスクを減らせますが、安全を保証するものではありません。",
  },
  patrol: {
    overview:
      "監視ロボットを避けながら3つの端末を作動させ、出口へ向かうミッションです。端末を1つ作動させるごとに敵が減速し、3つ目で停止します。Topicによる観測、Serviceの要求・応答、Lifecycleの状態管理を対応させます。",
    goals: [
      "TopicとServiceの使い分けを理解する",
      "Lifecycleノードの状態遷移を説明する",
      "複数ノードからなるシステムを俯瞰する",
    ],
    steps: [
      "監視状態と位置情報をTopicで観測する",
      "端末に近づき、Serviceの要求・応答ログと敵の減速を確認する",
      "3つ目の端末で敵が停止したら出口へ向かう",
    ],
    exercise:
      "3つの端末を巡る順番を変え、移動時間や監視にさらされる時間を比べましょう。各端末の効果は共通で、巡回経路の選び方が変わります。",
    insight:
      "実際のロボットは一枚岩ではありません。センサー、判断、アクチュエーターを個別ノードとして管理すると故障時の切り分けが容易になります。",
  },
  racing: {
    overview:
      "自分で操縦とブーストを使い、各周でCP1→CP2→CP3を順に通過して3周します。1Pは完走でクリアし、1位で★3、2位で★2、3位で★1です。自動制御の対戦相手は経由点を追従します。手動の走行とAIの経路追従を見比べましょう。",
    goals: [
      "PathとOdometryの関係を理解する",
      "速度と旋回安定性のトレードオフを知る",
      "手動操作とAIの経路追従を区別する",
    ],
    steps: [
      "前進と旋回でコースを走る",
      "各周で3つのチェックポイントを順番に通過する",
      "直線でブーストを使い、3周のタイムと順位を比較する",
    ],
    exercise:
      "ブーストを使わない走行と、直線でブーストを使う走行のタイムを比べましょう。コース外での減速やチェックポイントの通過も確認します。",
    insight:
      "最速の指令が最速の走行になるとは限りません。観測誤差や制御周期を含めて安定する速度を選ぶ必要があります。",
  },
  robo_soccer: {
    overview:
      "複数ロボットがボールとゴールの位置を共有して得点を狙います。各ロボットは同じ世界を別々の視点から観測し、Topicを通して状況を共有します。",
    goals: [
      "複数ノードで状態を共有する方法を知る",
      "Pose情報から行動目標を作る",
      "協調ロボットの役割分担を考える",
    ],
    steps: [
      "ボールと各ロボットのPoseを受信する",
      "攻撃・守備の目標位置を決定する",
      "各ロボットへ個別の速度指令を送る",
    ],
    exercise: "相手の難易度を変え、追跡・守備・シュートの動きを観察しましょう。",
    insight: "協調では個々の最適行動より、チーム全体の情報共有と役割設計が重要になります。",
  },
  treasure_map: {
    overview:
      "未知の迷路を走りながら地図を作り、宝物を回収します。このゲームはロボットの位置と向きが既知であると仮定し、LiDARで観測したセルを未知・壁・通路の地図へ反映します。",
    goals: [
      "OccupancyGridの意味を理解する",
      "観測と自己位置を組み合わせる",
      "探索と地図作成の関係を知る",
    ],
    steps: [
      "LiDARで障害物までの距離を測る",
      "自己位置を基準に観測を地図へ統合する",
      "未探索領域を選んで移動する",
    ],
    exercise:
      "地図に載った通路を再訪する場合と、新しい通路を探索する場合で既知セルの割合を比べましょう。この簡略地図では、既知セルを再観測しても信頼度を更新しません。",
    insight:
      "このゲームはセルを未知・壁・通路として保存します。確率的な地図の更新や、地図と自己位置を同時に推定する処理は、実際のSLAMへ発展させるときの要素です。",
  },
  tag_chase: {
    overview:
      "追跡ロボットから逃げ続けるリアルタイムミッションです。複数のPoseと速度指令が高頻度に更新され、遅延の少ない通信と予測的な行動が重要になります。",
    goals: [
      "Pose Topicをリアルタイムに扱う",
      "相手の進行方向を予測する",
      "複数ロボットの名前空間を理解する",
    ],
    steps: [
      "追跡者と逃走者の位置を受信する",
      "接近方向と逃げられる空間を評価する",
      "次の安全位置へ速度指令を出す",
    ],
    exercise:
      "障害物の周りで進行方向を変え、追跡者を迂回させて距離を確保しましょう。現在位置だけを見る方法と、相手の動きも予測する方法で生存時間を比較しましょう。",
    insight: "動く対象への対応では、現在の観測だけでなく少し先の状態を予測することが有効です。",
  },
  sumo_battle: {
    overview:
      "相手を土俵の外へ押し出しつつ、自分は境界を越えないように制御します。接触、境界検出、攻撃方向を同時に扱う反応型ロボットの課題です。",
    goals: [
      "土俵の中心からの距離と場外の危険を対応させる",
      "手動操作で攻撃と境界回避を両立する",
      "AIの接近・予備動作・突進・回復を区別する",
    ],
    steps: [
      "相手と土俵境界を検出する",
      "相手の予備動作と突進を観察する",
      "前進・旋回・ブーストで相手を押し出す",
    ],
    exercise:
      "同じ難易度で、中央を保つ操作と境界近くまで攻める操作を比べましょう。数回ずつ対戦し、勝敗を記録します。",
    insight: "単純な行動でも、状態と優先順位を明示すると予測可能で調整しやすいロボットになります。",
  },
  battery_rush: {
    overview:
      "荷物の配達と、1か所のドックでの充電を両立するミッションです。/robot/battery_stateとHUDで残量を確認し、いつ配達を続け、いつドックへ戻るかを自分で判断・操縦します。25%未満で警告が出ますが、自動帰還はしません。",
    goals: [
      "BatteryStateを行動判断へ利用する",
      "距離と消費量から余裕を見積もる",
      "安全制約を含む計画を考える",
    ],
    steps: [
      "現在のバッテリー残量を観測する",
      "配達先と充電ドックまでの距離を見積もる",
      "残量が尽きる前にドックへ戻る",
    ],
    exercise: "早めにドックへ戻る走行と、配達を続けてから戻る走行で、配達数と残量を比べましょう。",
    insight: "実機では電力、温度、通信品質などの制約も行動計画の一部です。",
  },
  robo_kitchen: {
    overview:
      "注文の次に必要な食材がベルトに流れてきます。手先の目標位置を操作し、食材をつかんで皿へ運びます。逆運動学で手先の目標から関節角を求めるアーム操作を体験します。",
    goals: [
      "手先目標・逆運動学・把持の流れを理解する",
      "JointStateと手先Poseを対応させる",
      "作業手順を失敗から回復できる形で設計する",
    ],
    steps: [
      "注文とベルト上の食材位置を確認する",
      "手先の目標Poseと関節角を計算する",
      "把持・移動・配置を順番に実行する",
    ],
    exercise:
      "ベルトの手前側と奥側で食材をつかみ、動く食材に合わせて手先目標を調整してみましょう。運んだ食材は皿の上で放します。",
    insight:
      "このゲームでは食材の位置が与えられ、操作した手先目標から関節角を求めます。実機では、この目標を得るための認識や座標変換も必要になります。",
  },
  swarm_rescue: {
    overview:
      "役割の異なる複数ロボットが情報を共有し、遭難ロボットを救助します。Scout、Carrier、Relayがそれぞれの得意な仕事を担当する分散システムです。",
    goals: [
      "マルチロボットの役割分担を理解する",
      "共有Topicでチーム状態を同期する",
      "一台の故障に強い構成を考える",
    ],
    steps: [
      "Scoutが地図と対象位置を発見する",
      "Relayが通信を維持して情報を中継する",
      "Carrierが位置情報を使って救助する",
    ],
    exercise:
      "Scout・Carrier・Relayを切り替え、操作していない2台が自動で働く様子を見ましょう。発展として、1台がすべての役割を担うとどう変わるか、思考実験で長所と弱点を整理します。",
    insight:
      "分散システムでは、能力を分けるだけでなく、情報が届かない場合の振る舞いも設計対象になります。",
  },
  pubsub_builder: {
    overview:
      "送る側（Publisher）から受け取る側（Subscriber）へ、速度の指令を繰り返し送ります。ロボットが進み、ゴールで止まる様子を見ましょう。",
    goals: [
      "送る側と受け取る側を画面で見分ける",
      "青い線で速度の指令が届く向きを確かめる",
      "接続前後でメッセージと動きがどう変わったか説明する",
    ],
    steps: [
      "左右の青い丸を順にタップするか、ドラッグでつなぐ",
      "Topic「/cmd_vel」を流れる点を見る。点1つが速度の指令1件を表す",
      "走行中は0.8 m/sが繰り返し届き、ゴールでは0 m/sが届くことを確かめる",
    ],
    exercise:
      "走行中とゴールで、/cmd_velの記録を比べましょう。ロボットを止めたのはどの指令でしょうか？",
    insight:
      "Publisherは速度の指令をTopic「/cmd_vel」に送ります。Subscriberが受け取った指令に応じて、ロボットは進んだり止まったりします。",
    details: [
      "ポートを手でつなぐのは、この教材で通信相手を確かめるための操作です。実際のROS 2ではノード同士が自動で相手を見つけます。Topicで通信するには、名前と型の一致に加えて、QoS（通信の設定）の互換性も必要です。",
      "送信の間隔は配信側のプログラムが決めます。この教材では点を目で追えるように、0.5秒に1回（2 Hz）Twistを送ります。7.5秒間に0.8 m/sの指令を15回、最後に停止の指令を1回送ります。",
      "Pub/Subの疎結合性により、記録・可視化・制御ノードを後から追加できます。",
    ],
  },
  service_builder: {
    overview:
      "「ゴールまであと何m？」と聞く側と答える側を体験します。半分進んだら、今の距離をどう確かめますか？",
    goals: [
      "質問（要求）と返事（応答）の向きを見分ける",
      "移動の前後で2つの返事を比べる",
      "距離を定期的に知らせる方法を考える",
    ],
    steps: [
      "青い線の下の黄色い丸をつなぎ、「距離を聞く」を押す",
      "6.0 mと出たら「答えを返す」を押す。返事の向きを見るため、初回だけ手動で送る",
      "「半分まで進む」を押し、青い線と最初の返事を見る",
      "「待ってみる」（3秒）か「もう一度聞く」を選ぶ",
      "2つの返事を比べ、距離を定期的に知らせる方法を選んで「L2を完了」を押す",
    ],
    exercise: "走行中に距離を何度も自動で知らせるなら、どうしますか？",
    insight:
      "同じ2つのNodeの間に2本の線があります。黄色のService「/get_distance」には質問と返事が、青いTopic「/cmd_vel」には速度の指令が流れます。",
    details: [
      "質問するのは /command_node のClientです。教材独自のService「/get_distance」（rsq_interfaces/srv/GetDistance）を使います。通常は /robot_node のServerがプログラムで応答します。初回の「答えを返す」は教材用の操作です。",
      "要求では、距離を知りたい目的地をtarget（string）に「goal」と指定します。応答のdistance_m（float32）にメートル単位の距離が入って返ると、1回の問い合わせが終わります。",
      "「半分まで進む」では、L1と同じ /cmd_vel に1.0 m/sの指令を6回、停止の指令を1回送ります。青い線の点1つが指令1件です。送信間隔は教材のプログラムで0.5秒に1回（2 Hz）に設定しています。",
    ],
  },
  tf_puzzle: {
    overview:
      "位置を表す数値には、「どこを原点に、どちらを向いて測ったか」という基準が必要です。この基準を座標系と呼びます。センサーの観測点をロボット側の座標系で表し、壁に重なるよう設定を調整します。",
    goals: [
      "位置を表すには基準が必要だと説明する",
      "観測点を平行にずらす設定と回す設定を見分ける",
      "1つずつ設定を変え、点の位置と壁を比べる",
    ],
    steps: [
      "観測点が壁からどちらにずれているか見る",
      "tx・ty（位置のずれ）とyaw（向き）を1つずつ変える",
      "点が壁に重なるか確かめ、/tf_staticの変換の記録を見る",
    ],
    exercise:
      "yawだけを変えたときと、txまたはtyだけを変えたときを比べましょう。点群を回転させる値と、平行に移動させる値を説明してみましょう。",
    insight:
      "距離を正しく測っていても、座標系の関係が違えば点は違う場所に表示されます。ここで変えるのは変換の設定で、センサーの実際の取り付け位置ではありません。",
    details: [
      "この教材ではbase_linkがロボット側、laserがセンサー側の座標系です。平行移動tx・tyと回転yawで両者の関係を表します。データのframe_idは、その数値がどの座標系で表されているかを示します。",
      "値が正しくても座標系を間違えるとロボットは誤動作します。frame_idはデータの一部です。",
    ],
  },
  feedforward_controller: {
    overview:
      "「どれくらいの速さで、何秒動かすか」を決め、正三角形を描きます。距離は速度×時間、回転角は角速度×時間で求められます。角速度は1秒あたりに向きが変わる量です。",
    goals: [
      "距離と速度から直進の時間を決める",
      "角度と角速度から回転の時間を決める",
      "直進と回転を3回繰り返し、軌跡を三角形と比べる",
    ],
    steps: [
      "1.4mを進む時間を「1.4÷速度」で求め、linear（速度）とduration（秒）に入れる",
      "正三角形の角では進む向きを左へ120°変える。angular（角速度）とdurationを決める",
      "直進と回転を3回並べてRUNし、始点へ戻るか確かめる",
    ],
    exercise:
      "直進の速度だけを2倍にすると、同じ距離を進む時間はどうなるでしょうか。時間を計算し直し、軌跡を比べてみましょう。",
    insight:
      "この方法は、実際に進んだ距離を確認せず、決めた時間で動作を終えます。速度と時間の関係が分かれば動きを予想できます。",
    details: [
      "回転には向きの変化を表す角度を使います。三角形の内角は60°ですが、進行方向は120°変わります。角速度がrad/s表示なら120°＝2π/3 rad（約2.09 rad）として、角度÷角速度で時間を求めます。",
      "センサーを見ないため、すべての辺は速度と時間のモデルが正しいことに依存します。",
    ],
  },
  feedforward_mission: {
    overview:
      "直進する時間と曲がる時間を組み合わせ、壁を避けてゴールを目指します。まず最初の直進だけを調整し、どこから曲がり始めるかを見ます。各動作は指定した時間で終わります。",
    goals: [
      "直進と旋回を必要な順に並べる",
      "動かす時間と曲がり始める位置を対応させる",
      "時間で止める方法の特徴を説明する",
    ],
    steps: [
      "壁を避けるため、どこまで直進してから曲がるか考える",
      "linear（直進速度）・angular（角速度）・duration（秒）を設定してRUNする",
      "同じ場所からやり直し、1つの時間だけ変えて軌跡を比べる",
    ],
    exercise:
      "一つの直進区間の速度を変え、同じ距離を進むようにdurationを計算し直しましょう。経路と壁を避けられるかどうかを比較します。",
    insight:
      "直進時間を変えると、曲がり始める場所も変わります。この教材では、壁や現在位置を見て動作を自動で修正することはありません。",
    details: [
      "このLessonは外乱のない理想的な動きを使います。実機ではモデルの誤差や外乱でずれることがあり、時間だけで動く開ループ制御は測定結果からそのずれを修正しません。",
    ],
  },
  feedback_controller: {
    overview:
      "今度は「何秒たったか」ではなく、「どれだけ進んだか」を見て止めます。移動情報から距離や向きの変化を推定するしくみをOdometry（オドメトリ）と呼びます。距離と角度を決めて、同じ正三角形を描いてみましょう。",
    goals: [
      "移動量の推定を使う停止条件を説明する",
      "距離1.4mと回転角120°で三角形を組み立てる",
      "同じ距離で速度だけを変え、時間と終点を比べる",
    ],
    steps: [
      "go_straightにdistance（距離）1.4mと正のvelocity（速度）を設定する",
      "turn_leftで左へ120°向きを変える",
      "3辺分を並べてRUNし、速度だけを変えて同じ開始位置から比べる",
    ],
    exercise:
      "distanceを1.4mに固定し、velocityを0より大きい範囲で変えましょう。終点と、そこへ着くまでの時間はそれぞれどう変わるでしょうか。",
    insight:
      "目標の移動量に達したら止まるため、速度を変えても同じ距離を目指します。この教材では推定に誤差を加えていません。",
    details: [
      "Topic /robot/odometry/odometryには、位置・向きと速度を表すnav_msgs/msg/Odometry形式のデータが流れます。移動量の推定と停止条件を対応させて確認できます。",
      "フィードバックを各動作の終了判定に使います。ここではシミュレーションの位置と向きを誤差のないOdometryとして扱い、車輪の滑りや計測誤差は再現しません。位置誤差に比例して速度を連続調整する制御は行いません。",
    ],
  },
  feedback_mission: {
    overview:
      "直進する距離と曲がる角度を指定し、壁のあるコースを走ります。各動作は、移動量の推定が目標に達したときに終わります。まず1つの直進距離を変え、曲がり始める位置を比べましょう。",
    goals: [
      "距離と角度を指定して動作を組み立てる",
      "距離の変更と曲がり始める位置を対応させる",
      "時間で終える方法との違いを説明する",
    ],
    steps: [
      "コースに合わせ、最初の直進のdistance（距離）を決める",
      "曲がるangle（角度）を決め、RUNで動きを見る",
      "同じ開始位置から試し、1つの距離や角度だけ変えて比べる",
    ],
    exercise:
      "distanceとangleを変えずにvelocityやyawrateだけを変え、同じ位置で各ブロックが終了するか確認しましょう。",
    insight:
      "移動量で止められても、障害物の場所が自動で分かるわけではありません。壁を避ける順序と距離は、コースを見て自分で組み立てます。",
    details: [
      "シミュレーションの位置と向きを誤差のないOdometryとして扱い、外乱も加えていません。フィードバックを各動作の終了判定に使い、経路のずれや速度を位置誤差に応じて連続修正する処理は行いません。",
    ],
  },
  lidar_avoidance: {
    overview:
      "光で距離を測るセンサーLiDARの観測を使い、前進・旋回・停止を選びます。thresholdは、行動を切り替える距離の境目（閾値）です。この値を変え、壁にどれくらい近づくと動きが変わるか確かめます。",
    goals: [
      "前方・左右の距離とロボットの動きを対応させる",
      "切り替えの距離を変え、行動の違いを比べる",
      "壁を避けることと目的地へ到着することを区別する",
    ],
    steps: [
      "RUNして、前方・右・左の距離を観察する",
      "threshold（切り替えの距離）だけを変える",
      "同じ開始位置から、どこで曲がるか、止まるかを比べる",
    ],
    exercise:
      "thresholdを小さくした場合と大きくした場合で、壁との間隔と通れる場所を比べましょう。障害物を避けるだけで、必ずゴールに着くでしょうか。",
    insight:
      "近い障害物への反応だけでは、行き止まりや同じ動きの繰り返しに入る場合があります。道筋を先に決める経路計画とは役割が異なります。",
    details: [
      "Topic /robot/lidar/scanには、角度ごとの距離をまとめたsensor_msgs/msg/LaserScan形式のデータが流れます。この教材では前方・右・左の範囲ごとの最小距離を使います。",
      "この教材では、前方の最小距離がthresholdより大きければ前進します。それ以外では右が近ければ左旋回、次に左が近ければ右旋回し、どれにも当てはまらなければ停止します。左右とも近ければ左旋回が優先されます。",
      "距離閾値は衝突リスクと行動可能範囲を同時に変えます。実機では速度に応じて閾値を変える設計も有効ですが、それだけで安全を保証するものではありません。",
    ],
  },
  param_tuner: {
    overview:
      "設定値（Parameter）を変えて、走り方の違いを確かめます。まず初期値で走らせ、次に速度の上限などを1つだけ変えます。値の変更はブロックの数値欄で行います。",
    goals: [
      "設定値とロボットの動きの関係を見つける",
      "同じ条件で1つの設定だけ変えて比べる",
      "速度を上げると曲がりやすさも変わることを確かめる",
    ],
    steps: [
      "drive_paramsブロックを初期値のままRUNする",
      "max_speed（速度上限）など、1つの数値だけ変える",
      "同じ開始位置から試し、曲がる位置や衝突の有無を比べる",
    ],
    exercise:
      "初めの値と変更した値で、同じコースを走らせましょう。速さだけでなく、曲がれるか、壁にぶつからないかも比べます。",
    insight:
      "1つずつ変えると、どの設定が結果に関係したかを考えやすくなります。速い設定が、いつも早いゴールにつながるとは限りません。",
    details: [
      "この教材では走行中にも値を変更でき、変更内容は/parameter_eventsに記録されます。実機のros2 param setによる設定変更を模した操作です。画面のターミナルは観察用で、設定値はブロックから変えます。",
      "調整では変更前の値と結果を記録することが重要です。感覚だけで複数値を同時に変えると原因が分からなくなります。",
    ],
  },
  mapping_mission: {
    overview:
      "ロボットを動かし、周囲までの距離を地図へ記録します。地図のマスが「まだ分からない」「空いている」「障害物がある」に変わる様子を見ます。この教材では、ロボットの位置と向きは分かっているものとして扱います。",
    goals: [
      "地図の未知・空き・障害物を見分ける",
      "センサーが見た場所だけ地図が更新されることを確かめる",
      "走る場所を変え、地図に残る空白を比べる",
    ],
    steps: [
      "ロボットを動かし、センサーが届く範囲を見る",
      "観測した距離に応じて地図のマスが変わる様子を見る",
      "まだ調べていない場所へ進み、地図の完成度を確かめる",
    ],
    exercise: "部屋の中央だけを走る場合と壁沿いを走る場合で、地図の完成度を比較しましょう。",
    insight:
      "まだ観測していない場所は、空いていると判断できません。地図を作るために、どこへ移動して観測するかが重要です。ここでは地図作成と自己位置の同時推定は行いません。",
    details: [
      "このLessonはロボットの位置と向きを既知として地図を更新します。SLAM（Simultaneous Localization and Mapping：自己位置推定と地図作成の同時推定）で扱う、地図とロボットの位置・向きを互いに関連付けて推定する処理は含みません。",
    ],
  },
  localization_mission: {
    overview:
      "よく似た部屋がある地図で、ロボットがどこにいるかを考えます。小さな点（粒子）は、あり得る位置と向きの候補です。壁までの距離を観測すると、地図に合う候補へ絞られる様子を見ます。",
    goals: [
      "粒子を位置と向きの候補として読む",
      "似た部屋では候補が複数残ることを確かめる",
      "特徴のある壁を観測したとき、候補がどう変わるか説明する",
    ],
    steps: [
      "2つの部屋に分かれた粒子の集まりを見る",
      "★で示した特徴のある壁が見える位置へ移動する",
      "壁までの距離に合う候補へ絞られる様子を見る",
    ],
    exercise:
      "よく似た部屋に残る2つの候補を観察し、★で示した特徴的な壁が見える位置へ移動しましょう。予測した距離と観測した距離が候補をどう区別するかを比べます。Gは粒子を配置し直す操作で、機体は移動しません。",
    insight:
      "特徴のある壁までの距離は、似た場所の候補を区別する手掛かりになります。粒子が集まっただけで、必ず正しい位置だとは限りません。★は人のための目印で、ロボットは距離を使います。",
    details: [
      "MCL（Monte Carlo Localization）は、位置と向きの候補を多数の粒子で表す方法です。移動で候補を動かし、観測に合う候補の重みを大きくして、次の候補を選び直します。この選び直しを再サンプリングと呼びます。",
      "粒子の分布は、位置と向きの推定についての不確かさを表します。このLessonは600粒子で固定し、Nav2のAMCL（Adaptive Monte Carlo Localization）のような粒子数の適応的調整は行いません。★は学習者向けの目印で、フィルタが使うのは壁までの距離です。",
    ],
  },
  navigation: {
    overview:
      "地図上で目的地と到着時の向きを指定し、ロボットを走らせます。まず通る道筋（経路）を決め、その経路に沿うように動きます。計画した線と、実際に通った跡を見分けましょう。",
    goals: [
      "目的地と、そこへ向かう経路を区別する",
      "経路を決める処理と経路に沿って動く処理を区別する",
      "目的地の向きを変えたとき、到着後の動きを比べる",
    ],
    steps: [
      "マウスでドラッグ、矢印で位置を決めてEnter／Spaceを押しながら矢印、または左スティック／十字で位置を決めてAを押しながら向きを指定し、離して/goal_poseへ送る（カーソルでの向き指定中はEsc／Bで取消）",
      "A*の経路/planと、走行中の速度指令/cmd_velを観察する",
      "移動か回転が必要なゴールを5回達成する（すでに満たしているゴールは加算なし）",
    ],
    exercise:
      "毎回リセットしてから、同じゴール位置に異なる向きを指定しましょう。計画される経路は同じで、到着後のその場回転が変わることを観察しましょう。",
    insight:
      "目的地の位置は行き先、向きは到着後にどちらを向くかを指定します。この教材は経路計画と走行を簡略化しており、Nav2（Navigation2）そのものは動かしません。",
    details: [
      "経路探索にはA*（A-star search）を使います。到達済みのコストと、残りの見込みのコストを使って道を探す方法です。走行側では経路の少し先の点へ向かう速度指令を更新します。",
      "このLessonはゴールを送ったときに経路を計画し、走行中は速度指令を更新します。ゴールの向きは到着後のその場回転に使います。実際のナビゲーションでは、障害物や自己位置の変化に応じて経路を再計画する構成もあります。",
    ],
  },
  image_processing: {
    overview:
      "果物とカップの画像を拡大すると、小さな色のマスが並んでいます。この1マスが画素（ピクセル）です。まず色のマスを見つけ、次に赤・緑・青を調整して色をつくります。灰色の濃淡にした画像や、ざらつきを減らした画像とも比べ、画像処理の入り口を体験しましょう。",
    goals: [
      "画素と呼ばれる小さな色のマスが集まって画像になると説明する",
      "赤・緑・青の値で色をつくり、カラーと灰色の濃淡を比べる",
      "ぼかしが、加えたノイズと残したい細部にどう作用するか比べる",
    ],
    steps: [
      "「画像を拡大」で画像の一部を選び、1つずつの色のマスを見る",
      "「色をつくる」で画像の色を選ぶか、赤・緑・青のスライダーを動かす",
      "「白黒にする」で、カラーと灰色の濃淡で表した画像の同じ場所を比べる",
      "「ノイズを減らす」で弱いぼかしと強いぼかしを比べ、「比較を終える」を押す",
    ],
    exercise:
      "青いカップと黄色いレモンの境目を拡大してみましょう。次に、赤255・緑255・青0で何色になるか、予想してから試します。ノイズの場面では、模様のない背景と布の細い縞模様を比べます。強くぼかすと、両方が見やすくなるでしょうか。",
    insight:
      "数値を変えると、画像の見え方が変わります。色の違いをなくす処理と、ノイズを減らす処理は別です。近くの画素の値を混ぜるぼかしは、ノイズだけでなく、残したい細部にも作用します。",
    details: [
      "pixelはpicture elementに由来する言葉です。この教材の画像は横220×縦160、合計35,200個の画素からなります。この拡大表示は、元の画素を大きく見せるもので、元の画像にない細部を新たに増やすものではありません。",
      "RGBはRed, Green, Blue（赤・緑・青）の略です。画面では光を組み合わせるため、絵の具を混ぜる場合とは異なります。ここでは赤255・緑255・青0で黄色になります。各成分を8ビット、0から255の整数で表すので、色の情報は3成分で合計24ビットです。透明度を保存する場合、その情報は色の3成分とは別です。",
      "グレースケールは白と黒の2色だけでなく、その間の灰色の濃淡も使います。ここでは0.299R + 0.587G + 0.114Bから求めた1つの値で表します。色の違いは失われ、違う色が同じ灰色になることもあります。この変換自体がノイズを減らすわけではありません。",
      "果物・カップ・布の画像は、写真調に生成した教材用画像で、実機のカメラ撮影ではありません。比較のためにノイズを加えています。実際の細かな変化には、残したい質感や模様もあります。ガウシアン平滑化は近い画素ほど大きな重みで平均する処理で、sigma（シグマ）は重みの広がりを表します。ノイズと細部を見分けたり、元の画像を完全に復元したりする処理ではありません。",
    ],
  },
  edge_detection: {
    overview:
      "L15で扱った明るさとぼかしを使い、明るさが急に変わる場所（エッジ）を取り出します。物の外周だけでなく、模様や影の境目もエッジになります。「標準」のまま走行でき、調整したいときは画像を固定して比べられます。",
    goals: [
      "物の境目・模様・影にある、画像の明るさの変化を見つける",
      "同じ画像で、エッジを残す基準とぼかしを別々に変えて比べる",
      "捕捉の表示を確認して5つの対象を集める",
    ],
    steps: [
      "調整するときは「画像を固定して比べる」を選び、「細かな変化も拾う」「標準」「検出を絞る」を切り替える",
      "エッジを残す基準はそのままに、「なめらかにする強さ（L15）」だけを変え、ざらつきと物の境目を比べる",
      "「走行に戻る」でカメラに対象を収め、5つすべての捕捉を確認したらGOALへ進む",
    ],
    exercise:
      "画像を固定し、「検出を絞る」で消えそうな線を予想してから試しましょう。残したい物の境目も消えるでしょうか。「標準」に戻してぼかしだけを変えます。その後「走行に戻る」で距離や見る向きを変え、同じ設定の結果を比べましょう。",
    insight:
      "ぼかしは近くの画素の値を混ぜ、エッジの検出基準は明るさの変化をどこまで残すかを決めます。どちらも必要な線の意味を判断する処理ではありません。見る距離や向きも結果を変えるため、設定の影響と分けて確かめましょう。",
    details: [
      "Cannyはエッジ検出の方法です。検出の境目となる値（閾値）は、画素の明るさ自体ではなく、明るさが変化する強さに対する基準です。「検出を絞る」は2つの基準をともに上げる設定で、物の輪郭を選び分ける処理ではありません。先にぼかすとノイズの反応を減らせますが、強すぎると残したい境目も弱くなります。",
      "「数値としくみを詳しく」ではlowとhighを個別に調整できます。high以上の反応を強いエッジとし、low以上の弱い候補は、強いエッジにつながるものを残します。2つの閾値を組み合わせるしくみで、暗い画素と明るい画素を別々に選ぶ数値ではありません。",
      "簡略版Cannyが扱うのはグレースケールの明るさの変化で、色の分類は行いません。捕捉は既知の対象位置から求めた輪郭付近のエッジで判定するため、一般的な物体認識ではありません。輪郭を細くする非最大値抑制（NMS：Non-Maximum Suppression）を省き、強いエッジにつながる弱い候補を残す処理も、画像の2回の走査に限定しています。",
    ],
  },
  object_detection: {
    overview:
      "L16では明るさの境目を取り出しました。ここでは「何が、どこにあるか」を示す物体検出の出力を読みます。枠が位置、ラベルが種類、数値が信頼度スコアです。表示する基準を変え、残る枠と消える枠を比べましょう。検出結果は模擬生成しており、画像認識モデルは実行していません。",
    goals: [
      "検出枠・種類・信頼度スコアを読み取る",
      "表示する基準を変え、誤検出と見逃しを比べる",
      "対象を画面に収め、捕捉の表示を確かめる",
    ],
    steps: [
      "用意されたobj（パレット名detect）とconfidence_filterのまま、値を変えずに走行する",
      "対象の近くで止まり、枠とラベルを読んでから、thresholdだけ変えて残る検出を比べる",
      "全ターゲットを捕捉してGOALへ進む（誤検出の除去自体はクリア条件ではない）",
    ],
    exercise:
      "同じ位置で止まり、modelを変えずにthreshold（残す信頼度スコアの下限）だけを調整します。不要な枠を減らすと、本当の対象も消えるでしょうか。L16の固定画像比較とは異なり、模擬検出結果は毎回揺らぐので何度か見比べます。ゲームパッドはYで走行（DRIVE）と調整（TUNE）を切り替えます。RUNで最初の位置からやり直せます。",
    insight:
      "thresholdは出力に残す結果を選ぶ基準で、検出器の理解を改善するものではありません。同じ出力なら、値を上げるほど残る検出は減るか同じになり、誤検出と一緒に本当の対象も除く場合があります。modelは別に変え、模擬処理時間とスコアの変化を比べましょう。",
    details: [
      "Bounding Boxは物体を囲む矩形、クラスは物体の種類です。エッジを囲むだけで種類がわかるわけではありません。この教材の枠・種類・信頼度・誤検出・処理時間は、既知の対象位置とmodel設定から生成します。信頼度が0.8でも、正解する確率が必ず80%という意味にはなりません。",
      "modelの0〜4は、模擬検出器の設定det_n〜det_xに対応します。この教材では大きい設定ほど基準スコアと模擬処理時間が増えます。実機の精度や速度は学習データ・入力画像・計算機にも左右され、大きいモデルが常に優れるとは限りません。thresholdは生成後の出力を選別します。",
    ],
  },
  joint_teleop: {
    overview:
      "肩と肘の角度を動かし、アームの先端がどこへ移動するかを見ます。まず肩だけ、次に肘だけを変えて比べましょう。関節の角度から先端の位置を求める考え方を順運動学と呼びます。",
    goals: [
      "肩と肘のどちらを動かしたかを見分ける",
      "関節の動きと先端の移動を対応させる",
      "同じ先端位置に異なる腕の形で届く場合を探す",
    ],
    steps: [
      "肩だけを動かし、その先の腕と先端の動きを見る",
      "肘だけを動かし、肩のときとの違いを比べる",
      "2つの角度を調整して、先端を指定の場所へ近づける",
    ],
    exercise: "同じ手先位置を作れそうな複数の関節姿勢を探してみましょう。",
    insight:
      "根元に近い関節を動かすと、その先につながる腕全体も動きます。先端だけを見ながら、どの関節を動かせばよいか考えてみましょう。",
    details: [
      "JointStateは関節の名前と位置・速度・力またはトルクを表すメッセージです。回転する関節の位置は角度で表します。「関節空間」は関節の値で姿勢を表す見方、「作業空間」は先端などの位置で作業を考える見方です。",
      "アームは関節を動かしますが、作業では手先の位置を考えます。この二つをつなぐのが運動学です。",
    ],
  },
  ik_reach: {
    overview:
      "今度は先端を置きたい場所を指定し、必要な関節角を計算してもらいます。これを逆運動学（Inverse Kinematics）と呼びます。同じ場所へ届く腕の形が複数ある場合や、届かない場所があることを確かめます。",
    goals: [
      "関節角を指定する操作と、先端位置を指定する操作を比べる",
      "同じ目標へ届く肘の向きの違いを見つける",
      "腕が届く範囲と届かない範囲を見分ける",
    ],
    steps: [
      "先端の目標位置を指定し、関節角の変化を見る",
      "同じ目標で肘の向きを切り替える",
      "目標を腕が届く範囲の外へ動かし、結果を比べる",
    ],
    exercise:
      "同じ目標で肘の向きを切り替えましょう。カーソルを作業領域の外や腕が伸び切る付近へ動かし、手先の位置・関節制限・manipの値を比べてください。Joint Teleopの記録があれば結果画面で所要時間も比較できます。",
    insight:
      "先端の目標だけでは、腕の形が1つに決まるとは限りません。腕の長さや関節が動ける範囲によって、届かない目標もあります。",
    details: [
      "腕が伸び切ると、手先を瞬間的に動かせない方向が生じます。これが特異姿勢です。その近くでは、手先を少し動かすために大きな関節角の変化が必要な方向があります。画面のmanipは、この状態への近さを見る簡易指標です。",
      "このLessonは作業領域と関節制限を扱い、障害物との衝突課題はありません。manipは|sin(q2)|を時間方向に平滑化した表示で、少し遅れて値が変わり、腕が伸び切る付近で0に近づきます。実機でIKの解を選ぶ際には、周囲との衝突も確認する必要があります。",
    ],
  },
  pick_place: {
    overview:
      "アームで荷物をつかみ、同じ文字と色の置き場へ運んで放します。「近づく・つかむ・運ぶ・放す」の順序とタイミングを確かめましょう。6個の仕分けで完了し、取り逃しや誤った場所での解放には2秒ずつ加算されます。",
    goals: [
      "作業を近づく・つかむ・運ぶ・放すに分ける",
      "荷物の文字と色をA・B・Cの置き場に対応させる",
      "つかむ時刻と放す位置を変え、結果を比べる",
    ],
    steps: [
      "マウス / 矢印キーで手先を荷物に合わせる",
      "クリック・Enter・ゲームパッドAでつかみ、同じ文字と色のドックへ運ぶ",
      "ドック内でもう一度押して放し、6個の仕分けを完了する",
    ],
    exercise:
      "コンベアの早い位置でつかむ場合と、遅い位置でつかむ場合を比べましょう。解放時の手先の位置を確認し、取り逃しや誤配による+2秒が結果にどう影響するか観察してください。",
    insight:
      "先端が荷物に届くだけでは運べません。つかむ操作をしてから移動し、正しい置き場で放すまでを一連の作業として考えます。",
    details: [
      "このLessonは既知の荷物位置と手先との距離で把持・解放を判定します。実機では認識、TFによる座標変換、接近・持ち上げ・退避の姿勢、衝突を避ける経路計画も必要ですが、それらはこの課題の操作や成功判定には含まれない発展内容です。",
    ],
  },
  action_builder: {
    overview:
      "今度はActionでゴールまでの移動を1回頼みます。途中で何度も届く残りの距離と、到着したときの結果を見比べましょう。",
    goals: [
      "移動の依頼が受理されるタイミングを確かめる",
      "目標・途中経過・最終結果を見分ける",
      "移動中にも進み具合が分かる利点を説明する",
    ],
    steps: [
      "教材の左右の丸いポートをつなぐ。ロボットは依頼を待っている",
      "「移動を頼む」を1回押す。依頼（Goal）が受理されると、ロボットが走り始める",
      "途中経過（Feedback）が届くたびに、残りの距離（distance_remaining）がどう変わるか見る",
      "到着後にResultとSUCCEEDED（成功）の表示を確認する",
    ],
    exercise:
      "移動中の記録と到着後の記録を比べましょう。途中に繰り返し届く情報と、完了時に届く情報はどれでしょうか。",
    insight:
      "L2で聞いたのは、そのときの距離です。今回頼んだのは、ゴールまでの移動です。Feedbackで進み具合が分かり、Resultで移動がどう終わったか分かります。",
    details: [
      "ROS 2のActionでは、ServerがGoalを受理または拒否します。受理した処理では必要に応じてFeedbackを送り、キャンセル要求を受理するかもServerが判断します。このLessonで体験するのはGoalの受付・Feedback・成功完了で、キャンセル操作は実装していません。",
    ],
  },
  behavior_tree: {
    overview:
      "「通路が空いていれば直進し、ふさがっていれば迂回する」という判断を、枝分かれした図で組み立てます。このしくみがBT（Behavior Tree）です。1ステップずつ進め、条件の結果によって次の行動がどう選ばれるか確かめます。",
    goals: [
      "条件を確かめる部分と移動する部分を見分ける",
      "成功・失敗・実行中の表示から次の枝をたどる",
      "同じ木で、通路が空いている場合とふさがっている場合に対応する",
    ],
    steps: [
      "初期の木を1ステップずつ実行し、返り値と理由を読む",
      "上側と直進側の親ノードでFallback／Sequenceを選び、先に試す枝を変える",
      "同じ木で通路が空いている場面と、ふさがっている場面を実行し、到着と選んだ経路を確かめる",
    ],
    exercise:
      "同じ木で、通路が空いていれば直進し、ふさがっていれば直進を試さず迂回しましょう。2つの親ノードのFallback／Sequence、または枝の順序を変えたら、両方の場面を確認します。木全体がSUCCESSなら、必ずゴールに到着しているでしょうか。",
    insight:
      "「通路が空いている」という条件の成功と、移動が終わることは別です。木のSUCCESSだけでなく、実際に到着したか、どの道を通ったかも確かめましょう。",
    details: [
      "親ノードは、その下にある子ノードをどの順に実行するか決めます。Sequenceは子が成功したら次へ、Fallbackは子が失敗したら次へ進みます。RUNNING（実行中）なら、その処理が終わるまで待ちます。",
      "親ノードは子の返り値を使います。SequenceはSUCCESSで次へ進み、FallbackはFAILUREで次を試します。どちらもRUNNINGなら処理の完了を待ちます。条件のFAILUREは通常「条件が成立しない」という意味で、ロボットの故障ではありません。Fallbackが条件のSUCCESSを受けて移動せずに成功を返すのも正常な規則ですが、この課題を達成したとは限りません。直進と迂回の動作は用意された例で、Nav2や経路計画を実行する教材ではありません。",
    ],
  },
};

export function guideCopyFor(stage: StageMeta): GuideCopy {
  if (stage.id === "world_model") {
    return getLang() === "ja"
      ? {
          overview:
            "ボールを押す前に、「軽く押せば少し、強く押せば遠くへ動きそう」と考えることがあります。ロボットも、動きの記録から「こう押すと、こう動く」を学べます。ここでは箱の動きを予想してから、実際に動かして確かめましょう。同じ表と、同じ場所のボタンで進めます。学習待ちはありません。",
          goals: [
            "動かす前の予想と、動かして確かめた結果を比べる",
            "予想を作るために、動きの記録から学んだしくみを知る",
            "目標だけを変えた場合と、箱が動いている場合の違いを見つける",
          ],
          steps: [
            "止まっている箱で「予想を見る」→「2秒動かして確かめる」。表の予想と実際を比べる",
            "同じ場所のボタンで次へ。目標だけが遠くなると、どの押し方が選ばれるか見る",
            "もう一度次へ。最初から右へ動いている箱では、同じ押し方の予想も変わるか見る",
          ],
          exercise:
            "目標を遠くしただけで、箱の動き方まで変わるでしょうか。箱が最初から動いていたらどうでしょう。表の「弱く押す」の予想を比べてみましょう。実際の結果が入るのは、動かして確かめた行だけです。予想が実際に近いことと、箱が目標に近いことも別です。3つの実験で確かめれば完了でき、正解を当てる必要はありません。",
          insight:
            "この教材の世界モデルは、今の状態と押し方から次の状態を予想するために学んだしくみです。予想を実際の動きと比べ、目標を変えたときと箱が動いているときの違いを確かめましょう。",
          details: [
            "箱を押す強さや、箱がすでに動いているかによって、その後の動きは変わります。このLessonでは、動きの記録から学んだ「今の状態と押し方から、次の状態を予想するしくみ」を世界モデルと呼びます。表に出る数字は、そのしくみを使って計算した予想です。予想を作るしくみと、予想という結果は別です。さらに、3つの予想を目標と比べて押し方を選ぶ処理を計画と呼びます。最初の2実験は、目標だけを0.47 m先から1.05 m先へ変えます。同じ押し方なら、箱の動き方は変わらないため、予想は同じです。3つ目では目標は同じでも、箱が最初から右へ動いているため予想が変わります。3実験とも、同じ学習済みのしくみを使っています。",
            "詳しく見ると、この教材の世界モデルは、箱の位置・速度・力を数値で受け取る小さなニューラルネットです。シミュレーションの4,000件の記録から事前に学び、次の状態の予測を40回つなげて2秒後を求めます。目標はこのモデルの入力に含めず、別の計画器が予想位置と目標の距離で押し方を選びます。予想を計算するときは、実行結果や正解の物理シミュレーターを参照しません。選んだ1候補だけを同じ開始状態・力の予定で実行し、同じ2秒時点で比べます。",
            "実際の動きもシミュレーションです。2秒後に停止しているとは限らず、予想が外れることもあります。画像からの状態推定、実行途中の計画の更新、報酬による行動の学習は扱いません。研究には画像や潜在表現の予測を使う世界モデルもありますが、ここでは数値で表した箱の動きに範囲を絞っています。",
          ],
        }
      : {
          overview:
            "Before pushing a ball, you might expect a gentle push to move it a little and a strong push to move it farther. A robot can learn how pushes affect motion from recorded examples. Here, predict how a box will move, then try it and check. Keep watching the same table and use the button in the same place to continue. There is no training wait.",
          goals: [
            "Compare a prediction made before acting with the result after acting",
            "Understand the learned mechanism that turns motion records into predictions",
            "Compare changing only the target with starting from a box already in motion",
          ],
          steps: [
            "For a stationary box, view the predictions, then run for two seconds and compare the table's prediction and actual result",
            "Continue with the same button. Only the target moves farther away: see which push is selected",
            "Continue again. The box now starts moving right: see whether the same push has a different predicted result",
          ],
          exercise:
            "Does moving the target farther away change how the box moves? What if the box is already moving? Compare the gentle-push predictions. An actual result appears only for the push you tried. Predicting the result accurately and reaching the target are different things. Check all three experiments to finish; you do not have to guess the right answer.",
          insight:
            "This lesson's world model has learned to predict the next state from the current state and an action. Compare its predictions with motion, then distinguish changing the target from changing the starting motion.",
          details: [
            "A box's motion depends on how hard it is pushed and whether it is already moving. In this lesson, a world model is a mechanism learned from motion records that predicts the next state from the current state and a push. The numbers in the table are predictions calculated using that mechanism. The mechanism and its predictions are different things. Comparing three predictions with a target to choose a push is called planning. The first two trials change only the target, from 0.47 m to 1.05 m right of the start. For the same push, how the box moves is unchanged, so its prediction stays the same. The third keeps the target but starts the box moving right, so the predictions change. All three use the same learned mechanism.",
            "In more detail, this lesson's world model is a small neural network that receives numerical position, velocity and force. It was trained beforehand on 4,000 simulated transitions and repeats its next-state prediction 40 times to predict two seconds ahead. The target is not an input to this model: a separate planner chooses the push whose predicted position is closest to it. Prediction does not consult the actual result or the ground-truth physics simulator. Only the selected candidate is executed with the same initial state and force schedule, then compared at the same two-second instant.",
            "Actual motion is simulated too. The box may still be moving at two seconds, and predictions can be wrong. This lesson does not estimate state from images, update its plan during execution or learn actions from rewards. Research also uses world models that predict images or latent representations; this lesson focuses on the box's motion represented by numbers.",
          ],
        };
  }
  if (stage.id === "vla_lab") {
    return getLang() === "ja"
      ? {
          overview:
            "「赤い箱へ」「青い箱へ」を選び、ロボットを動かしましょう。画像で周りを見て、言葉の指示に合わせて次の動作を選びます。画像・指示・動作の3つを見比べる、小さなVLAの体験です。",
          goals: [
            "画像と指示の両方が、動作を決める材料になると気づく",
            "同じ景色でも、指示を変えると行き先が変わることを確かめる",
            "同じ指示でも、箱の場所を変えると動きが変わることを確かめる",
          ],
          steps: [
            "「赤い箱へ」を選び、ロボットを動かす",
            "同じ配置で「青い箱へ」に変え、動きを比べる",
            "指示をそのままにして箱の配置を変え、もう一度動かす",
          ],
          exercise:
            "指示だけを変えたときと、配置だけを変えたときに、最初の動作はどう変わりましたか。画像・指示・動作のカードを見て、どの入力が変わったか説明してみましょう。",
          insight:
            "VLA（Vision-Language-Action）は、画像と指示を入力として動作を選ぶモデルです。ここで使う指示は赤・青の2種類で、一般の写真や自由な文章を理解するモデルではありません。",
          details: [
            "画像や指示から動作を選ぶ規則を方策と呼びます。このモデルは動作ごとのスコアを計算し、softmaxで合計1の値に変えます。この教材は最も高い値の動作を選び、確率に従って抽選はしません。その値はゴール到達の成功確率でもありません。学習は事前に済んでおり、実行中は学び直しません。",
            "VLAはVision（画像）・Language（言葉）・Action（動作）をつなぐモデルの構成を表します。模倣学習や強化学習は学び方の名前なので、VLAと別の軸です。この教材は7×5の簡略RGB俯瞰画像と、選択した2種類の指示コードから、上下左右・停止の5動作を選びます。赤箱をR、ロボットをG、青箱をBに符号化した105個の画素値を入力し、指示に応じた線形softmax方策で動作を予測します。合成したお手本で事前に行動模倣（BC）を行い、実行中は固定の係数で推論するため学習待ちはありません。一般の写真や自由な文章を理解するモデルではなく、赤青の箱へ向かう限定タスクの教材です。OpenVLAそのものや実機の汎用性能を再現するものではありません。",
          ],
        }
      : {
          overview:
            "Choose the red or blue box and watch the robot move. It uses an image of the scene and your instruction to choose its next action. Compare the three cards: image, instruction and action.",
          goals: [
            "Notice that both the image and the instruction help select an action",
            "Keep the scene fixed and see how a new instruction changes the destination",
            "Keep the instruction fixed and see how moving the boxes changes the actions",
          ],
          steps: [
            "Choose the red box and run the robot",
            "Keep the layout and choose the blue box to compare the movement",
            "Keep the instruction, change the layout and run again",
          ],
          exercise:
            "How does the first action change when you change only the instruction, or only the layout? Use the image, instruction and action cards to explain which input changed.",
          insight:
            "A VLA (Vision-Language-Action) model selects actions from images and instructions. Here the instructions are limited to red and blue; the model does not understand general photographs or free-form language.",
          details: [
            "A rule for selecting actions from images and instructions is called a policy. This model computes action scores and uses softmax to convert them to values that sum to one. The lesson selects the highest-scoring action instead of sampling from that distribution. Its score is not the probability of reaching the goal. Training was completed beforehand, and execution does not retrain it.",
            "VLA connects Vision, Language and Action: it describes a model's inputs and outputs. Imitation learning and reinforcement learning describe ways to train, so they are a different axis. This lesson encodes a 7×5 overhead image as 105 RGB values: red box in R, robot in G and blue box in B. An instruction-conditioned linear softmax policy takes these pixels and one of two instruction codes, then chooses up, right, down, left or stop. It was trained by behavior cloning on synthetic demonstrations; the lesson uses fixed coefficients for inference, with no training wait. It is a limited red/blue-box task, not general photo or free-form language understanding, OpenVLA itself, or evidence of general robot performance.",
          ],
        };
  }
  if (stage.id === "reinforcement_learning") {
    return getLang() === "ja"
      ? {
          overview:
            "試した行動の結果に点数（報酬）を与え、その点数を手掛かりに行動を学ぶ方法を強化学習と呼びます。ここではゴールへの到着に報酬を付け、学習前後の動きを同じ開始位置で比べます。操作のお手本は渡しません。",
          goals: [
            "試した行動と報酬から学んだ変化を見つける",
            "学習する時間と、学習済みの行動を比較する時間を区別する",
            "報酬を多く得ることと、意図した目的の達成を分けて考える",
          ],
          steps: [
            "「ゴール重視」を選び、ゴール到着への報酬を設定する",
            "「学習する（約2秒）」→「動きを見る」で、同じ開始位置の動きを比べる",
            "結果を確認して完了する。必要なら「ボーナス追加」で学び直し、報酬設定の影響を調べる",
          ],
          exercise:
            "同じ報酬設定で、学習前後の3地点からの動きを比べましょう。ここまででLessonを完了できます。報酬変更は任意の発展課題です。「ボーナス追加」で学び直したとき、★への往復で報酬を得ても、ゴールへ進まない場合はあるでしょうか。",
          insight:
            "ロボットは、報酬が増える行動を学びます。報酬の付け方によっては、意図したゴール到着と一致しない場合があります。合計点と実際の軌跡を両方確認しましょう。",
          details: [
            "Q学習では、ある行動の後も最善の行動を選んだ場合に得られる報酬を見積もります。この教材では、将来の報酬ほど重みを小さくして足し合わせた「割引累積報酬」を扱います。今回の報酬と次のマスの最大Q値を使って表を更新し、比較時は表を固定します。画面の報酬合計は割引なしで、Q値とは異なります。",
            "この実装は、マップ上の位置と上下左右の行動ごとに値を保存する表形式のQ学習です。ニューラルネットや操作のお手本は使いません。学習中は確率的に行動を試す探索を行い、比較中は探索と値の更新を止めます。各学習は同じ初期値と乱数シードから600回試行します。比較は80手を上限に同じマップの固定3開始位置で評価し、動きは最大16手の抜粋を再生します。3地点は学習にも使うため、未知のマップへの汎化や成功確率を示すものではありません。報酬設定が違うモデル同士では、報酬の合計だけで優劣を決められません。",
          ],
        }
      : {
          overview:
            "Reinforcement learning uses scores, called rewards, from the results of actions to learn how to act. Here arrival at the goal earns a reward. Compare the robot before and after training from the same starting positions; no example actions are provided.",
          goals: [
            "Compare behavior before and after learning from trials and rewards",
            "Distinguish trying moves to learn from watching a learned behavior",
            "Consider collecting rewards separately from reaching the goal",
          ],
          steps: [
            "Choose Goal reward to reward reaching the flag",
            "Select Learn (about 2 sec), then Watch the robots to compare before and after",
            "Inspect the results to finish the lesson. Optionally choose Bonus reward and learn again to compare reward rules",
          ],
          exercise:
            "First compare the same three starts before and after learning with one reward setting; this is enough to finish. As an optional extension, learn again with Bonus reward. Can the robot collect rewards by revisiting ★ without reaching the flag? Results appear immediately, with a short motion excerpt.",
          insight:
            "The robot learns behavior that earns reward. Depending on the reward rules, that may differ from reaching the intended goal. Inspect both the total score and the actual trajectory.",
          details: [
            "Q-learning estimates the return from an action followed by optimal behavior. Here discounted return adds rewards with smaller weights for more distant rewards. Updates combine the current reward with the largest Q value at the next cell; comparison keeps the table fixed. Displayed reward totals are undiscounted and differ from Q values.",
            "This lesson uses tabular Q-learning, storing a value for each grid position and each of four actions. It uses neither a neural network nor demonstrated actions. Training includes random exploration; evaluation disables both exploration and value updates. Each fit runs 600 trials from the same initial values and random seed. Evaluation allows up to 80 moves from three fixed starts; playback shows an excerpt of at most 16 moves. The starts also appear in training, so these results do not establish success probabilities or generalization to unseen maps. Reward totals under different rules are not directly comparable measures of performance.",
          ],
        };
  }
  if (stage.id === "imitation_learning") {
    return getLang() === "ja"
      ? {
          overview:
            "自分がロボットを操作した記録を使い、似た状況で似た操作を選ぶように学習させます。状況と操作の組を手掛かりにまねる方法を、行動模倣（Behavioral Cloning）と呼びます。学習前後を同じコースで走らせ、変化を比べましょう。",
          goals: [
            "記録した操作に近づくことと、走行に成功することを区別する",
            "同じ条件で学習前後の走行を比べる",
            "コースへ戻る例を加えたとき、走行がどう変わるかを比べる",
          ],
          steps: [
            "「操作データを集める」で操作方法を確認し、カウントダウン後に約11秒走らせる",
            "20件以上の記録で学習し、学習前後を同じ3条件で比較する",
            "必要なら「復帰データ」を加えて再学習し、コースに留まれた割合などを比べる",
          ],
          exercise:
            "自分の操作だけで学んだ場合と、コースへ戻る例（復帰データ）も加えた場合を比べましょう。記録した操作に近い出力でも、走行に失敗する場合はあるでしょうか。",
          insight:
            "記録にはうまくいった操作だけでなく、失敗した操作も含まれます。記録をよくまねることと、走行に成功することを分けて確かめましょう。",
          details: [
            "ニューラルネットは、入力を受け取って出力を計算するしくみです。学習では、記録した操作とのずれが小さくなるよう、計算に使う重みを調整します。Adamはその調整方法、エポックは学習データを一巡する回数の単位です。",
            "操作データと復帰データは各100件まで使えます。復帰データは、コースからずれた場所から戻るプログラムの記録で、自分の操作を20件以上集めると追加できます。",
            "この実装は2→12→1のtanhネットで、記録した操作との平均二乗誤差（MSE: Mean Squared Error）をAdamで240エポック学習します。操作データはあなたの入力、復帰データはずれた位置から中央へ戻るプログラムの走行記録です。学習処理に制御式や試験成績は渡さず、失敗操作も学習対象になります。学習データでの一致は未知状態での成功を保証せず、閉ループでは小さな誤差から記録とは違う状態へ進むことがあります。固定試験の反復も実機への汎化を証明しません。",
          ],
        }
      : {
          overview:
            "Train a model on your driving records to choose similar actions in similar situations. Learning from observation–action pairs in this way is called Behavioral Cloning. Compare driving before and after training on the same courses.",
          goals: [
            "Distinguish matching recorded actions from successful driving",
            "Compare before and after training under the same conditions",
            "Compare driving after adding examples of returning to the course",
          ],
          steps: [
            "Choose Record your driving, read the controls and drive for about 11 seconds after the countdown",
            "Train with at least 20 records, then compare before and after in the same three conditions",
            "Optionally add Recovery data, retrain and compare results such as time kept inside the course",
          ],
          exercise:
            "Compare learning from your records alone with learning from those records plus examples of returning to the course. Can outputs match recorded actions well while the robot still fails to drive successfully?",
          insight:
            "The records include mistakes as well as successful controls. Check matching recorded actions separately from successful driving.",
          details: [
            "A neural network calculates outputs from inputs. Training adjusts its weights to reduce differences from the recorded actions. Adam is a method for making these adjustments; an epoch is one pass through the training data.",
            "You can use up to 100 manual records and 100 recovery records. Recovery data is generated by a programmed controller returning from displaced positions and becomes available after at least 20 manual records.",
            "This implementation fits a 2→12→1 tanh network to recorded actions using MSE (Mean Squared Error) and Adam for 240 epochs. Manual data records your inputs; Recovery data records a programmed controller returning toward the course center from displaced positions. Fitting has no access to the controller formula or test scores. Mistakes remain training targets. A good fit does not guarantee success in unseen states; small errors in closed-loop execution can lead away from recorded states. Repeated fixed tests do not establish transfer to hardware.",
          ],
        };
  }
  if (getLang() === "en") {
    const seed = ENGLISH_GUIDE[stage.id];
    const interfaceName = stage.ros2?.msgTypes[0]?.split("/").at(-1) ?? "ROS 2 data";
    if (seed) {
      const lowerFirst = (value: string): string => value.charAt(0).toLowerCase() + value.slice(1);
      return {
        overview: seed.details
          ? `${seed.action}. ${seed.observe}.`
          : `Your task is to ${lowerFirst(seed.action)}. This stage helps you ${lowerFirst(seed.goal)}. ${seed.observe}, then connect what you see to the underlying ROS 2 data flow.`,
        goals: seed.goals ?? [
          seed.goal,
          `Connect the onscreen behavior to ${interfaceName} and the ROS 2 graph`,
          "Identify what must change to apply this idea to a physical robot",
        ],
        steps: seed.steps ?? [
          seed.action,
          seed.observe,
          "Compare the result with the mission goal, then adjust one variable at a time",
        ],
        exercise: seed.exercise,
        insight: seed.insight,
        details: seed.details,
      };
    }
    return {
      overview: `Explore ${stage.name} while tracing the robot system from input through decision-making to output.`,
      goals: [
        `Explain the core ROS 2 concept behind ${stage.name}`,
        "Connect visible behavior with the messages exchanged by the nodes",
        "Identify the model's assumptions before applying it to a physical robot",
      ],
      steps: [
        "Provide an input or read the current sensor state",
        "Observe how the node updates its decision",
        "Inspect the resulting Topic, Service, or robot motion",
      ],
      exercise:
        "Change one input at a time, observe the result, and explain the causal relationship.",
      insight:
        "The browser simulation uses the same input–decision–output structure found in a physical ROS 2 system.",
    };
  }

  return (
    COPY[stage.id] ?? {
      overview:
        stage.ros2?.summary ??
        `${stage.name}を操作しながら、ロボットシステムの入力・判断・出力の流れを学びます。`,
      goals: [
        `${stage.name}で扱うROS 2概念を説明する`,
        "画面上の動きとMessageの変化を対応させる",
        "同じ仕組みを実機へ適用する方法を考える",
      ],
      steps: [
        "入力またはセンサーデータを受け取る",
        "ノード内で状態を判断する",
        "TopicやServiceを通して結果を出力する",
      ],
      exercise: "一つの値や操作を変更し、結果がどのように変わるか観察して説明してみましょう。",
      insight:
        "シミュレーションで見える動きの裏側には、実機と共通するROS 2の通信グラフがあります。",
    }
  );
}

export function cardPreviewFor(stage: StageMeta): CardPreview {
  if (stage.id === "world_model")
    return {
      icon: "◇",
      action:
        getLang() === "ja" ? "動かす前に、結果を予想しよう" : "Predict the outcome before moving",
    };
  if (stage.id === "vla_lab")
    return {
      icon: "◉",
      action:
        getLang() === "ja"
          ? "画像 ＋ 指示 → ロボットの動き。言葉と配置を変えて試す"
          : "Image + instruction → action. Try a new instruction or layout",
    };
  if (stage.id === "reinforcement_learning")
    return {
      icon: "↗",
      action:
        getLang() === "ja"
          ? "報酬を設定 → 学習する → 動きの変化を比べる"
          : "Choose rewards → learn → watch the robots",
    };
  if (stage.id === "imitation_learning")
    return {
      icon: "◎",
      action:
        getLang() === "ja"
          ? "自分の操作を記録し、学習前後の走行を比べる"
          : "Record your controls and compare driving before and after training",
    };
  if (getLang() === "en") {
    return {
      icon: CARD_PREVIEW[stage.id]?.icon ?? "◆",
      action: ENGLISH_GUIDE[stage.id]?.action ?? `Complete the ${stage.name} mission`,
    };
  }
  return (
    CARD_PREVIEW[stage.id] ?? {
      icon: "◆",
      action: `${stage.name}のミッションを操作する`,
    }
  );
}
