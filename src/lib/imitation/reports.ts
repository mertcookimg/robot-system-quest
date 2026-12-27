// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../../i18n";
import { cssStageColor } from "../stage_colors";
import { changedImitationSources } from "../imitation_data";
import {
  BC_EPOCHS,
  IMITATION_TESTS,
  imitationSuccess,
  type ClonedPolicy,
  type CloningReport,
} from "../imitation_model";
import { laneDelta, successes, timeInLane } from "./drive";
import type { Comparison, Experiment, Fit } from "./experiment";
import type { ImitationLab } from "./lab";
import { button, element, section } from "./panel";
import { caseName, conditionDetails, entrantName } from "./prompts";

function stat(label: string, value: string): HTMLElement {
  const el = element("div", "il-stat");
  const strong = document.createElement("strong");
  strong.textContent = value;
  const span = document.createElement("span");
  span.textContent = label;
  el.append(strong, span);
  return el;
}

function tableBody(table: HTMLTableElement, labels: string[]) {
  const head = table.createTHead().insertRow();
  labels.forEach((label) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    head.append(th);
  });
  return table.createTBody();
}

function actionDescription(action: number): string {
  const direction =
    Math.abs(action) < 0.05
      ? tx("— 入力ほぼなし", "— Almost no input")
      : action < 0
        ? tx("↑ 上へ", "↑ Up")
        : tx("↓ 下へ", "↓ Down");
  return `${direction} (${action.toFixed(2)})`;
}
function positionDescription(offset: number): string {
  return Math.abs(offset) < 0.01
    ? tx("ほぼ中央", "Near center")
    : offset > 0
      ? tx("中央より上", "Above center")
      : tx("中央より下", "Below center");
}
function motionDescription(velocity: number): string {
  return Math.abs(velocity) < 0.01
    ? tx("ほぼ静止", "Nearly stationary")
    : velocity > 0
      ? tx("下向き", "Moving down")
      : tx("上向き", "Moving up");
}
function fitEvidenceText(policy: ClonedPolicy): string {
  const { initialLoss, finalLoss } = policy.report;
  // Compare this fit with its own initialization on the same frozen training set.
  // This is neither driving success nor a comparison between different datasets.
  const tolerance = 1e-6 * Math.max(1, initialLoss, finalLoss);
  return Math.abs(finalLoss - initialLoss) <= tolerance
    ? tx("記録全体との操作のずれ：ほぼ同じ", "Action error on all training records: unchanged")
    : finalLoss < initialLoss
      ? tx(
          "記録全体との操作のずれ：小さくなった",
          "Action error on all training records: decreased",
        )
      : tx(
          "記録全体との操作のずれ：大きくなった",
          "Action error on all training records: increased",
        );
}

function lossChart(report: CloningReport) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 620 140");
  svg.classList.add("il-loss-chart");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    tx(
      "横軸はエポック、縦軸は学習データの操作MSE。実際に計算した誤差の推移。",
      "Epochs on the horizontal axis, training action MSE on the vertical axis. Measured loss history.",
    ),
  );
  const max = Math.max(...report.losses, 0.00001);
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute(
    "d",
    report.losses
      .map((loss, i) => `${i ? "L" : "M"}${65 + (i / BC_EPOCHS) * 535},${112 - (loss / max) * 100}`)
      .join(" "),
  );
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", cssStageColor("#087764"));
  path.setAttribute("stroke-width", "2");
  svg.append(path);
  for (const [x, y, label] of [
    [4, 16, max.toFixed(5)],
    [35, 115, "0"],
    [65, 135, "0"],
    [535, 135, `${BC_EPOCHS} epoch`],
  ] as const) {
    const text = document.createElementNS(svg.namespaceURI, "text");
    text.setAttribute("x", String(x));
    text.setAttribute("y", String(y));
    text.setAttribute("fill", cssStageColor("#425570"));
    text.setAttribute("font-size", "12");
    text.textContent = label;
    svg.append(text);
  }

  return svg;
}

