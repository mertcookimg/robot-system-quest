// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { lessonFlow } from "../../learning/lesson_flow";
import { type Stage, type GameContext } from "../../types";
import { clearBackground, drawRobotBody, fmtCanvasTwist } from "../../lib/draw";
import { theme, withA } from "../../core/theme";
import { defineRos2Concept, state, topic } from "../../lib/ros2_concept";
import { tx, getLang, onLangChange } from "../../i18n";
import { defineStage } from "../../core/stage_def";
import { createGuidedQuiz } from "../../lib/guided_stars";
import { registerOverlayPad, unregisterOverlayPad } from "../../lib/overlaypad";
import {
  BtRouteDemo,
  type BtRouteConfig,
  type BtRouteNode,
  type BtRouteStatus,
  type BtRouteEvent,
  type BtRouteScenario,
} from "../../lib/bt_route";

const nodes: BtRouteNode[] = ["root", "direct", "condition", "move", "detour"];
const WIDTH = 800,
  HEIGHT = 520,
  METRES = 4;

export function makeBtEditor(): Stage {
  const quiz = createGuidedQuiz("behavior_tree");
  let g!: GameContext;
  let config: BtRouteConfig = { root: "sequence", direct: "fallback", detourFirst: false };
  let scenario: BtRouteScenario = "open";
  let demo = new BtRouteDemo(config, scenario);
  let running = false;
  let awarded = false;
  let version = 0;
  let originalHeight = 500;
  let panel: HTMLElement | null = null;
  let slots: Array<{ node: HTMLElement; marker: Comment }> = [];
  let offLanguage = () => {};
  let pubElapsed = 0;
  let lastEvent = "";
  let lastTrace = -1;
  const passed: Record<BtRouteScenario, boolean> = { open: false, blocked: false };

  const copy = (ja: string, en: string, lang = getLang()) => (lang === "ja" ? ja : en);
  const label = (id: BtRouteNode, lang = getLang()): string =>
    ({
      root: copy("経路を選ぶ親", "Route selector", lang),
      direct: copy("直進の枝", "Direct branch", lang),
      condition: copy("通路が空いている？", "Passage clear?", lang),
      move: copy("直進する", "Move direct", lang),
      detour: copy("迂回する", "Take detour", lang),
    })[id];
  const ruleName = (rule: string) => (rule === "sequence" ? "Sequence" : "Fallback");
  function statusLabel(id: BtRouteNode, status: BtRouteStatus): string {
    if (id === "condition" && status === "SUCCESS") return tx("条件成立", "True");
    if (id === "condition" && status === "FAILURE") return tx("条件不成立", "False");
    return {
      IDLE: tx("未実行", "Not visited"),
      RUNNING: tx("実行中", "Running"),
      SUCCESS: tx("成功", "Success"),
      FAILURE: tx("失敗", "Failure"),
    }[status];
  }
  function describe(event: BtRouteEvent, lang = getLang()): string {
    if (event.kind === "complete")
      return copy(
        `木全体の結果は${event.status}です。到着と課題の達成も別に確かめます。`,
        `The tree returned ${event.status}. Arrival and the scenario goal are checked separately.`,
        lang,
      );
    const name = label(event.node, lang);
    const child = event.child ? label(event.child, lang) : "";
    const next = event.next ? label(event.next, lang) : "";
    const rule = ruleName(event.rule ?? (event.node === "root" ? config.root : config.direct));
    switch (event.reason) {
      case "clear":
        return copy(
          "通路が空いているので、条件はSUCCESS（成立）を返します。条件を調べるだけでは、ロボットは動きません。",
          "The passage is clear: the condition returns SUCCESS (true). Checking a condition does not move the robot.",
          lang,
        );
      case "blocked":
        if (event.node === "move")
          return copy(
            "直進を試しましたが、障害物で止まりました。移動のFAILUREが親へ返ります。",
            "The direct move stopped at the obstacle. The action returns FAILURE to its parent.",
            lang,
          );
        return copy(
          "通路に障害物があるので、条件はFAILURE（不成立）。これは故障ではなく、判定結果です。",
          "The passage is blocked: the condition returns FAILURE (false). This is a condition result, not a robot fault.",
          lang,
        );
      case "advance-success":
        return copy(
          `「${child}」が${event.child === "condition" ? "成立" : "成功"}。${rule}は次の子「${next}」へ進みます。`,
          `${child} succeeded. ${rule} advances to ${next}.`,
          lang,
        );
      case "advance-failure":
        return copy(
          `「${child}」が${event.child === "condition" ? "不成立" : "失敗"}。${rule}は別の子「${next}」を試します。`,
          `${child} failed. ${rule} tries the next child, ${next}.`,
          lang,
        );
      case "stop-success":
        return copy(
          `「${child}」が${event.child === "condition" ? "成立" : "成功"}したので、${rule}はここで成功を返します。後ろの子は実行しません。`,
          `${child} succeeded, so ${rule} returns SUCCESS. Later children are not executed.`,
          lang,
        );
      case "stop-failure":
        return copy(
          `「${child}」が${event.child === "condition" ? "不成立" : "失敗"}したので、${rule}はここで失敗を返します。後ろの子は実行しません。`,
          `${child} failed, so ${rule} returns FAILURE. Later children are not executed.`,
          lang,
        );
      case "moving":
        return copy(
          `${name}はRUNNING（実行中）。親はこの行動の完了を待ち、次の子へは進みません。`,
          `${name} is RUNNING. Its parent waits for this action to finish before moving to another child.`,
          lang,
        );
      case "already-arrived":
        return copy(
          "すでにゴールにいるため、この移動は何も動かさずSUCCESSを返します。",
          "Already at the goal: this action returns SUCCESS without moving again.",
          lang,
        );
      case "arrived":
        return copy(
          `${name}でゴールに到着。行動はSUCCESSを親へ返します。`,
          `${name} reached the goal and returns SUCCESS to its parent.`,
          lang,
        );
      case "exhausted":
        return copy(
          `${rule}はすべての子の結果から、${event.status}を返します。`,
          `${rule} returns ${event.status} after evaluating all its children.`,
          lang,
        );
      default:
        return copy(
          `${name}を評価します。子は左から順に調べます。`,
          `Evaluate ${name}. Children are visited from left to right.`,
          lang,
        );
    }
  }
  function outcome(lang = getLang()): string {
    const s = demo.snapshot;
    if (s.missionSuccess)
      return copy(
        scenario === "open"
          ? "通路が空いているとき、直進で到着しました。同じ木で、障害物がある場合も確かめましょう。"
          : "障害物があるとき、直進を試さず迂回できました。同じ木で、通路が空いている場合も確かめましょう。",
        scenario === "open"
          ? "Reached the goal directly on the clear passage. Test the same tree with an obstacle too."
          : "Took the detour without attempting the blocked direct route. Test the same tree on a clear passage too.",
        lang,
      );
    if (s.arrived && s.statuses.root === "FAILURE")
      return copy(
        "到着後もSequenceが次の枝を評価し、条件不成立で木はFAILUREになりました。上の親が到着後も処理を続けた理由を確かめましょう。",
        "It arrived, but Sequence continued to another branch whose condition failed. The tree returned FAILURE. Check why the parent continued after arrival.",
        lang,
      );
    if (!s.arrived && s.statuses.root === "SUCCESS")
      return copy(
        "木はSUCCESSでも、ロボットは未到着です。条件の成功だけで終了した親を見つけ、移動まで実行するつなぎ方を考えましょう。",
        "The tree returned SUCCESS, but the robot has not arrived. Find the parent that stopped after the condition succeeded; it still needs to execute movement.",
        lang,
      );
    if (s.blockedAttempts > 0)
      return copy(
        "塞がった通路への直進を試しました。条件が不成立なら、直進を実行しない親ノードにする必要があります。",
        "It attempted the blocked direct route. The parent of the condition must skip direct movement when the condition is false.",
        lang,
      );
    if (!s.arrived)
      return copy(
        "直進の枝が失敗し、迂回へ進まず終了しました。失敗したときに次の枝を試す親ノードを考えましょう。",
        "The direct branch failed and the tree stopped before trying the detour. Consider a parent that tries another branch on failure.",
        lang,
      );
    return copy(
      "到着しましたが、空いている通路でも迂回しました。直進できるか先に確かめるよう、親ノードと枝の順番を見直しましょう。",
      "It arrived, but used a detour on a clear passage. Revisit the parent nodes and branch order so it checks the direct route first.",
      lang,
    );
  }
  function explanation(lang = getLang()): string {
    const s = demo.snapshot;
    if (s.done)
      return passed.open && passed.blocked
        ? copy(
            "同じ木で両方の場面を達成しました。条件の結果と、親が次に進む規則を組み合わせられています。",
            "The same tree meets both scenarios. The condition result and the parents' rules work together.",
            lang,
          )
        : outcome(lang);
    const event = s.trace.at(-1);
    if (event) return describe(event, lang);
    if (running) return copy("親から順に評価します。", "Evaluation starts at the root.", lang);
    if (passed.open !== passed.blocked && !passed[scenario])
      return copy(
        "木はそのままです。「実行する」で、もう一方の場面でも目的どおりに動くか確かめましょう。",
        "The tree is unchanged. Press Run to check how it handles the other scenario.",
        lang,
      );
    return copy(
      "「1ステップ」で親に返る結果を追えます。木の選択欄を変えたら、「実行する」で動きを確かめましょう。",
      "Use Step to follow results back to the parent. After changing a selector in the tree, press Run to test it.",
      lang,
    );
  }
  function text(selector: string, value: string): void {
    const el = panel?.querySelector(selector);
    if (el && el.textContent !== value) el.textContent = value;
  }
  function render(): void {
    if (!panel) return;
    const s = demo.snapshot;
    panel.dataset.detourFirst = String(config.detourFirst);
    for (const id of nodes) {
      const el = panel.querySelector<HTMLElement>(`[data-bt-node="${id}"]`)!;
      el.dataset.status = s.statuses[id];
      el.dataset.active = String(s.active === id);
      text(`[data-bt-node="${id}"] .bt-node-label`, label(id));
      text(
        `[data-bt-node="${id}"] .bt-node-status`,
        s.statuses[id] === "IDLE" ? tx("未実行", "Not visited") : s.statuses[id],
      );
      el.setAttribute(
        "aria-label",
        `${label(id)}: ${statusLabel(id, s.statuses[id])} (${s.statuses[id]})`,
      );
      panel.querySelector(`[data-bt-edge="${id}"]`)?.setAttribute("data-status", s.statuses[id]);
    }
    for (const id of ["root", "direct"] as const) {
      const select = panel.querySelector<HTMLSelectElement>(`#bt-${id}-type`)!;
      select.value = config[id];
      select.disabled = running;
      select.setAttribute("aria-label", label(id) + tx("の種類", " type"));
      text(
        `.bt-${id}-detail`,
        config[id] === "sequence"
          ? tx("成功なら次の子へ", "Next on SUCCESS")
          : tx("失敗なら次の子へ", "Next on FAILURE"),
      );
    }
    const branchX = config.detourFirst ? 68 : 32;
    const detourX = config.detourFirst ? 16 : 84;
    const conditionX = config.detourFirst ? 52 : 16;
    const moveX = config.detourFirst ? 84 : 48;
    panel.style.setProperty("--bt-branch-x", `${branchX}%`);
    panel.style.setProperty("--bt-detour-x", `${detourX}%`);
    panel.style.setProperty("--bt-condition-x", `${conditionX}%`);
    panel.style.setProperty("--bt-move-x", `${moveX}%`);
    const paths: Record<string, string> = {
      direct: `M50 126 V142 H${branchX} V158`,
      detour: `M50 126 V142 H${detourX} V158`,
      condition: `M${branchX} 284 V300 H${conditionX} V316`,
      move: `M${branchX} 284 V300 H${moveX} V316`,
    };
    for (const [id, d] of Object.entries(paths))
      panel.querySelector(`[data-bt-edge="${id}"]`)!.setAttribute("d", d);
    text(
      "#bt-run",
      running
        ? tx("一時停止", "Pause")
        : s.done
          ? tx("もう一度実行", "Run again")
          : s.trace.length
            ? tx("続ける", "Continue")
            : tx("実行する", "Run"),
    );
    text("#bt-step", tx("1ステップ", "Step"));
    text("#bt-reset", tx("やり直す", "Reset"));
    text("#bt-swap", tx("枝の左右を入れ替える", "Swap branch order"));
    for (const id of ["bt-step", "bt-swap"])
      panel.querySelector<HTMLButtonElement>(`#${id}`)!.disabled = running;
    text(".bt-scene-title", tx("場面を切り替えて確かめる", "Test both scenarios"));
    text(".bt-tree-title", "Behavior Tree (BT)");
    const onePassed = passed.open !== passed.blocked;
    text(
      ".bt-edit-hint",
      running
        ? tx("一時停止で編集", "Pause to edit")
        : passed.open || passed.blocked
          ? tx("編集すると両場面を再判定", "Edits reset both checks")
          : tx("親ノード2つを編集", "Edit the two parents"),
    );
    text(".bt-condition-kind", tx("条件", "Condition"));
    text(".bt-move-kind", tx("行動", "Action"));
    text(".bt-detour-kind", tx("行動", "Action"));
    for (const scene of ["open", "blocked"] as const) {
      const button = panel.querySelector<HTMLButtonElement>(`#bt-scene-${scene}`)!;
      button.setAttribute("aria-pressed", String(scene === scenario));
      button.disabled = running;
      text(
        `#bt-scene-${scene} .bt-scene-name`,
        scene === "open"
          ? tx("通路が空いている", "Clear passage")
          : tx("障害物がある", "Blocked passage"),
      );
      text(
        `#bt-scene-${scene} .bt-scene-result`,
        passed[scene]
          ? tx("条件達成", "Passed")
          : scene === scenario && s.done
            ? tx("未達成", "Not met")
            : onePassed && !running && scene !== scenario
              ? tx("次に選択", "Select next")
              : tx("未確認", "Not yet passed"),
      );
      button.dataset.passed = String(passed[scene]);
    }
    text(
      ".bt-task",
      onePassed && !running && passed[scenario]
        ? passed.open
          ? tx(
              "木を変えずに「障害物がある」を選び、「実行する」で迂回を確かめましょう。",
              "Keep the tree, select Blocked passage and press Run to test the detour.",
            )
          : tx(
              "木を変えずに「通路が空いている」を選び、「実行する」で直進を確かめましょう。",
              "Keep the tree, select Clear passage and press Run to test the direct route.",
            )
        : tx(
            "空いていれば直進。塞がっていれば、直進を試さず迂回。同じ木で両方を達成しましょう。",
            "Go direct when clear. When blocked, detour without trying the direct route. Make one tree work in both scenes.",
          ),
    );
    text(
      ".bt-rule-key",
      tx(
        "Sequence：成功で次へ／失敗で終了。Fallback：失敗で次へ／成功で終了。どちらも実行中は待ちます。",
        "Sequence: next on success, stop on failure. Fallback: next on failure, stop on success. Both wait while a child is running.",
      ),
    );
    text(
      ".bt-tree-note",
      tx(
        "上が親、下が子。左の子から評価します。",
        "Parent above, children below. Left child first.",
      ),
    );
    text(".bt-trace-heading", tx("今、なぜこの処理？", "Why this action?"));
    text(".bt-message", explanation());
    text(
      ".bt-result",
      s.done
        ? `${tx("木の結果", "Tree result")}: ${s.statuses.root}　·　${tx("この場面の課題", "Scenario goal")}: ${s.missionSuccess ? tx("達成", "Met") : tx("未達成", "Not met")}`
        : tx(
            "条件を調べる → 結果を親へ返す → 親の規則で次を決める",
            "Check a condition → return its result → parent selects what runs next",
          ),
    );
    const history = panel.querySelector<HTMLOListElement>(".bt-trace")!;
    history.setAttribute("aria-label", tx("評価の記録", "Evaluation trace"));
    history.replaceChildren();
    for (const event of s.trace.filter((event) => event.kind !== "complete").slice(-3)) {
      const li = document.createElement("li");
      li.textContent =
        event.kind === "next" && event.child && event.next
          ? `${label(event.child)} · ${event.status} → ${label(event.next)}`
          : `${label(event.node)} · ${event.status}`;
      li.dataset.status = event.status;
      history.append(li);
    }
    lastTrace = s.trace.length;
    g.setStatus(
      tx(
        "条件と行動をつなぎ、通路に応じて経路を選ぶ",
        "Connect conditions and actions to choose a route",
      ),
    );
    renderProgress();
  }
  function renderProgress(): void {
    if (!panel) return;
    const s = demo.snapshot;
    text(".bt-elapsed", `${s.elapsed.toFixed(1)} s`);
    panel.dataset.running = String(running);
  }
  function publish(force = false): void {
    const s = demo.snapshot;
    const event = JSON.stringify({
      active: s.active,
      ...s.statuses,
      scenario,
      arrived: s.arrived,
      missionSuccess: s.missionSuccess,
      paused: !running && !s.done && s.trace.length > 0,
    });
    if (force || pubElapsed >= 0.2 || lastEvent !== event) {
      lastEvent = event;
      pubElapsed = 0;
      g.publish("/bt/active_node", event);
      g.publish("/cmd_vel", fmtCanvasTwist(running ? s.commandedSpeed * METRES : 0, 0));
    }
    g.setHud([
      `tree:     ${s.statuses.root}`,
      `action:   ${s.active ?? "—"}`,
      `scene:    ${scenario}`,
      `arrived:  ${s.arrived}`,
      `goal:     ${s.done ? (s.missionSuccess ? "met" : "not met") : "—"}`,
      `checked:  ${Number(passed.open) + Number(passed.blocked)} / 2`,
    ]);
  }
  function reset(): void {
    quiz.reset();
    passed.open = passed.blocked = false;
    restartScene();
  }
  function restartScene(): void {
    version++;
    running = false;
    if (awarded) quiz.resume();
    awarded = false;
    demo = new BtRouteDemo(config, scenario);
    pubElapsed = 0;
    lastEvent = "";
    lastTrace = -1;
    g.ghost.startRecording();
    render();
    publish(true);
  }
  function finish(): void {
    const s = demo.snapshot;
    if (!s.done) return;
    running = false;
    passed[scenario] = s.missionSuccess;
    if (passed.open && passed.blocked && !awarded) {
      awarded = true;
      const thisVersion = version;
      const stars = quiz.finish();
      g.sfx.deliver();
      g.setTimeout(() => {
        if (thisVersion !== version || !awarded) return;
        g.sfx.clear();
        g.showClear(
          stars,
          tx(
            "同じBehavior Treeで、通路に応じて直進と迂回を選べました。",
            "One Behavior Tree chose direct movement or a detour to match both scenarios.",
          ),
        );
      }, 1600);
    }
  }
  function run(): void {
    if (running) running = false;
    else {
      if (demo.snapshot.done) restartScene();
      running = true;
    }
    g.sfx.click();
    render();
    publish(true);
  }
  function step(): void {
    if (demo.snapshot.done) restartScene();
    running = false;
    demo.step();
    finish();
    render();
    publish(true);
  }
  function changeConfig(): void {
    config = {
      root: panel!.querySelector<HTMLSelectElement>("#bt-root-type")!
        .value as BtRouteConfig["root"],
      direct: panel!.querySelector<HTMLSelectElement>("#bt-direct-type")!
        .value as BtRouteConfig["direct"],
      detourFirst: config.detourFirst,
    };
    passed.open = passed.blocked = false;
    restartScene();
  }
  function node(id: BtRouteNode, kind: string): string {
    const edit = id === "root" || id === "direct";
    return `<div class="bt-node ${edit ? "bt-composite" : "bt-leaf"}" data-bt-node="${id}" data-status="IDLE"><${edit ? "label" : "span"} ${edit ? `for="bt-${id}-type"` : ""} class="bt-node-label"></${edit ? "label" : "span"}>${edit ? `<select id="bt-${id}-type"><option value="sequence">Sequence</option><option value="fallback">Fallback</option></select><small class="bt-${id}-detail"></small>` : `<small class="bt-${id}-kind">${kind}</small>`}<span class="bt-node-status"></span></div>`;
  }
  function init(ctx: GameContext): void {
    g = ctx;
    quiz.mount();
    originalHeight = g.canvas.height;
    g.canvas.height = HEIGHT;
    g.overlay.replaceChildren();
    panel = document.createElement("section");
    panel.id = "bt-recovery-panel";
    panel.className = "stage-tool-panel bt-recovery-panel";
    panel.setAttribute("aria-labelledby", "bt-tree-title");
    panel.innerHTML = `<div class="bt-controls"><button id="bt-step" class="bt-run" type="button"></button><button id="bt-run" type="button"></button><button id="bt-reset" type="button"></button><span class="bt-elapsed"></span></div>
      <div class="bt-workspace"><div class="bt-scene"><div class="bt-view-heading"><h3 class="bt-scene-title"></h3></div>
      <div class="bt-scenarios"><button id="bt-scene-open" type="button"><span class="bt-scene-name"></span><small class="bt-scene-result"></small></button><button id="bt-scene-blocked" type="button"><span class="bt-scene-name"></span><small class="bt-scene-result"></small></button></div>
      <div class="bt-scene-mount"></div><p class="bt-task"></p><p class="bt-rule-key"></p></div>
      <div class="bt-tree-view"><div class="bt-view-heading"><h3 id="bt-tree-title" class="bt-tree-title"></h3><span class="bt-edit-hint"></span></div>
      <div class="bt-tree"><svg class="bt-connections" viewBox="0 0 100 420" preserveAspectRatio="none" aria-hidden="true"><path data-bt-edge="direct"/><path data-bt-edge="detour"/><path data-bt-edge="condition"/><path data-bt-edge="move"/></svg>
      ${node("root", "")}${node("direct", "")}${node("detour", "Action")}${node("condition", "Condition")}${node("move", "Action")}</div>
      <div class="bt-tree-footer"><p class="bt-tree-note"></p><button id="bt-swap" type="button"></button></div></div></div>
      <div class="bt-explanation"><div class="bt-result"></div><strong class="bt-trace-heading"></strong><p class="bt-message" role="status" aria-live="polite"></p><ol class="bt-trace" aria-label="Evaluation trace"></ol></div>`;
    panel.querySelector("#bt-run")!.addEventListener("click", run);
    panel.querySelector("#bt-step")!.addEventListener("click", step);
    panel.querySelector("#bt-reset")!.addEventListener("click", () => {
      if (g.resetStage) g.resetStage();
      else reset();
    });
    for (const id of ["root", "direct"])
      panel.querySelector(`#bt-${id}-type`)!.addEventListener("change", changeConfig);
    panel.querySelector("#bt-swap")!.addEventListener("click", () => {
      config.detourFirst = !config.detourFirst;
      passed.open = passed.blocked = false;
      restartScene();
    });
    for (const scene of ["open", "blocked"] as const)
      panel.querySelector(`#bt-scene-${scene}`)!.addEventListener("click", () => {
        scenario = scene;
        restartScene();
      });
    const wrap = document.getElementById("canvas-wrap");
    if (wrap?.parentNode) {
      const marker = document.createComment("bt-scene-slot");
      wrap.before(marker);
      slots.push({ node: wrap, marker });
      marker.after(panel);
      panel.querySelector(".bt-scene-mount")!.append(wrap);
      // Keep the shared completion actions outside the stage's gamepad controls.
      const completion = document.getElementById("clear-overlay");
      if (completion && wrap.contains(completion)) {
        const slot = document.createComment("bt-completion-slot");
        completion.before(slot);
        slots.push({ node: completion, marker: slot });
        document.body.append(completion);
      }
    } else g.overlay.append(panel);
    registerOverlayPad(panel);
    offLanguage = onLangChange(render);
    reset();
  }
  function update(dt: number): void {
    if (!running) return;
    demo.tick(dt);
    pubElapsed += dt;
    const s = demo.snapshot;
    g.ghost.recordPose(s.elapsed, s.x * WIDTH, s.y * HEIGHT, s.heading);
    finish();
    if (lastTrace !== s.trace.length || s.done) render();
    else renderProgress();
    publish();
  }
  function draw(): void {
    const c = g.ctx,
      s = demo.snapshot;
    clearBackground(c, WIDTH, HEIGHT);
    c.strokeStyle = withA(theme.fgDim, 0.09);
    c.lineWidth = 1;
    for (let x = 0; x < WIDTH; x += 40) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, HEIGHT);
      c.stroke();
    }
    for (let y = 0; y < HEIGHT; y += 40) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(WIDTH, y);
      c.stroke();
    }
    c.fillStyle = theme.panel;
    c.strokeStyle = theme.lineSoft;
    c.lineWidth = 2;
    for (const [x, y, w, h] of [
      [145, 145, 510, 78],
      [145, 350, 510, 104],
    ]) {
      c.beginPath();
      c.roundRect(x, y, w, h, 10);
      c.fill();
      c.stroke();
    }
    c.setLineDash([8, 10]);
    c.lineWidth = 3;
    c.strokeStyle = withA(theme.accent, 0.4);
    c.beginPath();
    c.moveTo(80, 286);
    c.lineTo(720, 286);
    c.stroke();
    c.strokeStyle = withA(theme.accent2, 0.55);
    c.beginPath();
    c.moveTo(80, 286);
    c.lineTo(80, 78);
    c.lineTo(720, 78);
    c.lineTo(720, 286);
    c.stroke();
    c.setLineDash([]);
    c.font = "600 27px sans-serif";
    c.textAlign = "center";
    c.fillStyle = theme.accent2;
    c.fillText(tx("迂回路", "Detour"), 400, 48);
    c.fillStyle = theme.fgDim;
    c.fillText(tx("直進路", "Direct route"), 400, 334);
    if (scenario === "blocked") {
      c.fillStyle = withA(theme.warn, 0.14);
      c.strokeStyle = theme.warn;
      c.lineWidth = 3;
      c.beginPath();
      c.roundRect(388, 242, 34, 88, 6);
      c.fill();
      c.stroke();
      c.fillStyle = theme.warn;
      for (let y = 252; y < 320; y += 16) c.fillRect(394, y, 22, 5);
    }
    c.fillStyle = withA(theme.ok, 0.1);
    c.strokeStyle = theme.ok;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(720, 286, 31, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
    c.fillStyle = theme.ok;
    c.fillText("GOAL", 720, 350);
    c.fillStyle = theme.fgDim;
    c.fillText("START", 80, 350);
    c.save();
    c.translate(s.x * WIDTH, s.y * HEIGHT);
    c.scale(1.8, 1.8);
    drawRobotBody(c, 0, s.elapsed);
    c.restore();
  }
  function dispose(): void {
    quiz.dispose();
    version++;
    offLanguage();
    if (panel) unregisterOverlayPad(panel);
    for (const { node, marker } of slots.reverse()) marker.replaceWith(node);
    slots = [];
    panel?.remove();
    panel = null;
    g.canvas.height = originalHeight;
    g.overlay.replaceChildren();
  }
  return {
    id: "behavior_tree",
    name: "Behavior Tree",
    lesson: "Build a tree that chooses direct movement or a detour",
    lessonCmd: "ros2 topic echo /bt/active_node",
    ros2: defineRos2Concept({
      title: "Behavior Tree — conditions, Sequence and Fallback",
      summary: tx(
        "条件の結果を親ノードへ返し、SequenceとFallbackで直進・迂回の選択を組み立てます。",
        "Return condition results to parent nodes; use Sequence and Fallback to choose direct movement or a detour.",
      ),
      msgTypes: ["std_msgs/msg/String", "geometry_msgs/msg/Twist"],
      cli: [
        "ros2 topic echo /bt/active_node",
        "ros2 topic echo /cmd_vel",
        "ros2 node info /bt_engine",
      ],
      realWorld: tx(
        "Nav2ではBehavior Treeが計画・追従・復旧処理を組み合わせます。この教材では2本の既定経路と固定した通路条件を使い、評価過程を説明用に区切って表示します。経路計画や実機のROS 2通信は行いません。",
        "Nav2 uses Behavior Trees to coordinate planning, following and recovery. This lesson uses two preset routes and a fixed passage condition, with evaluation steps separated for explanation. It does not plan paths or communicate with real ROS 2 systems.",
      ),
      state: state({
        nodes: ["/bt_engine"],
        topics: [
          topic("/bt/active_node", "std_msgs/msg/String", { pub: ["/bt_engine"] }),
          topic("/cmd_vel", "geometry_msgs/msg/Twist", { pub: ["/bt_engine"] }),
        ],
      }),
    }),
    learningHint: () => ({ ja: explanation("ja"), en: explanation("en") }),
    init,
    update,
    draw,
    reset,
    dispose,
  };
}

