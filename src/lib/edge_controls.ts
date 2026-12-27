// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx, onLangChange } from "../i18n";
import { GAUSSIAN_SIGMA_MAX } from "./imgproc";
import { registerOverlayPad, unregisterOverlayPad } from "./overlaypad";
import { EDGE_PRESETS, type EdgeSettings } from "./edge_settings";
import { updateText } from "./update_text";
export type { EdgeSettings } from "./edge_settings";

export function mountEdgeControls(options: {
  settings: EdgeSettings;
  frozen: () => boolean;
  compared: () => boolean;
  onChange: () => void;
  onFreeze: () => void;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}) {
  const { settings } = options;
  const root = document.createElement("section");
  root.id = "edge-controls";
  root.setAttribute("aria-labelledby", "edge-controls-title");
  root.innerHTML = `
    <div class="ec-heading"><h3 id="edge-controls-title"></h3><button type="button" id="edge-freeze"></button></div>
    <p class="ec-connection"></p>
    <div class="ec-preview" hidden>
      <figure><figcaption data-caption="input"></figcaption><canvas data-edge-preview="input" width="${options.width}" height="${options.height}" role="img"></canvas></figure>
      <figure><figcaption data-caption="edges"></figcaption><canvas data-edge-preview="edges" width="${options.width}" height="${options.height}" role="img"></canvas></figure>
    </div>
    <p id="edge-frame-state" role="status"></p>
    <fieldset><legend class="ec-criterion"></legend><div class="ec-presets">
      ${EDGE_PRESETS.map((p) => `<button type="button" data-edge-preset="${p.id}"></button>`).join("")}
    </div><p id="edge-criterion-help"></p></fieldset>
    <div class="ec-smoothing"><label for="edge-sigma"></label><output for="edge-sigma"></output>
      <input type="range" id="edge-sigma" min="0" max="${GAUSSIAN_SIGMA_MAX}" step="0.1" aria-describedby="edge-sigma-help">
      <p id="edge-sigma-help"></p>
    </div>
    <button type="button" id="edge-details-toggle" aria-expanded="false" aria-controls="edge-details"></button>
    <div id="edge-details" hidden>
      <p class="ec-threshold-explanation"></p>
      ${["low", "high"].map((key) => `<div class="ec-threshold"><label for="edge-${key}"></label><output for="edge-${key}"></output><input type="range" id="edge-${key}" min="1" max="1000" step="1"></div>`).join("")}
      <p class="ec-sigma-explanation"></p>
    </div>`;
  const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!;
  const dock = document.getElementById("stage-controls-dock");
  const oldHidden = dock?.hidden;
  if (dock) {
    dock.hidden = false;
    dock.append(root);
  } else {
    (options.canvas.closest(".canvas-wrap") ?? options.canvas).after(root);
  }
  registerOverlayPad(root, false);
  el("#edge-freeze").addEventListener("click", options.onFreeze);
  el("#edge-details-toggle").addEventListener("click", () => {
    const details = el("#edge-details");
    details.hidden = !details.hidden;
    refresh();
  });
  for (const preset of EDGE_PRESETS) {
    el(`[data-edge-preset="${preset.id}"]`).addEventListener("click", () => {
      settings.low = preset.low;
      settings.high = preset.high;
      options.onChange();
      refresh();
    });
  }
  for (const key of ["sigma", "low", "high"] as const) {
    el<HTMLInputElement>(`#edge-${key}`).addEventListener("input", (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      if (!Number.isFinite(value)) return;
      if (key === "sigma") settings.sigma = Math.max(0, Math.min(GAUSSIAN_SIGMA_MAX, value));
      else if (key === "low")
        settings.low = Math.max(1, Math.min(settings.high - 1, Math.round(value)));
      else settings.high = Math.max(settings.low + 1, Math.min(1000, Math.round(value)));
      options.onChange();
      refresh();
    });
  }
  function refresh() {
    const frozen = options.frozen();
    el("h3").textContent = tx(
      "明るさの変化から、境目を取り出す",
      "Find boundaries from brightness changes",
    );
    el(".ec-connection").textContent = tx(
      "L15の白黒化・ノイズ低減の次に、明るさが大きく変わる場所（エッジ）を取り出します。物の外周だけでなく、模様や影の境目も現れます。",
      "After the grayscale conversion and smoothing from L15, find places where brightness changes sharply: edges. These include patterns and shadows, as well as object outlines.",
    );
    el("#edge-freeze").textContent = frozen
      ? tx("走行に戻る", "Back to driving")
      : tx("画像を固定して比べる", "Freeze image to compare");
    el("#edge-freeze").setAttribute("aria-pressed", String(frozen));
    el(".ec-preview").hidden = !frozen;
    const compared = options.compared();
    updateText(
      el("#edge-frame-state"),
      frozen
        ? compared
          ? tx(
              "✓ 固定画像での比較は完了。「走行に戻る」で再開できます。",
              "✓ Comparison complete. Select Back to driving to resume.",
            )
          : tx(
              "走行・捕捉・時間は停止中。下で別の基準を選び、右の輪郭を変えてみよう。",
              "Driving, capture and the timer are paused. Choose another preset below to change the outlines on the right.",
            )
        : compared
          ? tx(
              "✓ 比較完了。輪郭が拾いにくいときは「標準」に戻そう。",
              "✓ Comparison complete. Try Standard if outlines are hard to capture.",
            )
          : tx(
              "まず「標準」で対象に近づき、「画像を固定して比べる」を押そう。",
              "Approach a target on Standard, then select Freeze image to compare.",
            ),
    );
    el(".ec-criterion").textContent = tx(
      "どのくらいの変化を残す？",
      "Which brightness changes should remain?",
    );
    const names = [
      tx("細かな変化も拾う", "Pick up fine changes"),
      tx("標準", "Standard"),
      tx("検出を絞る", "Narrow detection"),
    ];
    let selected = -1;
    EDGE_PRESETS.forEach((p, i) => {
      const button = el(`[data-edge-preset="${p.id}"]`);
      const active = settings.low === p.low && settings.high === p.high;
      button.textContent = names[i];
      button.setAttribute("aria-pressed", String(active));
      button.setAttribute("aria-describedby", "edge-criterion-help");
      if (active) selected = i;
    });
    el("#edge-criterion-help").textContent =
      [
        tx(
          "基準を低くしています。弱い境目が現れる一方、ノイズも拾いやすくなります。",
          "Lower thresholds reveal weaker boundaries, but can also pick up noise.",
        ),
        tx(
          "比較の出発点です。基準を変え、残る境目と消える境目を見てみましょう。",
          "A starting point for comparison. Change the thresholds and observe which boundaries remain or disappear.",
        ),
        tx(
          "基準を高くしています。弱い反応が減る一方、必要な境目も消えることがあります。",
          "Higher thresholds reduce weak responses, but may also remove boundaries you need.",
        ),
      ][selected] ??
      tx(
        "2つの基準を個別に調整しています。",
        "The two thresholds are being adjusted individually.",
      );
    el('label[for="edge-sigma"]').textContent = tx(
      "なめらかにする強さ（L15）",
      "Smoothing strength (L15)",
    );
    el("#edge-sigma-help").textContent = tx(
      "ざらつきを減らす前処理です。強くしすぎると、残したい細部もぼけます。",
      "This preprocessing reduces speckles. Too much smoothing also blurs details you want to keep.",
    );
    el("#edge-details-toggle").textContent = tx("数値としくみを詳しく", "Numbers and mechanism");
    el("#edge-details-toggle").setAttribute("aria-expanded", String(!el("#edge-details").hidden));
    el(".ec-threshold-explanation").textContent = tx(
      "簡略版Canny（キャニー法）を使います。high以上を強いエッジとし、low以上・high未満の候補は、強いエッジにつながる部分を残します。基準は画素の明るさ自体ではなく、近くの画素との明るさの変化の強さに対する値です。",
      "This is a simplified Canny method. Responses at or above high are strong edges. Candidates from low up to high are kept where they connect to strong edges. The thresholds apply to the strength of brightness changes between nearby pixels, not to pixel brightness itself.",
    );
    el('label[for="edge-low"]').textContent = tx(
      "弱い候補の下限 · low",
      "Lower bound for weak candidates · low",
    );
    el('label[for="edge-high"]').textContent = tx(
      "強いエッジの基準 · high",
      "Strong-edge threshold · high",
    );
    el(".ec-sigma-explanation").textContent = tx(
      "なめらかさはガウシアン平滑化の標準偏差σ（シグマ）で指定します。0では平滑化せず、lowはhighより小さい値に保ちます。",
      "Smoothing uses the Gaussian standard deviation σ (sigma). Zero skips smoothing; low is kept smaller than high.",
    );
    el<HTMLInputElement>("#edge-low").max = String(settings.high - 1);
    el<HTMLInputElement>("#edge-high").min = String(settings.low + 1);
    for (const key of ["sigma", "low", "high"] as const) {
      el<HTMLInputElement>(`#edge-${key}`).value = String(settings[key]);
      el(`output[for="edge-${key}"]`).textContent =
        key === "sigma" ? settings[key].toFixed(1) : String(settings[key]);
    }
    for (const [key, label] of [
      ["input", tx("明るさの画像 · 平滑化後", "Brightness image · after smoothing")],
      ["edges", tx("取り出した境目 · エッジ", "Extracted boundaries · edges")],
    ]) {
      el(`[data-caption="${key}"]`).textContent = label;
      el(`[data-edge-preview="${key}"]`).setAttribute("aria-label", label);
    }
  }
  refresh();
  const offLang = onLangChange(refresh);
  return {
    root,
    refresh,
    drawPreview(gray: Uint8ClampedArray, edges: Uint8Array) {
      for (const [key, buffer] of [
        ["input", gray],
        ["edges", edges],
      ] as const) {
        const ctx = el<HTMLCanvasElement>(`[data-edge-preview="${key}"]`).getContext("2d")!;
        const data = ctx.createImageData(options.width, options.height);
        for (let i = 0; i < buffer.length; i++)
          data.data.set([buffer[i], buffer[i], buffer[i], 255], i * 4);
        ctx.putImageData(data, 0, 0);
      }
    },
    dispose() {
      offLang();
      unregisterOverlayPad(root);
      root.remove();
      if (dock && !dock.children.length) dock.hidden = oldHidden ?? true;
    },
  };
}