function examplesTable(policy: ClonedPolicy) {
  const wrap = element("div", "il-table-wrap");
  const table = document.createElement("table");
  const body = tableBody(table, [
    tx("位置", "Position"),
    tx("中央に対する動き", "Relative motion"),
    tx("実演の操作", "Demo action"),
    tx("予測した操作", "Predicted action"),
  ]);
  policy.report.examples.forEach((example) => {
    const row = body.insertRow();
    [
      positionDescription(example.observation[0]),
      motionDescription(example.observation[1]),
      example.action.toFixed(3),
      policy(example.observation).toFixed(3),
    ].forEach((value) => {
      row.insertCell().textContent = value;
    });
  });
  wrap.append(table);

  return wrap;
}

function firstRecord(fit: Fit, training: boolean) {
  const { policy, initialPolicy: initial } = fit;
  const sample = policy.report.examples[0];
  const probe = element("div", "il-probe");
  if (sample) {
    const situation = document.createElement("p");
    const [offset, velocity] = sample.observation;
    situation.textContent = tx(
      `保存した最初の場面：${positionDescription(offset)}。中央に対して${motionDescription(velocity)}。`,
      `First recorded situation: ${positionDescription(offset)}; ${motionDescription(velocity).toLowerCase()} relative to the center.`,
    );
    const cards = element("div", "il-probe-cards");
    for (const [label, value] of [
      [tx("記録した操作", "Recorded action"), sample.action],
      [tx("学習前の予測", "Before training"), initial(sample.observation)],
      [
        training ? tx("学習中の予測", "During training") : tx("学習後の予測", "After training"),
        policy(sample.observation),
      ],
    ] as const)
      cards.append(stat(label, actionDescription(value)));
    const caveat = document.createElement("p");
    caveat.textContent = tx(
      "矢印は向き、括弧内は強さ（−1〜＋1）。これは学習に使った1件の例です。全データの誤差は詳細で確認できます。",
      "Arrows show direction; numbers show strength (−1 to +1). This is one training example. See details for error across all training data.",
    );
    probe.append(situation, cards, caveat);
  }

  return probe;
}

export function renderFitting(root: HTMLElement, lab: ImitationLab) {
  const host = root.querySelector<HTMLElement>(".il-fit-evidence")!;
  const details = root.querySelector<HTMLElement>(".il-fit-details")!;
  details.replaceChildren();
  host.replaceChildren();

  const {
    training,
    experiment: { current },
  } = lab;
  const fit = training?.fit ?? current;
  if (!fit) {
    const p = element("p", "il-empty");
    p.textContent = tx(
      "学習すると、実測の誤差と実演・予測の対応を表示します。",
      "Train to see measured action error and demonstration/prediction pairs.",
    );
    host.append(p);
    return;
  }

  const { policy } = fit;
  const { report } = policy;
  const metrics = element("div", "il-result-metrics");
  metrics.append(
    stat(tx("学習前の操作MSE", "Initial action MSE"), report.initialLoss.toFixed(5)),
    stat(tx("現在の操作MSE", "Current action MSE"), report.finalLoss.toFixed(5)),
  );
  const caption = element("p", "il-result-caption");
  caption.textContent = `${tx("学習データ：", "Training data: ")}${conditionDetails(fit.counts)}`;
  const fitEvidence = element("p", "il-fit-takeaway");
  fitEvidence.textContent = fitEvidenceText(policy);
  const trainingInfo = document.createElement("p");
  trainingInfo.textContent = `${training ? tx("学習中", "Fitting") : `v${current!.revision}`} · ${report.epochs}/${BC_EPOCHS} ${tx("エポック（データ全体を繰り返した回数）", "epochs (passes through the full dataset)")}`;
  const explanation = element("p", "il-result-caption");
  explanation.textContent = tx(
    "これは学習に使ったデータへの当てはまりです。未経験の場面での成功率ではありません。矛盾する実演や表現力・学習回数の限界で、操作が完全には一致しないこともあります。",
    "This measures fit to the training data, not success in unseen situations. Conflicting demonstrations, model capacity and finite training can prevent an exact match.",
  );
  const rule = document.createElement("p");
  rule.textContent = tx(
    "収録順から等間隔に抜粋。ずれ＝中央−ロボット位置、速度＝コース中央に対する相対速度。操作は −1：上、0：入力なし、+1：下。予測は連続値です。",
    "Examples evenly spaced in recording order. Offset = lane center minus robot position; velocity is relative to the lane center. Actions: −1 up, 0 no input, +1 down. Predictions are continuous.",
  );
  const method = document.createElement("p");
  method.textContent = tx(
    "実装：2入力→12中間ユニット→1出力のニューラルネット（tanh）。49個の重み・バイアスを、実演の操作に対するMSEで更新（Adam）。毎回同じ初期値から学習し、試験結果やデータ生成用の制御式は学習に渡しません。",
    "Implementation: a 2→12→1 tanh network. Adam updates 49 weights and biases using demonstrated-action MSE. Every fit starts from the same initialization. Test results and the data-generation control rule are not supplied to training.",
  );
  const metricMeaning = document.createElement("p");
  metricMeaning.textContent = tx(
    "操作誤差（MSE：Mean Squared Error、平均二乗誤差）は「予測−記録」の二乗の平均。小さいほど操作が近く、0なら全件で一致します。成功率ではありません。",
    "Action MSE (Mean Squared Error) is the average squared difference between predicted and recorded actions. Smaller means closer actions; zero means all targets match exactly. It is not a success rate.",
  );
  details.append(
    firstRecord(fit, !!training),
    trainingInfo,
    metricMeaning,
    metrics,
    lossChart(report),
    explanation,
    rule,
    examplesTable(policy),
    method,
  );
  host.append(caption, fitEvidence);
}