export default defineStage({
  mode: "lesson",
  order: 12.5,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "条件の結果と親の規則で、次に進む枝が決まります。",
        en: "Condition results and parent rules determine which branch runs next.",
      },
      steps: [
        {
          icon: "sense",
          title: {
            ja: "通路を確認する",
            en: "Check the passage",
          },
          text: {
            ja: "条件ノードが、通路の状態を成功／失敗で返します。",
            en: "A condition reports whether the passage is clear.",
          },
        },
        {
          icon: "connect",
          title: {
            ja: "次の枝を選ぶ",
            en: "Choose a branch",
          },
          text: {
            ja: "Sequence／Fallbackの規則で次へ進みます。",
            en: "Sequence or Fallback rules determine which child runs next.",
          },
        },
        {
          icon: "move",
          title: {
            ja: "移動を確かめる",
            en: "Check the route",
          },
          text: {
            ja: "直進か迂回か、実際に通った経路を見ます。",
            en: "Watch whether the robot goes direct or takes a detour.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "条件をつないで、直進と迂回を選ぶ",
      en: "Connect conditions to choose a route",
    },
    learn: {
      ja: "Behavior Treeは、条件と行動を木の形につなぐ仕組みです。枝をたどり、条件の成立と、ロボットの移動が別の出来事だと確かめましょう。",
      en: "A Behavior Tree connects conditions and actions in a tree. Follow the active branches and distinguish a true condition from a completed robot movement.",
    },
    goal: {
      ja: "同じ木で、通路が空いていれば直進し、ふさがっていれば直進を試さず迂回します。両方の場面を満たすとクリアです。",
      en: "Use the same tree to go direct on a clear passage and detour without attempting a blocked route. Complete both scenarios to clear.",
    },
    first: {
      ja: "「1ステップ」を押し、光る枝と結果を見ます。木の中の2つの選択欄や枝の順序を変えて、次に選ばれる行動を試しましょう。",
      en: "Press Step and watch the highlighted branch and result. Change the two selectors or branch order in the tree, then test which action runs next.",
    },
    details: {
      ja: "各ノードはSUCCESS（成功）・FAILURE（失敗）・RUNNING（実行中）を親へ返します。Sequenceは子が成功すると次へ進み、失敗すると止まります。Fallbackは子が失敗すると次を試し、成功するとそこで終わります。この教材では実行中の子を続け、前の条件は評価し直しません。条件を繰り返し評価するReactive Sequenceなどの種類もあります。条件のSUCCESSは「条件が成立した」という意味なので、木全体がSUCCESSでも課題を達成したとは限りません。",
      en: "Nodes return SUCCESS, FAILURE or RUNNING to their parent. A Sequence advances after a child succeeds and stops on failure. A Fallback tries the next child after failure and stops on success. This lesson continues a running child without rechecking earlier conditions; variants such as Reactive Sequence can recheck them. A condition returning SUCCESS means it is true, so even tree SUCCESS does not necessarily mean the task was accomplished.",
    },
  },
  strings: {
    ja: { hint: "条件の結果と親の規則で、直進と迂回を選ぶ" },
    en: { hint: "Use condition results and parent rules to choose a route" },
  },
  build: makeBtEditor,
});
