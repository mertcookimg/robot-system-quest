# Robot System Quest: Games and Lessons

Robot System Quest: Games and Lessons is a browser-based learning experience for exploring ROS 2, robotic systems, and Physical AI foundations by controlling robots and running small experiments.

It visualizes concepts such as publishers, subscribers, services, actions, feedforward and feedback control, LiDAR, image processing, TF, SLAM, localization, Nav2, behavior trees, and manipulation through games and interactive lessons. Four mini labs introduce imitation learning, reinforcement learning, vision-language-action policies, and learned world models. It does not connect to a real ROS 2 environment or physical robot.

![Eight simultaneous demos surround the Robot System Quest title, showing robot soccer, navigation, ROS 2 actions, feedforward control, robot tennis, LiDAR exploration, pick and place, and racing.](docs/RSQ.gif)

- [YouTube](https://youtu.be/iXOOvXn6CYc)
- [Game and Lessons Site (English and Japanese)](https://mertcookimg.github.io/robot-system-quest/)
- [Guide Page (English and Japanese)](https://mertcookimg.github.io/robot-system-quest/guide/)

- **GAME** — 14 stages that introduce robotics concepts through delivery missions, racing, robot soccer, mapping, and more
- **LESSON** — 24 stages for experimenting with node wiring, block editing, parameter tuning, image processing, navigation, imitation learning, reinforcement learning, VLA, world models, and more
- **ROBOTICS LEARNING GUIDE** — Bilingual explanations of what to try and observe in each game and lesson
- **Keyboard / Gamepad / Touch** — Keyboard and gamepad support across all stages, plus controls designed for touch devices
- **Japanese / English** — Switch the interface language at any time
- **Light / Dark** — Starts in Dark unless a theme choice is saved. Choose either theme on Home, in the app, or in the Guide. The saved choice follows you between pages without restarting a stage.
- **Client-side only** — Runs without a backend

> This project is a simplified simulation for learning ROS 2 concepts. It does not communicate with physical ROS 2 nodes or sensors.

## Run locally

You will need a modern browser and Node.js 24.22.1 or later within the 24.x line.
Local development, CI, and deployment builds all use Node.js 24.x. Both GitHub
Actions workflows read the version range from `engines.node` in `package.json`
and select the latest matching release. Keep your local Node.js 24.x updated too;
24.22.1 includes the October 21, 2026 security fixes.

```bash
npm ci
npm run dev
```

The development server uses these URLs by default:

- Home / Game / Lesson: <http://localhost:5173/>
- Robotics Learning Guide: <http://localhost:5173/guide/>

The Guide includes an [all 14 Games showcase](https://youtu.be/bTiUXUTwiko) with English on-screen
text in dark mode, plus a walkthrough of all 24 Lessons in [Japanese](https://youtu.be/bnmi8m8xSAs)
and [English](https://youtu.be/eAEYLMIAbHA). Switching editions keeps the selected Lesson
and jumps to its start time in the new video. Both the showcase and walkthrough start as
compact thumbnail cards, side by side on wide screens and stacked on smaller screens.
Open a video and its chapter list to watch a stage's segment, then
open that Game or Lesson directly to try it. Closing a video stops its playback.
Game and Lesson cards and detail pages also link to the corresponding YouTube timestamp.
Players load on request. The videos have background music without spoken narration.

`npm run dev` starts the development environment. To test the production build locally, run:

```bash
npm run build
npm run preview
```

The production files are written to `dist/`. Pushes to `main` are tested, built, and deployed
to GitHub Pages by the included workflow. The workflow derives the deployment subpath from the
repository name, so renamed forks do not need to edit `vite.config.ts`.

Analytics is disabled by default, including during local development and in forks. Repository
owners who want Google Analytics can define the Actions repository variable
`GA_MEASUREMENT_ID`; it is passed to production builds as `VITE_GA_ID`.

When enabled, analytics records aggregate stage starts, completions, resets, exits, play duration,
stars, Guide detail opens, Guide-to-stage clicks, and Guide section views. Events use only
predefined stage and section identifiers; user-entered text, simulated terminal commands, and
saved progress are not sent.

## npm scripts

| Command | Description |
|---|---|
| `npm run dev` | Regenerate Guide metadata and runtime stage listings, then start the Vite development server |
| `npm run build` | Regenerate both catalogs, type-check, and build both entry points in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run model, control, terminal, and DOM interaction tests; check README stage tables and both generated catalogs |
| `npm run format` | Format code and documentation with Prettier |
| `npm run format:check` | Check for formatting differences |
| `npm run gen:stages` | Update the README stage lists from the stage manifests |
| `npm run check:stages` | Check that the README stage lists are up to date |
| `npm run gen:guide` | Generate bilingual Guide metadata and runtime stage listings from the stage manifests |
| `npm run check:guide` | Check that both generated catalogs match the current stages |

The Guide reads `src/guide/stages.generated.json`, which includes descriptions, diagrams and
ROS interface examples. The playable app uses the smaller `src/core/stages.generated.json`
for its stage lists: only IDs, modes, ordering, and bilingual names and lesson labels.
`src/core/stage_catalog.ts` connects those listings to dynamic imports, so the runtime loads
the selected stage's implementation when needed.

`npm run dev` and `npm run build` regenerate both catalogs automatically; after editing
stage metadata while the dev server is running, run `npm run gen:guide` again. `npm test`
checks that both catalogs are current. The production build keeps playable stages and model
weights out of the Guide's dependencies and the playable app's initial static dependencies.
Edit the stage manifests rather than the generated JSON.

## Earning stars

One star clears a stage. The opening instructions and Learning guide list all three
goals. Each Lesson also shows the three-star goal above the activity. Open
**Controls and star goals** to review all three. After a Lesson, the results show the
goals you can still reach on a retry. Your best rating stays saved across retries and
scoring updates. Local two-player matches do not affect single-player records.

Three stars are an expert challenge. Some games require a fast finish and a high
score or a decisive win. Lessons reward precision, efficient programs and controlled
experiments. In L1–L3 and L14–L15, choose **Open quiz** in the introduction or open
the optional quiz above the activity. Get both questions right on your first try
before finishing the Lesson. **Back to lesson** keeps your answers.
**Reset lesson and retry** restarts the whole activity.

In L21–L22, open **Reflection quiz** above the activity to preview the question.
The first comparison unlocks the answers. Compare both settings and answer correctly
on your first try before completing the lesson. Correcting an answer can still earn
two stars. In L21, keep the same recording with both up and down inputs when adding
recovery data. In L22, try both reward rules.

The other lessons offer an ungraded **Quick check** above the activity. In L20 the
clock starts immediately, so you can restart sorting after reading the explanation.
In L23 and L24, the counters above the activity show which comparisons still count
toward three stars.

## Controls

Controls depend on the stage. Open **Help** for common controls and **Stage guide** for the current stage's controls and completion conditions. **Learning guide** opens the separate guide with concepts and experiments.

Lessons form one continuous grid, with small topic labels, a suggested numbered order and
direct access to every topic.
The lesson card keeps the purpose and observation cue visible; controls, contextual help,
term definitions and an optional predict/check question open on request. The introduction
shows full term names. Guide reuses the same definitions. Completion explains why the next
lesson follows. No lesson is locked. **Watch video** links in the introduction and inline
support open the current lesson's YouTube chapter in the selected language in a new tab.
The app and Guide share the same recording IDs and chapter times; no player is loaded or
started automatically in the lesson.

Pub/Sub, Service, Action, Parameter, Behavior Tree and the four feedforward/feedback control
lessons supply hints from their actual state. Other lessons reuse their first-action instructions.
The four control lessons can compare the **first completed block of two runs** from the same
start pose and motion type. The optional table distinguishes commanded values from simulated
path length, signed turn and motion time. Interrupted or edited incomplete samples are
excluded. Retry keeps completed samples; CLEAR or leaving the lesson removes them.

Help and self-checks are optional. Quizzes that affect the star rating show the
current rating above the activity. Inline support captures manual input without pausing an automatic program.
Keyboard users use Tab/Enter and Escape. Gamepad users open Help with R3, use Left/Right
and A to open lesson support, then D-pad Up/Down and A to select controls, the left stick
to scroll, and B to return to the scene.

| Action | Keyboard | Gamepad |
|---|---|---|
| Move / turn | `WASD` / arrow keys | Left stick / D-pad |
| Boost in supported driving stages | `Shift` / `X`, depending on the stage; Joint Teleop uses `Shift` for precision | `LB` / `RB` / `LT` / `RT`, depending on the stage |
| Release manual movement input | `Space` during ordinary driving | `A` during ordinary driving |
| Reset | `R` outside text entry | `Start`, except in block editors where it clears the entire program |
| Open Help | `?` / `/`; `Esc` closes it | `R3` toggles Help; `B` closes it |
| Select a stage | Click/tap GAME / LESSON, or focus with `Tab` and press `Enter` | `Select` / `Back` |
| Simulated ROS 2 commands | Terminal at the bottom of the screen | Press `L3` to open the command palette |
| Confirm / close | `Enter` / `Space` / `Esc` | `A` / `B` |
| Release terminal input focus | `Esc` | `B`; `L3` also closes the command palette |

Gamepad API button numbers and names may differ by browser, operating system, and controller.

Manual movement release does not stop an automatic program or pause the simulation. In other
stages, `Space` / gamepad `A` performs the indicated action, such as confirming, grabbing or
opening settings. Release the movement keys or stick to stay still.

In the block editor, click/tap blocks and values to edit, then use **RUN** or **STOP**.
Standard gamepad directions select, `A` adds/edits/confirms, and `B` leaves editing. `X` runs,
`Y` stops, and `LB` / `RB` reorder blocks. In Edge Detection and Object Detection, `Y` switches
DRIVE / TUNE instead. **Gamepad `Start` clears the entire program (CLEAR).**
In the triangle lessons, `RT` switches between the challenge and practice modes.

On touch devices, use D-PAD / JOY or the controls for the current lesson. Tap ports,
blocks and parameter controls to edit them. Press `Esc` to leave a slider and use
the arrow keys for movement again.

| Arm lesson | How to move | What to watch |
|---|---|---|
| L18 Joint Teleop | Hold `←` / `→` for the shoulder and `↑` / `↓` for the elbow. The on-screen arrows and D-pad work too. Hold `Shift` to slow down. | The blue joint turns the whole arm. The purple joint turns the forearm. Release the keys with the tip on the target. |
| L19 IK Reach | Move the crosshair with the arrows, mouse or touch. `E` flips the elbow. | Wait for the tip to catch up and stay on the target for 0.3 seconds. |
| L20 Pick & Place | Aim as in L19. Use `Enter`, a click, gamepad `A` or **Grab / drop** to pick up and release. | The ring turns solid when the tip is close enough. Match the parcel and dock letters. |

Menus, help and completion dialogs pause the simulation. Terminal controls and the command
palette keep the simulation, timers and topic messages running while capturing player input.
While a terminal control has focus, keyboard/gamepad input is used by the terminal rather
than manual robot controls; an already running automatic program continues.
Leaving the window pauses the simulation and releases held inputs. Shared instructions appear
as readable, wrapping text below the scene at every screen size. On small screens, timing
also moves below the scene.

The Game / Lesson scene follows page scrolling at every screen size. It scales with the
window height to leave room for parameter controls; long scene instructions scroll inside
their own readout. Wide learning-lab layouts keep the scene beside their settings.

In the stage picker, use arrow keys or `Tab` / `Shift+Tab` to move focus and `Enter` / `Space`
to confirm the focused control. Clicking the other GAME / LESSON tab switches the open list;
clicking the selected tab closes it. The running stage changes only after choosing a card.
Restarting from the all-clear screen returns to Delivery and the GAME list.

After a collision that opens the failure screen, the stage restarts automatically after about
1.3 seconds. `Esc`, gamepad `B`, or the touch close control starts the next attempt immediately.
In the mini labs, dismissing the completion dialog keeps the completed results available for
review; restarting begins another experiment.

Object Detection shows classes, confidence, velocity, and simulated processing time as HTML
text, with numbered boxes in the camera image and expandable detection JSON. On small screens,
these results sit below the scene. Behavior Tree follows Navigation and lets learners edit two
parent-node rules and branch order in a five-node tree. They test the same tree on clear and
blocked passages, choosing direct movement or a detour. Step execution explains how child
results determine the next action; tree success and the task goal are shown separately.
TF uses larger text and controls.

### Lesson graph (`rqt_graph`)

Open **rqt_graph** next to **Help with this lesson** in any of the 24 Lessons.
The diagram shows the simulated ROS 2 connections for the lesson, even before you wire
the first port or run a program. It highlights the topic used in the lesson's
`ros2 topic echo` command when one is provided.

- Read the short caption under each node name. The graph and terminal use fully
  qualified names, so a node named `command_node` in the root namespace appears as
  `/command_node`.
- Follow solid arrows from a publisher through a topic to its subscribers. Select a node
  to see its connections, or a topic to see its purpose, type and latest message summary.
  Some outputs are for observation and have no subscriber in the lesson.
- A green dot marks a topic with recorded messages. Dashed double arrows
  show service and action exchanges.

In L1–L3 you connect ports by hand to learn which endpoints match. ROS 2 normally
discovers peers automatically.

In L1 and L2, each dot moving along the blue `/cmd_vel` line represents one speed
command. The publisher program sets the rate. These lessons use **2 Hz** (one
command every 0.5 seconds) so you can follow individual messages.

- **L1 · Topic** — Connect the blue circles. Over 7.5 seconds, the robot receives
  15 commands at **0.8 m/s**, then one at **0 m/s** to stop. Watch `/cmd_vel` and
  `/odom` update as the robot moves.
- **L2 · Service** — The same two nodes keep L1’s blue line. Connect the yellow
  circles below it. Select **Ask distance** to have `/command_node` call the
  `/get_distance` service. When `/robot_node` calculates **6.0 m**, select
  **Send reply**. This first call pauses so you can watch the reply travel back.
  **Move halfway** sends six commands at **1.0 m/s** and one at **0 m/s** on the
  blue line. Choose **Wait and see** for three seconds or **Ask again** right
  away. The server answers the second request automatically. Compare the replies,
  decide how you would add regular distance updates during a drive, then select
  **Finish L2**.
- **L3 · Action** — Connect the ports, then select **Send Goal** to request the
  whole trip. Once the `/navigate_to_pose` server accepts the goal, it sends
  feedback about the remaining distance and returns a result on arrival.
- In L21–L24, follow observations, decisions and results between simulated nodes.
  Selecting a topic highlights its publisher and all its subscribers. Read the latest
  measurement or expand the terminal message. L21 and L22 train locally. L23 and L24
  use pretrained models.

Click the scene to resume manual control while keeping the graph open.
With focus in the graph, press `Esc` or gamepad `B` to close it and return to the scene.

### Simulated ROS 2 terminal

All 24 lessons and 14 games expose their simulated nodes, topics and available services or
actions in the terminal. The guide, command selector and gamepad palette use the same stage
definitions. Player-dependent graphs follow the current one-player or two-player mode.
Use `ros2 topic list -t`, `ros2 node list`, `ros2 topic info <topic>` or
`ros2 topic echo <topic>` in the terminal, command selector, or gamepad palette.
The simulation keeps running while you inspect the terminal; keyboard and gamepad stage
controls stay neutral. Use `Esc` or gamepad `B` to release terminal input focus when needed.
`L3` toggles the gamepad command palette.

The learning labs expose their data flow in both the graph and the terminal. Try
`ros2 node info /rl_agent` in L22 to see which observations and rewards it receives.

| Lesson | Nodes / topics | What to compare |
|---|---|---|
| L21 Imitation Learning | 6 / 8 | Compare `/imitation/manual_cmd` with `/imitation/policy_cmd` for the lane offsets on `/imitation/observation`. |
| L22 Reinforcement Learning | 5 / 8 | Match `episode` and `step` across `/rl/action`, `/rl/observation` and `/rl/reward`. Compare training scores on `/learning` with `/rl/evaluation`. |
| L23 VLA | 5 / 5 | Follow `/vla/image` and `/vla/instruction` into `/vla_policy`. Compare the command on `/vla/command` with the outcome on `/vla/action`. |
| L24 World Model | 5 / 6 | Compare `/world_model/forecasts` with the selected `/world_model/trial` and the position on `/world_model/measurement`. |

The graph represents roles in the browser simulation. L21 keeps full datasets and model
weights in memory. L21 steering and L22 training transitions are sampled for readability.
The terminal exposes numeric controls and positions as `std_msgs/msg/Float32`, the L23
camera frame as `sensor_msgs/msg/Image`, and text records as `std_msgs/msg/String`.

Operate the stage to generate events. `echo` shows a snapshot of the latest saved messages;
run it again to refresh. The monitor displays the latest 14 messages across topics; terminal
queries retain up to 30 messages per topic. Changing stages or restarting clears both histories.
These are compact browser logs, not complete serialized ROS messages or a
connection to ROS 2 processes or hardware. In L2, run `ros2 interface show rsq_interfaces/srv/GetDistance`
to compare the request field `target` above `---` with the response field
`distance_m` below it. L3 logs action events separately.
Parameter and lifecycle queries report only state explicitly modeled by the current stage.
The terminal does not train models or change stage settings: unsupported publishing, service
calls, action goals and parameter writes are reported as unavailable. The
[terminal contract tests](tests/stage_terminal_contracts.test.ts) check each stage's graph,
available commands, and published topics.

### Local two-player games

The following games support local competitive play with a shared keyboard or two gamepads:

- Racing
- Robo Soccer
- Tag Chase
- Sumo Battle
- Robo Tennis

Press `2` on the keyboard or gamepad `Y` to switch between one-player and two-player modes.
In one-player mode, movement accepts both `WASD` and the arrow keys. In two-player mode,
Player 1 uses `WASD` and Player 2 uses the arrow keys. Where the game provides an
action, Player 1 uses `E` and Player 2 uses `Enter`. In games with boost, Player 1 uses left
`Shift` and Player 2 uses right `Shift`. Tennis uses those Shift keys to swing instead.
Consult Stage guide for game-specific actions.

## Technology

- **Vite** — Development server and multi-page production build
- **TypeScript** — Strict mode with `noEmit`
- **Canvas 2D** — Rendering and animation for games and lessons
- **Web Audio API** — Sound effects generated at runtime
- **Gamepad API** — Single-player controls and local two-player games
- **localStorage** — Persists language, progress, stars, best times, and other settings
- **Node.js Test Runner + tsx** — Automated tests for models, control logic, and simulated ROS contracts
- **happy-dom + Vite SSR** — DOM regression tests for input routing, menus, lesson state, and Guide behavior
- **Prettier** — Code and documentation formatting

## Project structure

See [Maintaining Robot System Quest](docs/ARCHITECTURE.md) for where to change a rule,
how stage lifetimes work, and which tests exercise each boundary.

```text
index.html                    Home / Game / Lesson
guide/index.html              Robotics Learning Guide
public/                       Static assets
src/
  main.ts                     Game / Lesson entry point
  types.ts                    Shared types for stages, GameContext, and ROS 2 data
  core/                       Navigation, input, progress, modals, and stage registration
    stage_catalog.ts          Registers listings and loads the selected stage on demand
    stages.generated.json     Lightweight bilingual stage listings for runtime menus
    stage_collect.ts          Imports all stages for catalog generation and tests
    stage_def.ts              defineStage(), stage loaders, and the stage registry
  guide/                      Guide UI, bilingual content, and card animations
    stages.ts                 Language-aware access to Guide metadata
    stages.generated.json     Generated descriptions, diagrams, and ROS interface examples
  i18n/                       Japanese and English dictionaries for games and lessons
  lib/                        Shared rendering, control, input, and editor modules
  stages/
    game/                     Game stages
    lesson/                   Lesson stages
  styles/                     Modular CSS for games and lessons
tests/
  control_math.test.ts         Coordinate and angle conversions
  navigation_stage.test.ts     Goal position/orientation and completion timing
  stage_menu.test.ts           Stage selection, focus, and mode transitions
  crash_terminal.test.ts       Failure recovery and returning from the terminal
  stage_readability.test.ts    HTML results, labels, reset, and cleanup
  guide_ui.test.ts             Guide content, navigation, and metadata isolation
scripts/
  read-stage-catalog.mjs       Reads the same stage definitions for both generators
  gen-stage-list.mjs           Generates the README stage lists
  gen-guide-catalog.mjs        Generates Guide metadata and runtime stage listings
docs/
  ARCHITECTURE.md             Module responsibilities and lifecycle decisions
  ADD_A_STAGE.md              Instructions for adding a new stage
```

Vite builds `index.html` and `guide/index.html` as separate entry points. The Game / Lesson runtime
uses a lazy `import.meta.glob` to load the selected stage. Catalog generation and all-stage tests
use `stage_collect.ts` to evaluate every manifest. The Guide reads generated metadata and shares
presentation helpers. The build rejects executable stages or VLA/world-model weights anywhere
in the Guide's dependency graph, including dynamic imports, and in the playable app's initial
static dependency graph.

## Verification

After changing stage definitions, refresh the generated documentation before running checks:

```bash
npm run gen:stages
npm run gen:guide
npm test
npm run build
```

Tests cover model behavior, simulated ROS messages, goal completion, failure recovery, input
ownership, menu focus, live terminal inspection, and DOM state during reset, language changes,
and stage disposal. Catalog checks verify both generated catalogs, and loading tests exercise
on-demand stage initialization. These tests do not validate rendered canvas pixels or physical
controller drivers.

For UI changes, also check the production preview in a browser at phone, tablet, and desktop
widths (for example 375, 768, and 1280 px). Exercise stage selection, help, live terminal inspection,
completion, retry, and switching between Game and Lesson with keyboard, touch, and available
gamepads. Check both Japanese and English.

## Stages

### GAME

<!-- STAGES:GAME -->
| # | ID | Concept |
|----|----|----|
| G1 | `delivery` | Publisher — drive the robot via a topic |
| G2 | `follower` | Subscriber — act on data from other nodes |
| G3 | `lidar_explorer` | Sensor Subscribe — read the world via LiDAR |
| G4 | `patrol` | Service & Lifecycle — shut down a runaway node |
| G5 | `racing` | Action — autonomous path-following navigation |
| G6 | `robo_soccer` | Robo Soccer — multi-robot teleop |
| G7 | `treasure_map` | Mapping (SLAM lite) — building /map from /scan |
| G8 | `tag_chase` | Multi-robot pursuit — read peer poses from a shared topic |
| G9 | `sumo_battle` | Odometry — knowing where you are via /robot/odom |
| G10 | `battery_rush` | BatteryState — monitor charge and drive back to the dock |
| G11 | `robo_kitchen` | Robo Kitchen — manipulation sequences |
| G12 | `swarm_rescue` | Swarm Helpers — multi-robot teamwork |
| G13 | `robo_baseball` | Vision Tracking — predict where the pitch will cross |
| G14 | `robo_tennis` | 3D Ball Tracking — position, height and bounce |
<!-- STAGES:GAME:END -->

### LESSON

<!-- STAGES:LESSON -->
| # | ID | Concept |
|----|----|----|
| L1 | `pubsub_builder` | Pub/Sub — link nodes via topics |
| L2 | `service_builder` | Service — how far to the goal? |
| L3 | `action_builder` | Action — request a trip and track its progress |
| L4 | `param_tuner` | Parameters — live tuning with ros2 param set |
| L5 | `feedforward_controller` | Feedforward — draw an equilateral triangle by time |
| L6 | `feedforward_mission` | Feed-forward — publish a planned sequence of cmd_vel |
| L7 | `feedback_controller` | Feedback — draw an equilateral triangle with Odometry |
| L8 | `feedback_mission` | Feedback Mission — dodge walls and reach GOAL via odom feedback |
| L9 | `lidar_avoidance` | Reactive Control — drive forward when LiDAR shows the front is clear |
| L10 | `tf_puzzle` | TF — describe a sensor mount with a transform |
| L11 | `mapping_mission` | Mapping — build /map from known poses and LiDAR ranges |
| L12 | `localization_mission` | MCL — estimate pose inside a known map |
| L13 | `navigation` | Navigation — send a goal and follow an A* path |
| L14 | `behavior_tree` | Behavior Tree — conditions, Sequence and Fallback |
| L15 | `image_processing` | Image Processing — Pixels, Grayscale and Smoothing |
| L16 | `edge_detection` | Extract edges from brightness changes |
| L17 | `object_detection` | Simulated Object Detection |
| L18 | `joint_teleop` | JointState — jog each joint directly and watch the tip (forward kinematics) |
| L19 | `ik_reach` | Inverse Kinematics — command the tip position, solve back for joint angles |
| L20 | `pick_place` | Pick & Place — grasp and transport |
| L21 | `imitation_learning` | Imitation Learning Mini Lab |
| L22 | `reinforcement_learning` | Reinforcement Learning Mini Lab |
| L23 | `vla_lab` | VLA Mini Lab |
| L24 | `world_model` | World Model Mini Lab |
<!-- STAGES:LESSON:END -->

These tables are generated from the `defineStage()` manifests. Do not edit content between the markers directly. Run `npm run gen:stages` after changing a stage.

The concept labels refer to the wider ROS 2 topic; each lesson implements a limited exercise.
Action Builder covers goal acceptance, feedback, and successful completion, with no cancel
operation. Parameter Tuner changes settings through on-screen controls, not terminal writes.
Behavior Tree combines a passage condition with direct and detour actions. Learners edit
Sequence/Fallback parents and branch order, then meet both scenario goals with the same tree.
The interpreter separates decisions for visual explanation and follows two prescribed routes;
it does not execute Nav2, plan paths, or provide a general-purpose tree editor.

Navigation requires five goals that need a change of position or orientation. A goal is reached
only within the position and heading tolerances; resending an already satisfied goal does not
increase the count. Time covers the full five-goal attempt. Changing goal heading affects the
final in-place turn, while A* plans the route from positions.


## Add a new stage

See [`docs/ADD_A_STAGE.md`](docs/ADD_A_STAGE.md) for detailed instructions.

The basic workflow is:

1. Create `src/stages/game/<id>.ts` or `src/stages/lesson/<id>.ts`.
2. Implement a factory function that returns a `Stage`.
3. Default-export `defineStage({ mode, order, ... })`.
4. Extend `src/guide/` if the stage needs a custom explanation or animation.
5. Run `npm run gen:stages` and `npm run gen:guide` to update the README stage tables and both catalogs.
6. Verify formatting, tests, the production build, and browser controls.

## Contributing

Issues and pull requests are welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the development
workflow, project-specific requirements, verification steps, and pull request guidelines.

## Related learning resources

- [ROS 2 lectures and hands-on materials](https://mertcookimg.github.io/ros2_lecture/)
- [ROS 2 packages used in the lectures](https://github.com/mertcookimg/kachaka_ros2_lecture/)
- [Masato Kobayashi](https://mertcookimg.github.io/)