function comparisonDataText(result: Comparison): string {
  const [a, b] = result.entrants;
  if (a.role !== "previous") return "";
  const before = a.model;
  const after = b.model;
  const changed = changedImitationSources(
    before.counts,
    before.versions,
    after.counts,
    after.versions,
  );
  if (!changed.length)
    return tx(
      "同じ記録と初期状態から学び直した比較です。",
      "Both models were trained from the same records and initial state.",
    );
  const parts: string[] = [];
  if (before.counts.manual && after.counts.manual)
    parts.push(
      changed.includes("manual")
        ? tx("操作データは記録し直しています。", "Your driving records were updated.")
        : tx("操作データは同じです。", "Your driving records are unchanged."),
    );
  else if (changed.includes("manual"))
    parts.push(
      after.counts.manual
        ? tx("操作データを追加しました。", "Your driving data was added.")
        : tx("操作データを外しました。", "Your driving data was excluded."),
    );
  if (changed.includes("recovery"))
    parts.push(
      !after.counts.recovery
        ? tx("復帰データを外しました。", "Recovery data was excluded.")
        : !before.counts.recovery
          ? tx("復帰データを追加しました。", "Recovery data was added.")
          : tx("復帰データを用意し直しました。", "Recovery data was generated again."),
    );
  parts.push(
    before.samples !== after.samples
      ? tx(
          "件数と内容を変えた比較なので、量だけの効果は分かりません。",
          "Both the amount and content changed; this comparison cannot isolate the effect of quantity.",
        )
      : tx("学習に使った件数は同じです。", "Both used the same number of training pairs."),
  );
  return parts.join(tx("", " "));
}

