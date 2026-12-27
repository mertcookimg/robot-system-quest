// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getLang, onLangChange } from "../i18n";

export const guideText = (ja: string, en: string): string => (getLang() === "ja" ? ja : en);

const STATIC_EN: Record<string, string> = {
  ガイド概要: "Overview",
  学べること: "What You Will Learn",
  学び方: "Learning Path",
  レッスン解説動画: "Lesson Videos",
  ゲーム紹介動画: "Game Video",
  実機で学ぶ: "Learn with a Real Robot",
  "Game / Lessonを開く": "Open Game / Lesson",
  "作品・講義・プロフィール": "Projects, courses & profile",
  "GAME / LESSONへ": "OPEN GAME / LESSON",
  "遊んで、理解して、": "Play. Understand.",
  "実機へつなげる。": "Build toward real robots.",
  "自分で動かし、変化を観察しながら、ロボットシステムの仕組みを学ぶガイドです。通信・制御・認識・学習のつながりを、操作と結果の比較から確かめます。":
    "Explore how robot systems work by operating them yourself and observing what changes. Compare actions and results to discover the connections between communication, control, perception and learning.",
  "ROS 2通信": "ROS 2 Communication",
  ロボット制御: "Robot Control",
  "センサー・認識": "Sensors & Perception",
  "自律移動・アーム": "Navigation & Manipulation",
  ロボット学習: "Robot Learning",
  "ROS 2（Robot Operating System 2）のデータフローを学ぶブラウザ内のシミュレーションです。ROS 2やDDS（Data Distribution Service）自体は実行していません。":
    "Explore ROS 2 (Robot Operating System 2) data flow in a browser simulation. It does not run ROS 2 or DDS (Data Distribution Service) itself.",
  Gamesから見る: "Explore Games",
  Lessonsから見る: "Explore Lessons",
  全24レッスンを動画で見る: "Watch all 24 lessons",
  全14ゲームを動画で見る: "Watch all 14 games",
  ロボットシステムについて: "About a Robot System",
  "ロボットシステムは、目的や用途に応じて、機械工学、電気・電子工学、制御工学、情報工学、通信工学、材料工学などの知見を統合して構築されます。数学・物理学・統計学を基礎に、人工知能、機械学習、画像処理・画像認識、音声処理、自然言語処理なども関わります。":
    "Robot systems integrate knowledge from fields such as mechanical engineering, electrical and electronic engineering, control engineering, computer science and engineering, communications engineering and materials science, according to their purpose and application. Mathematics, physics and statistics provide foundations, alongside fields and techniques such as artificial intelligence, machine learning, image processing and recognition, audio processing and natural language processing.",
  "人と関わるロボットでは、認知科学、認知心理学、感情心理学、社会心理学、発達心理学、人間工学、言語学、社会学、デザイン学、倫理学などの視点も重要です。人がロボットをどう理解し、信頼し、安心や親しみを感じるか、どのように意図や情報を伝え合い協働するかも、HRI（Human–Robot Interaction：人とロボットの相互作用）の研究対象です。":
    "Robots that interact with people also draw on cognitive science, cognitive psychology, affective science, social and developmental psychology, ergonomics, linguistics, sociology, design and ethics. HRI (Human–Robot Interaction) studies how people understand and trust robots, feel safe or form a sense of affinity with them, and communicate intentions and information to work together.",
  "この教材では、こうした学際的な広がりを背景に、認識・判断／計画・制御の仕組みと相互の関係を学びます。":
    "Against this interdisciplinary background, this course explores perception, decision-making and planning, and control, focusing on how they work and relate to one another.",
  周囲と自分を認識する: "Perceive the World and the Robot",
  "カメラやLiDARなどのセンサーから、環境とロボット自身の状態を推定します。":
    "Estimate the environment and the robot's own state from cameras, LiDAR, and other sensors.",
  "画像・距離・自己位置": "Images, distance, and localization",
  "目標に向けて計画・決断する": "Plan and Decide Toward the Goal",
  "現在の状況と目標を基に、行動、経路、作業の進め方を決めます。":
    "Use the current situation and goal to decide actions, paths, and task execution.",
  "目標・経路・タスク": "Goals, paths, and tasks",
  指令を調整して狙った動きを目指す: "Adjust Commands Toward the Intended Motion",
  "動き方のモデルから指令を決めたり、測定・推定した結果を使って指令を調整したりします。":
    "Choose commands from a model of motion, or adjust them using measured or estimated results.",
  "速度・関節・フィードバック": "Velocity, joints, and feedback",
  "多様な機能とハードウェアが連携し、実世界の変化に応答し続ける":
    "Diverse functions and hardware work together to continuously respond to changes in the physical world",
  ロボットシステムには様々な種類があります: "There Is More Than One Way to Build a Robot System",
  "ロボットシステムは、機能ごとに分けたモジュールを組み合わせて構成されます。近年は、その一部または複数の役割にVLAなどの学習モデルを用いる構成も広がっています。":
    "Robot systems are composed by combining modules separated by function. Increasingly, learned models such as VLAs are being used for one or more of those roles.",
  代表的な構成例: "Robot Architecture",
  VLAを用いた構成例: "Example Architecture Using a VLA",
  センサー: "Sensors",
  認識: "Perception",
  "判断・計画": "Decision & Planning",
  制御: "Control",
  ロボット: "Robot",
  "画像・言語・ロボット状態": "Vision, Language & Robot State",
  VLAポリシー: "VLA Policy",
  ロボット行動: "Robot Actions",
  "二つは排他的な分類ではなく、VLAをモジュール型システムの一部として組み込む構成もあります。VLAを用いる場合も低レベル制御や安全機構は必要です。World Modelは構成によって併用されますが、VLAの必須要素ではありません。":
    "These are not mutually exclusive categories: a VLA can be integrated as part of a modular system. Systems using VLAs still require low-level control and safety mechanisms. A world model may be used in some architectures, but it is not a required component of a VLA.",
  通信をつなぐ: "Connect Communication",
  "ノード同士がデータや要求を交換する、ROS 2の基本構造を組み立てます。":
    "Build the core ROS 2 structure that lets nodes exchange data and requests.",
  できるようになること: "You will be able to",
  "データの配信・要求と応答・途中経過の通知を見分けられる":
    "Distinguish data publishing, request–response exchanges and progress updates",
  動きを制御する: "Control Motion",
  "速度と時間から動きを決める方法と、移動量の推定を使って止める方法を比べます。":
    "Compare setting motion by speed and time with stopping by estimated displacement.",
  "時間で動かす方法と、移動量を見て止める方法を比べられる":
    "Compare moving for a set time with stopping by estimated movement",
  周囲の世界を見る: "Perceive the World",
  "LiDARとカメラのデータを処理し、ロボットが利用できる情報に変換します。":
    "Process LiDAR and camera data into information the robot can use.",
  "距離や画像から、動くための情報を得る役割を説明できる":
    "Explain how distances and images provide information for motion",
  位置と地図を理解する: "Understand Position & Maps",
  "位置を表す基準を確かめ、地図を作り、観測から居場所の候補を絞ります。":
    "Explore reference frames, build a map and use observations to narrow down possible locations.",
  "位置の表し方・地図作成・自己位置推定の役割を見分けられる":
    "Distinguish expressing positions, mapping and localization",
  経路と行動を選ぶ: "Choose Paths and Actions",
  "目的地までの道筋を決め、状況に応じて実行する動きを選ぶしくみを確かめます。":
    "Explore planning a route to a destination and selecting motion to suit the situation.",
  "経路を決めることと、条件に応じて行動を選ぶことを区別できる":
    "Distinguish planning a route from choosing actions based on conditions",
  アームで作業する: "Work with a Robot Arm",
  "関節の角度と先端の位置を比べ、つかむ・運ぶ・放す操作を組み合わせます。":
    "Compare joint angles and tip position, then combine grasping, carrying and releasing.",
  "関節を動かす操作と、先端の行き先を指定する操作を比べられる":
    "Compare moving individual joints with choosing where the tip should go",
  実演と報酬から学ぶ: "Learn from Demonstrations and Rewards",
  "自分の操作を記録する模倣学習と、報酬を使う強化学習を試し、学習前後の動きを比較します。":
    "Try imitation learning from your recorded actions and reinforcement learning from rewards, then compare behavior before and after training.",
  "実演データと報酬の役割、学習と評価の違いを理解できる":
    "Understand the roles of demonstrations and rewards, and distinguish training from evaluation",
  画像と言葉を動作につなぐ: "Connect Images and Instructions to Actions",
  "学習済みの小さなVLAモデルで、指示や箱の配置を1つずつ変え、動作の違いを確かめます。":
    "Use a small pretrained VLA model to compare actions as you change the instruction or box layout, one input at a time.",
  "VLAの画像・指示・動作のつながりを、条件を揃えて比較できる":
    "Compare how VLA connects images and instructions to actions under controlled conditions",
  先の動きを予測して選ぶ: "Predict Motion and Choose an Action",
  "学習済みのWorld Modelで箱の動きを予測し、目標に応じて押し方を選んで実行結果と比べます。":
    "Predict a box's motion with a pretrained world model, choose a push for the target, and compare the forecast with simulated motion.",
  "予測と行動選択の役割を区別し、予測と実行結果のずれを確認できる":
    "Distinguish prediction from action selection, and compare forecasts with execution results",
  体験できるステージ: "Interactive stages",
  分野をつなぐ学習: "Connected learning across domains",
  つながったロボットシステム: "Connected robot system",
  目的に合わせて学ぶ: "Choose How to Learn",
  体験から概念へ: "From experience to understanding",
  "初めてならL01から番号順に。必要な計算や用語は各Lessonで確かめられます。「もう少し詳しく」は、しくみや実機との違いを知りたいときに開いてください。":
    "New here? Start with L01 in numbered order. Each lesson explains the calculations and terms it uses. Open “A little more detail” when you want to explore the mechanism or differences from real robots.",
  動かして気づく: "Discover by Playing",
  "ミッションを攻略しながら、ROS 2がロボットを動かす感覚をつかみます。":
    "Complete missions to get a feel for how ROS 2 controls a robot.",
  "ROS 2の仕組みに気づく": "Discover how ROS 2 works",
  "ロボットを動かし、センサーや通信がゲーム中でどう働くかを体感します。":
    "Move the robot and experience how sensors and communication affect the game.",
  Gamesで体験: "Experience through Games",
  "Gamesを見る →": "Explore Games →",
  仕組みを組み立てる: "Build the System",
  "通信・制御・認識の仕組みを組み立て、ロボット学習ではデータや入力による動きの違いを比べます。":
    "Build communication, control, and perception systems, then explore how data and inputs affect behavior in robot learning.",
  Lessonsで理解: "Understand through Lessons",
  "Lessonsを見る →": "Explore Lessons →",
  実機で実践: "Apply It on a Real Robot",
  "講義資料と実機を使い、同じROS 2の概念を実際のロボットシステムで確かめます。":
    "Use the lecture material and physical hardware to verify the same ROS 2 concepts on a real robot.",
  "実機学習を見る →": "Open Real-Robot Course →",
  ロボットを操作する: "Operate the robot",
  "移動・追跡・探索・対戦": "Drive, follow, explore, and compete",
  画面の変化を観察する: "Observe what changes",
  "センサー・Topic・状態": "Sensors, Topics, and state",
  "値を操作・調整する": "Change and tune values",
  "Parameter・Goal・制御": "Parameters, goals, and control",
  動く理由を説明できる: "Explain why the robot behaves that way",
  概念からシステムへ: "From concepts to complete systems",
  次は実機で学ぶ: "Continue with a real robot",
  "ブラウザから実機へ。ロボットシステムを、動かしながら学ぶ。":
    "From browser simulation to physical hardware—learn robot systems by making them move.",
  "シミュレーションで学んだROS 2の概念を、カチャカの実機と開発環境で試してみましょう。 開発環境、ROS 2基礎、制御、センサー、ナビゲーション、画像処理までを扱います。":
    "Apply what you learned in simulation to Kachaka and a real development environment. The course covers setup, ROS 2 fundamentals, control, sensors, navigation, and image processing.",
  "実機の開発環境とROS 2基礎": "Real-robot environment and ROS 2 fundamentals",
  "フィードフォワード・フィードバック制御": "Feedforward and feedback control",
  "センサー・Nav2・画像認識": "Sensors, Nav2, and computer vision",
  "ROS 2 AI Lectureを開く": "Open the ROS 2 AI Lecture",
  GitHubでOSSを見る: "View the OSS on GitHub",
  実機で動く様子を見る: "Watch the real robot in action",
  "実機演習の手順と、各Lessonの解説を順番に確認できます。":
    "Follow the real-robot exercises and lesson explanations step by step.",
  "講義で使用するROS 2パッケージと実装コードを公開しています。":
    "Explore the ROS 2 packages and implementation used in the course.",
  "知能ロボットシステムやROS 2に関する研究・講義をまとめています。":
    "Explore research and courses on intelligent robot systems and ROS 2.",
  "操作を体験したいときはGame、仕組みを確かめたいときはLessonへ。説明や動画は、必要なときに確認できます。":
    "Choose a Game to experience robot behavior, or a Lesson to explore how it works. Consult explanations and videos whenever you need them.",
  "アクセス解析にGoogle Analyticsを利用しています。":
    "This site uses Google Analytics for usage insights.",
  "ページ上部へ ↑": "Back to top ↑",
};