function comparisonCards(result: Comparison) {
  const cards = element("div", "il-result-cards");
  result.entrants.forEach((entrant, i) => {
    const card = element("article", `il-result-card il-side-${i}`);
    const h = document.createElement("h4");
    const name = entrantName(entrant);
    h.textContent = `${i === 0 ? "A" : "B"}  ${name}`;
    const context = document.createElement("p");
    context.textContent =
      entrant.role === "initial"
        ? tx("記録から、まだ学習していない状態。", "Before learning from any examples.")
        : entrant.role !== "replay"
          ? conditionDetails(entrant.model.counts)
          : tx(
              "最後の完走実演を、同じ時刻で再生",
              "Replay the last complete demonstration by time",
            );
    const metrics = element("div", "il-result-metrics");
    metrics.append(
      stat(
        tx("成功したコース", "Successful courses"),
        `${successes(result.runs[i])}/${IMITATION_TESTS.length}`,
      ),
      stat(
        tx("コース内の時間", "Time within the lane"),
        `${timeInLane(result.runs[i]).toFixed(1)}%`,
      ),
    );
    card.append(h, context, metrics);
    cards.append(card);
  });

  return cards;
}

function comparisonSummary(result: Comparison) {
  const delta = laneDelta(...result.runs);
  const [before, after] = result.runs.map(successes);
  const total = IMITATION_TESTS.length;
  const successDelta = after - before;
  const insight = element(
    "div",
    `il-insight ${successDelta > 0 ? "is-better" : successDelta < 0 ? "is-worse" : ""}`,
  );
  const strong = document.createElement("strong");
  const successSummary =
    successDelta === 0
      ? tx(`成功はどちらも${before}/${total}。`, `Both passed ${before}/${total} conditions.`)
      : tx(
          `成功は${before}/${total} → ${after}/${total}。`,
          `Passes: ${before}/${total} → ${after}/${total}.`,
        );
  const errorSummary =
    delta === 0
      ? tx(
          "コース内の時間も、表示精度では同じでした。",
          "Time within the lane is also equal at the displayed precision.",
        )
      : tx(
          `コース内の時間は、Bが${Math.abs(delta).toFixed(1)}ポイント${delta > 0 ? "上がりました" : "下がりました"}。`,
          `B spent ${Math.abs(delta).toFixed(1)} percentage points ${delta > 0 ? "more" : "less"} time within the lane.`,
        );
  strong.textContent = successSummary;
  const detail = document.createElement("p");
  detail.textContent = errorSummary;
  insight.append(strong, detail);

  return insight;
}

function coursesTable(result: Comparison) {
  const wrap = element("div", "il-table-wrap");
  const table = document.createElement("table");
  const caption = document.createElement("caption");
  caption.textContent = tx(
    "コース別の結果 · 帯の中を走った時間の割合",
    "Results by course · share of time inside the lane band",
  );

  table.append(caption);
  const body = tableBody(table, [
    tx("試験条件", "Test condition"),
    "A",
    "B",
    tx("時間割合の差 B − A", "Time share B − A"),
  ]);
  for (let i = 0; i < IMITATION_TESTS.length; i++) {
    const tr = document.createElement("tr");
    const a = result.runs[0][i],
      b = result.runs[1][i];
    const diff = laneDelta([a], [b]);

    const values = [
      `${i + 1}. ${caseName(i)}`,
      ...[a, b].map(
        (r) =>
          `${imitationSuccess(r) ? tx("成功", "Pass") : tx("未達", "Miss")} · ${timeInLane([r]).toFixed(1)}%`,
      ),
      `${diff > 0 ? "+" : ""}${diff.toFixed(1)} ${tx("ポイント", "pp")}`,
    ];
    values.forEach((v, j) => {
      const td = document.createElement(j === 0 ? "th" : "td");
      td.textContent = v;
      if (j === 0) td.setAttribute("scope", "row");
      if (j === 3) td.className = diff > 0 ? "il-good" : diff < 0 ? "il-warn" : "";
      tr.append(td);
    });
    body.append(tr);
  }
  wrap.append(table);

  return wrap;
}

function buildReflection({ milestones }: Experiment) {
  const { reflection } = milestones;
  const reflectionBox = section(
    tx("最後に、1つ考えてみよう", "One question to reflect on"),
    tx(
      "水平な帯の上側に外れ、上下の速度は0です。ここから帯へ戻る操作を直接教える実演は？",
      "The robot is above a level stretch of lane with zero vertical speed. Which example directly teaches it to return?",
    ),
  );
  reflectionBox.classList.add("il-reflection");
  const answers = element("div", "il-actions");
  answers.append(
    button("answer-a", tx("帯の中央で下へ", "In the center, steer down")),
    button("answer-b", tx("帯の上側で下へ", "Above the lane, steer down")),
    button("answer-c", tx("帯の上側で上へ", "Above the lane, steer up")),
  );
  for (const button of answers.querySelectorAll("button"))
    button.setAttribute("aria-disabled", String(reflection === true));
  const feedback = element("p", "il-reflection-feedback");
  feedback.setAttribute("role", "status");
  if (reflection !== undefined)
    feedback.textContent = reflection
      ? tx(
          "正解。上側に外れた観測と下向きの操作を対にします。その後、実際に戻れるかを走行で確認します。",
          "Correct. Pair the observation above the lane with downward steering. Then test whether the trained model can recover.",
        )
      : tx(
          "もう一度。帯から外れた位置と、中央へ戻るための操作を組み合わせましょう。",
          "Try again. Match the observed position outside the lane with the action that moves toward the center.",
        );
  const hint = element("p", "il-result-caption");
  hint.textContent = milestones.reflectionHint();
  hint.hidden = !hint.textContent;
  reflectionBox.append(hint, answers, feedback);

  return reflectionBox;
}

export function renderResults(root: HTMLElement, lab: ImitationLab) {
  const host = root.querySelector<HTMLElement>(".il-results")!;
  host.replaceChildren();

  const { result } = lab.experiment;
  const { showResultDetails } = lab;
  if (!result) {
    const p = element("p", "il-empty");
    p.textContent = tx(
      "比較すると、学習条件の違いと結果がここに表示されます。",
      "After a comparison, the training conditions and results appear here.",
    );
    host.append(p);
    return;
  }
  const title = document.createElement("h3");
  title.textContent = tx("同じ3条件で比較", "Comparison on the same 3 courses");
  const fitEvidence = element("p", "il-fit-takeaway");
  fitEvidence.textContent = `${tx("今回のAI — ", "Current AI — ")}${fitEvidenceText(result.entrants[1].model.policy)}`;
  const distinction = element("p", "il-result-caption");
  distinction.textContent = tx(
    "記録の操作をまねることと、走行の成功は別です。失敗した操作も学習対象になります。",
    "Imitating recorded actions and driving successfully are different. Mistakes are learned too.",
  );
  const metricDefinition = element("p", "il-result-caption");
  metricDefinition.textContent = tx(
    "コース内の時間＝3コースの総走行時間のうち、帯の中を走った割合。成功率ではありません。",
    "Time within the lane = the share of total driving time spent inside the band across all 3 courses. It is not a success rate.",
  );
  const dataChange = element("p", "il-comparison-change il-result-caption");
  dataChange.textContent = comparisonDataText(result);
  dataChange.hidden = !dataChange.textContent;
  const rule = element("p", "il-result-caption");
  rule.textContent = tx(
    "成功＝完走し、コースの帯から外れた時間の合計が0.8秒未満。固定した3条件を各1回試した結果です。",
    "Pass = finish with less than 0.8 s spent outside the lane band. Each of 3 fixed conditions is tested once.",
  );
  const details = document.createElement("div");
  details.id = "il-result-details";
  details.className = "il-result-details";
  details.hidden = !showResultDetails;
  details.append(
    metricDefinition,
    coursesTable(result),
    rule,
    button("view-learning", tx("学習の中身を見返す", "Review learning evidence")),
    buildReflection(lab.experiment),
  );
  const toggle = button(
    "toggle-results",
    tx("コース別の結果・振り返りを見る", "Show course results and reflection"),
  );
  toggle.setAttribute("aria-expanded", String(showResultDetails));
  toggle.setAttribute("aria-controls", details.id);
  host.append(
    title,
    fitEvidence,
    distinction,
    comparisonCards(result),
    comparisonSummary(result),
    dataChange,
    toggle,
    details,
  );
}