const ATTRIBUTE_EN: Record<string, string> = {
  ガイド内ナビゲーション: "Guide navigation",
  メニューを開く: "Open menu",
  メニューを閉じる: "Close menu",
  閉じる: "Close",
  学べる分野: "Learning domains",
  ロボットシステムを理解するための多様な視点:
    "Several perspectives for understanding a robot system",
  "センサー、認識、判断と計画、制御、ロボットという代表的な構成":
    "Representative architecture: sensors, perception, decision and planning, control, and robot",
  "画像、言語、ロボット状態をVLAポリシーが処理し、ロボット行動を生成する代表的な構成":
    "Representative architecture in which a VLA policy processes vision, language, and robot state to generate robot actions",
  "実践！知能ロボットシステム入門 — カチャカとROS 2でAIロボット":
    "Practical Intelligent Robot Systems — AI Robotics with Kachaka and ROS 2",
  kachaka_ros2_lectureをGitHubで開く: "Open kachaka_ros2_lecture on GitHub",
  "Robot System QuestのOSSリポジトリをGitHubで開く":
    "Open the Robot System Quest open-source repository on GitHub",
  "ROS 2 AI Lectureの解説サイトを開く": "Open the ROS 2 AI Lecture guide",
  小林聖人のサイトを開く: "Open Masato Kobayashi's website",
};

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** Capture the original copy once, before dynamic cards and videos are mounted. */
export function localizeStaticGuide(root: ParentNode = document): void {
  const updates: (() => void)[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const target = node;
    const original = target.nodeValue ?? "";
    const translated = STATIC_EN[normalize(original)];
    if (translated)
      updates.push(() => {
        target.nodeValue = guideText(original, translated);
      });
  }

  root.querySelectorAll<HTMLElement>("[aria-label], [placeholder], [title]").forEach((element) => {
    for (const attr of ["aria-label", "placeholder", "title"] as const) {
      const value = element.getAttribute(attr);
      if (!value) continue;
      const translated = ATTRIBUTE_EN[normalize(value)];
      if (translated) updates.push(() => element.setAttribute(attr, guideText(value, translated)));
    }
  });

  const refresh = () => updates.forEach((update) => update());
  if (getLang() === "en") refresh();
  onLangChange(refresh);
}
