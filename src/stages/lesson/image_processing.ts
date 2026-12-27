// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { GameContext, Stage } from "../../types";
import { defineStage } from "../../core/stage_def";
import { createGuidedQuiz } from "../../lib/guided_stars";
import { lessonFlow } from "../../learning/lesson_flow";
import { tx, onLangChange } from "../../i18n";
import { createImageBasicsModel } from "../../lib/image_basics";
import {
  createImageBasicsScene,
  IMAGE_BASICS_WIDTH as WIDTH,
  IMAGE_BASICS_HEIGHT as HEIGHT,
} from "../../lib/image_basics_scene";
import { registerOverlayPad, unregisterOverlayPad } from "../../lib/overlaypad";
import { readStageGamepads } from "../../lib/stage_gamepads";
import { isStageInteractionBlocked } from "../../lib/input_guard";
import { mountLabCompletion } from "../../lib/lab_completion";
import { updateText } from "../../lib/update_text";
import "../../styles/32-image-basics.css";

const INITIAL_PIXEL = { x: 130, y: 70 };
type Mode = "pixels" | "rgb" | "gray" | "noise";
const modes: Mode[] = ["pixels", "rgb", "gray", "noise"];
const modeName = (mode: Mode) =>
  ({
    pixels: tx("画像を拡大", "Magnify an image"),
    rgb: tx("色をつくる", "Make a colour"),
    gray: tx("白黒にする", "Make it grayscale"),
    noise: tx("ノイズを減らす", "Reduce noise"),
  })[mode];

export function makeImageProcessing(): Stage {
  const quiz = createGuidedQuiz("image_processing");
  let g: GameContext;
  let root: HTMLElement | undefined;
  let model: ReturnType<typeof createImageBasicsModel>;
  let filtered: Uint8ClampedArray;
  let mode: Mode = "pixels",
    sigma = 0;
  let px = INITIAL_PIXEL.x,
    py = INITIAL_PIXEL.y;
  let mixed = [255, 0, 0];
  let changedRGB = false,
    weak = false,
    strong = false,
    cleared = false;
  const visited = new Set<Mode>();
  let offLang = () => {},
    restoreCompletion = () => {};
  let canvasWrap: HTMLElement | null = null;
  let oldDisplay = "";
  let padClock = 0;
  let dirty = true;
  const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
    root!.querySelector<T>(selector)!;

  function setColour(next: number[]) {
    if (mode !== "rgb") return;
    changedRGB ||= next.some((value, index) => value !== mixed[index]);
    mixed = next;
  }

  function completed(m: Mode) {
    return visited.has(m) && (m !== "rgb" || changedRGB) && (m !== "noise" || (weak && strong));
  }

  function nextExperiment(): Mode {
    // Allow free exploration. On the last view, link directly to any skipped work.
    if (mode === "noise") return modes.find((m) => !completed(m)) ?? "noise";
    return modes.slice(modes.indexOf(mode) + 1).find((m) => !completed(m)) ?? "noise";
  }

  function progressHint(next: Mode): string {
    if (mode === "rgb" && !changedRGB)
      return tx(
        "RGBのつまみを1つ動かすか、色のボタンで別の色を作ろう。",
        "Change one RGB slider or try a different colour preset.",
      );
    if (mode !== "noise")
      return tx(
        "上のボタンで、いつでも戻れます。",
        "Use the buttons above to revisit any experiment.",
      );
    if (next === "rgb")
      return tx("「色をつくる」でRGBを変えてみよう。", "Change RGB in Make a colour.");
    if (next === "gray")
      return tx("白黒にした画像で明るさを比べよう。", "Compare brightness in the grayscale view.");
    if (!weak)
      return tx(
        "「弱く」を選んで、ざらつきを比べよう。",
        "Select Gentle and compare the speckles.",
      );
    if (!strong)
      return tx(
        "「強く」を選んで、細い線を比べよう。",
        "Select Strong and compare the fine lines.",
      );
    return tx("4つの実験が完了しました。", "All four experiments complete.");
  }

  function build() {
    if (root) {
      unregisterOverlayPad(root);
      root.remove();
    }
    root = document.createElement("section");
    root.id = "image-basics-lab";
    root.setAttribute("aria-label", tx("画像処理入門", "Image processing basics"));
    root.innerHTML = `
      <div class="ib-modes" role="group" aria-label="${tx("試すこと", "Experiments")}">
        ${modes.map((m, i) => `<button type="button" data-mode="${m}"><span>${i + 1}</span>${modeName(m)}</button>`).join("")}
      </div>
      <div class="ib-intro"><h3></h3><p></p></div>
      <div class="ib-images">
        ${["before", "after"].map((side) => `<figure><figcaption data-caption="${side}"></figcaption><canvas data-image="${side}" width="440" height="320" tabindex="0" role="img"></canvas><div class="ib-closeup"><canvas data-zoom="${side}" width="180" height="180" role="img"></canvas><p></p></div></figure>`).join("")}
      </div>
      <p class="ib-selection-hint"></p>
      <div class="ib-rgb-controls" hidden>
        ${["r", "g", "b"].map((channel, i) => `<div class="ib-channel"><label for="image-${channel}">${[tx("赤 · Red（R）", "Red (R)"), tx("緑 · Green（G）", "Green (G)"), tx("青 · Blue（B）", "Blue (B)")][i]}</label><output for="image-${channel}"></output><input id="image-${channel}" type="range" min="0" max="255" step="1" value="${mixed[i]}"></div>`).join("")}
        <div class="ib-colour-presets" role="group" aria-label="${tx("色の組み合わせを試す", "Try colour combinations")}"><button type="button" data-color="black">${tx("すべて0", "All 0")}</button><button type="button" data-color="white">${tx("すべて255", "All 255")}</button><button type="button" data-color="yellow">${tx("赤＋緑", "Red + green")}</button><button type="button" data-color="sample">${tx("選んだ画素の色", "Selected pixel colour")}</button></div>
        <p class="ib-colour-observation" role="status"></p>
      </div>
      <div class="ib-pixel-readout"><div class="ib-swatch" aria-hidden="true"></div><div><strong data-pixel-title></strong><div data-pixel-values></div></div></div>
      <p class="ib-explanation"></p>
      <div class="ib-gray-example" hidden><span>${tx("「色をつくる」の色", "Colour from the colour mixer")}</span><span data-made-colour class="ib-mini-swatch"></span><span aria-hidden="true">→</span><span data-made-gray class="ib-mini-swatch"></span><span data-made-gray-value></span></div>
      <div class="ib-filter" hidden>
        <div class="ib-filter-heading"><label for="image-smoothing">${tx("なめらかにする強さ", "Smoothing strength")}</label><output for="image-smoothing"></output></div>
        <input id="image-smoothing" type="range" min="0" max="3" step="0.1" value="0">
        <div class="ib-presets" role="group" aria-label="${tx("強さを比べる", "Compare strengths")}">
          <button type="button" data-strength="0">${tx("なし", "None")}</button><button type="button" data-strength="1">${tx("弱く", "Gentle")}</button><button type="button" data-strength="3">${tx("強く", "Strong")}</button>
        </div><p class="ib-observation" role="status"></p>
      </div>
      <div class="ib-footer"><p class="ib-progress" role="status"></p><button type="button" id="image-next"></button><button type="button" id="image-finish">${tx("比較を終える", "Finish comparing")}</button></div>`;
    if (canvasWrap?.parentNode) canvasWrap.before(root);
    else g.overlay.append(root);
    el('[data-image="before"]').dataset.stageFocus = "";
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-mode]"))
      button.addEventListener("click", () => selectMode(button.dataset.mode as Mode));
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-strength]"))
      button.addEventListener("click", () => setStrength(Number(button.dataset.strength)));
    for (const [i, channel] of ["r", "g", "b"].entries())
      el<HTMLInputElement>(`#image-${channel}`).addEventListener("input", (event) => {
        const value = Number((event.target as HTMLInputElement).value);
        const next = [...mixed];
        next[i] = Math.max(0, Math.min(255, Math.round(Number.isFinite(value) ? value : 0)));
        setColour(next);
        refresh();
        publish();
      });
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-color]"))
      button.addEventListener("click", () => {
        setColour(
          button.dataset.color === "black"
            ? [0, 0, 0]
            : button.dataset.color === "white"
              ? [255, 255, 255]
              : button.dataset.color === "yellow"
                ? [255, 255, 0]
                : sample(model.color),
        );
        refresh();
        publish();
      });
    el<HTMLInputElement>("#image-smoothing").addEventListener("input", (event) =>
      setStrength(Number((event.target as HTMLInputElement).value)),
    );
    el("#image-next").addEventListener("click", () => selectMode(nextExperiment()));
    el("#image-finish").addEventListener("click", finish);
    for (const canvas of root.querySelectorAll<HTMLCanvasElement>("[data-image]")) {
      canvas.addEventListener("pointerdown", (event) => {
        canvas.focus({ preventScroll: true });
        if (isStageInteractionBlocked()) return;
        if (mode === "rgb" && canvas.dataset.image === "after") return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        if (mode === "pixels" && canvas.dataset.image === "after") {
          // The magnified view has a centered 9 x 9 grid of 30-pixel cells.
          const x = ((event.clientX - rect.left) / rect.width) * 440;
          const y = ((event.clientY - rect.top) / rect.height) * 320;
          if (x < 85 || x >= 355 || y < 25 || y >= 295) return;
          movePixel(Math.floor((x - 85) / 30) - 4, Math.floor((y - 25) / 30) - 4);
        } else {
          px = Math.max(
            0,
            Math.min(WIDTH - 1, Math.floor(((event.clientX - rect.left) / rect.width) * WIDTH)),
          );
          py = Math.max(
            0,
            Math.min(HEIGHT - 1, Math.floor(((event.clientY - rect.top) / rect.height) * HEIGHT)),
          );
          if (mode === "rgb") setColour(sample(model.color));
          refresh();
          publish();
        }
        canvas.focus({ preventScroll: true });
      });
      canvas.addEventListener("keydown", (event) => {
        if (isStageInteractionBlocked()) return;
        if (mode === "rgb" && canvas.dataset.image === "after") return;
        const key = event.key.toLowerCase();
        const delta: Record<string, [number, number]> = {
          arrowleft: [-1, 0],
          a: [-1, 0],
          j: [-1, 0],
          arrowright: [1, 0],
          d: [1, 0],
          l: [1, 0],
          arrowup: [0, -1],
          w: [0, -1],
          i: [0, -1],
          arrowdown: [0, 1],
          s: [0, 1],
          k: [0, 1],
        };
        if (delta[key]) {
          event.preventDefault();
          event.stopPropagation();
          movePixel(...delta[key]);
        }
      });
    }
    registerOverlayPad(root);
    refresh();
  }
  function selectMode(next: Mode) {
    mode = next;
    visited.add(mode);
    refresh();
    publish();
    const button = el<HTMLButtonElement>(`[data-mode="${mode}"]`);
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest" });
  }
  function setStrength(value: number) {
    sigma = Number.isFinite(value) ? Math.max(0, Math.min(3, value)) : 0;
    filtered = model.smooth(sigma);
    if (sigma >= 0.5 && sigma <= 1.5) weak = true;
    if (sigma >= 2.5) strong = true;
    refresh();
    publish();
  }
  function movePixel(dx: number, dy: number) {
    px = Math.max(0, Math.min(WIDTH - 1, px + dx));
    py = Math.max(0, Math.min(HEIGHT - 1, py + dy));
    if (mode === "rgb") setColour(sample(model.color));
    refresh();
    publish();
  }
  function buffers() {
    return mode === "pixels" || mode === "rgb"
      ? [model.color, model.color]
      : mode === "gray"
        ? [model.color, model.gray]
        : [model.noisy, filtered];
  }
  function sample(buffer: Uint8ClampedArray, x = px, y = py): number[] {
    const i = y * WIDTH + x;
    return buffer.length === WIDTH * HEIGHT ? [buffer[i]] : [...buffer.slice(i * 4, i * 4 + 3)];
  }
  function publish() {
    const [before, after] = buffers();
    g.publish(
      "/robot/front_camera/image_raw",
      `sensor_msgs/msg/Image width:${WIDTH} height:${HEIGHT} encoding:rgba8 (simulated colour image summary)`,
    );
    const summary = {
      mode,
      sigma: mode === "noise" ? sigma : 0,
      pixel: [px, py],
      before: sample(before),
      after: mode === "rgb" ? mixed : sample(after),
      compared: { weak, strong },
    };
    g.publish(
      "/image_processing/result",
      `std_msgs/msg/String data: ${JSON.stringify(JSON.stringify(summary))}`,
    );
  }
  function refresh() {
    if (!root) return;
    root.dataset.mode = mode;
    for (const [i, m] of modes.entries()) {
      const button = el<HTMLButtonElement>(`button[data-mode="${m}"]`);
      button.setAttribute("aria-pressed", String(m === mode));
      const done = completed(m);
      updateText(button.querySelector("span")!, done ? "✓" : String(i + 1));
      button.setAttribute(
        "aria-label",
        `${i + 1} ${modeName(m)}${done ? tx(" 完了", " completed") : ""}`,
      );
    }
    updateText(
      el(".ib-selection-hint"),
      mode === "rgb"
        ? tx(
            "左の画像をタップするか矢印キーで画素を選ぶと、右にその色が表示されます。",
            "Tap the left image or select a pixel with arrow keys. The right side shows its colour.",
          )
        : tx(
            "画像をタップして場所を選べます。画像にフォーカスして矢印キーでも移動できます。",
            "Tap an image to select a location, or focus it and use the arrow keys.",
          ),
    );
    const heading = {
      pixels: tx("画像は、小さな色のマスの集まり。", "An image is made of tiny coloured cells."),
      rgb: tx("赤・緑・青を変えると、何色になる？", "What colour can red, green and blue make?"),
      gray: tx("色を、明るさの値に置き換える。", "Replace colour with a brightness value."),
      noise: tx(
        "ざらつきを減らすと、細部はどうなる？",
        "Less noise — what happens to fine details?",
      ),
    }[mode];
    el(".ib-intro h3").textContent = heading;
    el(".ib-intro p").textContent = {
      pixels: tx(
        "写真やカメラの画像は、小さな色の要素を縦横に並べたデータとして表せます。右の拡大表示で見える1マスが、画素（ピクセル）です。物の境目を選んでみましょう。",
        "Photos and camera images can be represented as rows and columns of colour data. Each cell in the magnified view is a pixel. Try selecting the boundary of an object.",
      ),
      rgb: tx(
        "画素の色は、赤・緑・青の3つの数値で表せます。RGBはRed・Green・Blueの略です。下のつまみを1つずつ動かし、右の色がどう変わるか見ましょう。",
        "A pixel's colour can be described by three numbers: RGB (Red, Green, Blue). Move one slider at a time and watch the colour on the right change.",
      ),
      gray: tx(
        "色の画像を、黒から白までの濃淡で表した画像に変えます。これをグレースケール化と呼びます。色の違いは、白黒でも見分けられるでしょうか。",
        "Convert the colour image to shades from black to white. This is grayscale conversion. Can you still distinguish areas that had different colours?",
      ),
      noise: tx(
        "左の画像には、細かな明るさの乱れ（ノイズ）を加えています。「弱く」と「強く」を切り替え、ざらつきと細い線を見比べましょう。",
        "Fine random brightness changes (noise) have been added to the left image. Compare Gentle and Strong: look at both the speckles and the thin lines.",
      ),
    }[mode];
    el('[data-caption="before"]').textContent =
      mode === "noise"
        ? tx("処理前 · ノイズあり", "Before · with noise")
        : tx("色の画像", "Colour image");
    el('[data-caption="after"]').textContent =
      mode === "pixels"
        ? tx("選んだ場所 · 9×9画素", "Selected area · 9 × 9 pixels")
        : mode === "rgb"
          ? tx("3つの数値でつくった色", "Colour made from three numbers")
          : mode === "gray"
            ? tx("白黒の画像", "Grayscale image")
            : tx("処理後", "After smoothing");
    const [before, after] = buffers();
    const rgb = sample(model.color);
    el("[data-pixel-title]").textContent =
      mode === "pixels"
        ? tx("選んだ画素", "Selected pixel")
        : mode === "rgb"
          ? tx("いまつくった色の値", "Values of the colour you made")
          : tx("選んだ1マスの値", "Values of the selected pixel");
    el(".ib-swatch").style.background =
      mode === "noise"
        ? `rgb(${sample(after)[0]},${sample(after)[0]},${sample(after)[0]})`
        : `rgb(${(mode === "rgb" ? mixed : rgb).join(",")})`;
    el("[data-pixel-values]").textContent =
      mode === "pixels"
        ? tx(`左から${px + 1}個目・上から${py + 1}個目`, `Column ${px + 1} · row ${py + 1}`)
        : mode === "rgb"
          ? `R ${mixed[0]} · G ${mixed[1]} · B ${mixed[2]}`
          : mode === "noise"
            ? tx(
                `処理前 ${sample(before)[0]} → 処理後 ${sample(after)[0]}`,
                `Before ${sample(before)[0]} → after ${sample(after)[0]}`,
              )
            : `${tx("赤", "Red")} ${rgb[0]} · ${tx("緑", "Green")} ${rgb[1]} · ${tx("青", "Blue")} ${rgb[2]}${mode === "gray" ? tx(` → 明るさ ${sample(after)[0]}`, ` → brightness ${sample(after)[0]}`) : ""}`;
    el(".ib-explanation").textContent = {
      pixels: tx(
        "この画像は横220×縦160＝35,200画素です。コンピューターは、それぞれの場所の色を数値として扱います。この拡大ではマスを大きく見せているだけで、新しい細部が増えるわけではありません。",
        "This image has 220 × 160 = 35,200 pixels. A computer represents the colour at each location with numbers. Magnification here makes the cells larger; it does not add new detail.",
      ),
      rgb: tx(
        "ここでは各値が0〜255で、大きいほどその色の成分が強くなります。画面の光を足し合わせる考え方なので、絵の具の混ぜ方とは違います。画像を選ぶと、その画素の色をつまみに取り込めます。",
        "Each component here ranges from 0 to 255; a larger value means a stronger component. This represents adding light on a screen, not mixing paint. Select a pixel in the image to copy its colour into the sliders.",
      ),
      gray: tx(
        "白黒の画像では、1マスを1つの明るさの値で表します。0は黒、255は白、その間は灰色です。白黒化と、ノイズを減らす処理は別です。",
        "A grayscale pixel has one brightness value: 0 is black, 255 is white, and values in between are gray. Grayscale conversion and noise reduction are different operations.",
      ),
      noise: tx(
        "近くのマスの値を混ぜて平均すると、細かなばらつきが小さくなります。この処理を平滑化と呼びます。強くすると、物の境界や細い線もぼけます。",
        "A weighted average of nearby pixels reduces small fluctuations. This is smoothing. Stronger smoothing also blurs boundaries and fine lines.",
      ),
    }[mode];
    el(".ib-rgb-controls").hidden = mode !== "rgb";
    for (const [i, channel] of ["r", "g", "b"].entries()) {
      el<HTMLInputElement>(`#image-${channel}`).value = String(mixed[i]);
      el(`output[for="image-${channel}"]`).textContent = String(mixed[i]);
    }
    const equal = mixed.every((v) => v === mixed[0]);
    el(".ib-colour-observation").textContent = equal
      ? mixed[0] === 0
        ? tx(
            "すべて0：光の成分がなく、黒になります。",
            "All zero: no light components, so the colour is black.",
          )
        : mixed[0] === 255
          ? tx(
              "すべて255：赤・緑・青を合わせると白になります。",
              "All 255: red, green and blue combine to make white.",
            )
          : tx(
              "3つが同じ値：黒と白の間の灰色になります。",
              "Equal components: a shade of gray between black and white.",
            )
      : mixed[0] === 255 && mixed[1] === 255 && mixed[2] === 0
        ? tx("赤255＋緑255・青0：黄色になります。", "Red 255 + green 255, blue 0: yellow.")
        : tx(
            "1つの数値を変えるだけでも、できる色が変わります。",
            "Changing just one number changes the resulting colour.",
          );
    const grayValue = Math.floor(0.299 * mixed[0] + 0.587 * mixed[1] + 0.114 * mixed[2]);
    el(".ib-gray-example").hidden = mode !== "gray";
    el("[data-made-colour]").style.background = `rgb(${mixed.join(",")})`;
    el("[data-made-gray]").style.background = `rgb(${grayValue},${grayValue},${grayValue})`;
    el("[data-made-gray-value]").textContent = tx(`明るさ ${grayValue}`, `Brightness ${grayValue}`);
    el(".ib-filter").hidden = mode !== "noise";
    const slider = el<HTMLInputElement>("#image-smoothing");
    slider.value = String(sigma);
    slider.setAttribute(
      "aria-valuetext",
      sigma === 0
        ? tx("処理なし", "No smoothing")
        : tx(`強さ ${sigma.toFixed(1)}`, `Strength ${sigma.toFixed(1)}`),
    );
    el(".ib-filter output").textContent = sigma === 0 ? tx("なし", "None") : sigma.toFixed(1);
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-strength]"))
      button.setAttribute("aria-pressed", String(Number(button.dataset.strength) === sigma));
    el(".ib-observation").textContent =
      sigma === 0
        ? tx("処理なし：左右は同じ画像です。", "No smoothing: the two images are identical.")
        : sigma < 2.5
          ? tx(
              "背景のざらつきと、果物やカップの境界を比べてみましょう。",
              "Compare the background's speckles and the edges of the fruit and cup.",
            )
          : tx(
              "なめらかになりますが、細い線や境界もぼけていませんか。",
              "The image is smoother. Are the thin lines and boundaries also blurred?",
            );
    const done = modes.filter(completed).length;
    const ready = done === modes.length;
    const next = nextExperiment();
    el<HTMLButtonElement>("#image-finish").disabled = !ready || cleared;
    el("#image-finish").hidden = mode !== "noise" || next !== mode;
    el("#image-next").hidden = next === mode;
    updateText(el("#image-next"), `${modeName(next)} ${mode === "noise" ? "↩" : "→"}`);
    updateText(el(".ib-progress"), `${done}/${modes.length} · ${progressHint(next)}`);
    for (const side of ["before", "after"] as const) {
      const canvas = el<HTMLCanvasElement>(`[data-image="${side}"]`);
      const colourPreview = mode === "rgb" && side === "after";
      canvas.tabIndex = colourPreview ? -1 : 0;
      canvas.setAttribute(
        "aria-label",
        colourPreview
          ? `${modeName(mode)}: R ${mixed[0]}, G ${mixed[1]}, B ${mixed[2]}`
          : `${el(`[data-caption="${side}"]`).textContent}. ${tx("矢印キーで選択位置を移動", "Arrow keys move the selected pixel")}. (${px}, ${py})`,
      );
      const closeup = el<HTMLCanvasElement>(`[data-zoom="${side}"]`);
      closeup.parentElement!.hidden = mode === "pixels" || mode === "rgb";
      closeup.setAttribute(
        "aria-label",
        tx("同じ場所の9×9画素を拡大", "Magnified 9-by-9 pixels at the same location"),
      );
      closeup.parentElement!.querySelector("p")!.textContent = tx(
        "同じ場所を拡大\n1マス＝1画素",
        "Same area, magnified\n1 cell = 1 pixel",
      );
    }
    dirty = true;
    draw();
    g.setStatus(heading);
    g.setHud([
      `${tx("画像の大きさ", "Image size")}: ${WIDTH} × ${HEIGHT}`,
      `${tx("選んだ場所", "Selected location")}: ${px}, ${py}`,
      modeName(mode),
    ]);
  }
  function paint(canvas: HTMLCanvasElement, buffer: Uint8ClampedArray, zoom: boolean) {
    const c = canvas.getContext("2d");
    if (!c) return;
    const w = canvas.width,
      h = canvas.height;
    c.clearRect(0, 0, w, h);
    if (zoom) {
      const cell = Math.floor(Math.min(w, h) / 9) - (w === 440 ? 5 : 0);
      const ox = (w - cell * 9) / 2,
        oy = (h - cell * 9) / 2;
      for (let y = -4; y <= 4; y++)
        for (let x = -4; x <= 4; x++) {
          const sx = px + x,
            sy = py + y;
          if (sx < 0 || sx >= WIDTH || sy < 0 || sy >= HEIGHT) continue;
          const value = sample(buffer, sx, sy);
          c.fillStyle =
            value.length === 1
              ? `rgb(${value[0]},${value[0]},${value[0]})`
              : `rgb(${value.join(",")})`;
          c.fillRect(ox + (x + 4) * cell, oy + (y + 4) * cell, cell, cell);
          c.strokeStyle = "rgba(255,255,255,.18)";
          c.lineWidth = 0.5;
          c.strokeRect(ox + (x + 4) * cell, oy + (y + 4) * cell, cell, cell);
        }
      c.strokeStyle = "#000";
      c.lineWidth = 4;
      c.strokeRect(ox + 4 * cell, oy + 4 * cell, cell, cell);
      c.strokeStyle = "#fff";
      c.lineWidth = 2;
      c.strokeRect(ox + 4 * cell, oy + 4 * cell, cell, cell);
      return;
    }
    const source = document.createElement("canvas");
    source.width = WIDTH;
    source.height = HEIGHT;
    const sourceCtx = source.getContext("2d")!;
    const data = sourceCtx.createImageData(WIDTH, HEIGHT);
    if (buffer.length === WIDTH * HEIGHT * 4) data.data.set(buffer);
    else
      for (let i = 0; i < buffer.length; i++) {
        data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = buffer[i];
        data.data[i * 4 + 3] = 255;
      }
    sourceCtx.putImageData(data, 0, 0);
    c.imageSmoothingEnabled = false;
    c.drawImage(source, 0, 0, w, h);
    const x = ((px - 4) * w) / WIDTH,
      y = ((py - 4) * h) / HEIGHT;
    c.strokeStyle = "#000";
    c.lineWidth = 4;
    c.strokeRect(x, y, (9 * w) / WIDTH, (9 * h) / HEIGHT);
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    c.strokeRect(x, y, (9 * w) / WIDTH, (9 * h) / HEIGHT);
  }
  function draw() {
    if (!root || !dirty) return;
    dirty = false;
    const [before, after] = buffers();
    paint(el("[data-image=before]"), before, false);
    if (mode === "rgb") {
      const canvas = el<HTMLCanvasElement>("[data-image=after]");
      const context = canvas.getContext("2d")!;
      context.fillStyle = `rgb(${mixed.join(",")})`;
      context.fillRect(0, 0, canvas.width, canvas.height);
    } else paint(el("[data-image=after]"), after, mode === "pixels");
    if (mode === "gray" || mode === "noise") {
      paint(el("[data-zoom=before]"), before, true);
      paint(el("[data-zoom=after]"), after, true);
    }
  }
  function finish() {
    if (cleared || !modes.every(completed)) return;
    cleared = true;
    refresh();
    g.sfx.clear();
    g.showClear(
      quiz.finish(),
      tx(
        "画像は画素の集まりで、色や明るさを数値で表せます。<br>その値を変える画像処理で、見え方も変わりました。",
        "Images are collections of pixels whose colours and brightness can be represented by numbers.<br>Processing those values changed how the image looked.",
      ),
    );
  }
  function reset() {
    quiz.reset();
    mode = "pixels";
    sigma = 0;
    px = INITIAL_PIXEL.x;
    py = INITIAL_PIXEL.y;
    mixed = [255, 0, 0];
    changedRGB = weak = strong = cleared = false;
    visited.clear();
    visited.add("pixels");
    filtered = model.smooth(0);
    refresh();
    publish();
  }
  function init(ctx: GameContext) {
    g = ctx;
    quiz.mount();
    model = createImageBasicsModel(createImageBasicsScene().cleanRgba, WIDTH, HEIGHT);
    filtered = model.smooth(0);
    canvasWrap = g.canvas.closest<HTMLElement>(".canvas-wrap");
    restoreCompletion = mountLabCompletion(() => {});
    if (canvasWrap) {
      oldDisplay = canvasWrap.style.display;
      canvasWrap.style.display = "none";
    }
    const editor = document.getElementById("block-editor");
    if (editor) editor.style.display = "none";
    build();
    reset();
    offLang = onLangChange(() => {
      const active = document.activeElement as HTMLElement | null;
      let selector = "";
      if (active && root?.contains(active)) {
        if (active.id) selector = `#${active.id}`;
        else {
          const key = ["mode", "image", "color", "strength"].find((key) => active.dataset[key]);
          if (key) selector = `[data-${key}="${active.dataset[key]}"]`;
        }
      }
      build();
      if (selector) root?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
  }
  function update(dt: number) {
    if (isStageInteractionBlocked()) return;
    padClock += dt;
    if (padClock < 0.07) return;
    padClock = 0;
    const pad = readStageGamepads().find(Boolean);
    const x = pad?.axes[2] ?? 0,
      y = pad?.axes[3] ?? 0;
    if (Math.abs(x) > 0.35 || Math.abs(y) > 0.35)
      movePixel(Math.abs(x) > 0.35 ? Math.sign(x) : 0, Math.abs(y) > 0.35 ? Math.sign(y) : 0);
  }
  function dispose() {
    quiz.dispose();
    offLang();
    restoreCompletion();
    if (canvasWrap) canvasWrap.style.display = oldDisplay;
    if (root) {
      unregisterOverlayPad(root);
      root.remove();
      root = undefined;
    }
  }
  return {
    id: "image_processing",
    name: "Image Processing",
    lesson: "Image Processing",
    lessonCmd: "ros2 topic echo /robot/front_camera/image_raw",
    ros2: {
      title: "Image Processing — Pixels, Grayscale and Smoothing",
      summary:
        "果物とカップの画像で、画素の並び、RGB（Red, Green, Blue）の色づくり、グレースケール化、ガウシアン平滑化によるノイズ低減を順に試します。固定した写真調の生成画像を使うJavaScriptの教材で、実機のカメラ画像ではありません。OpenCVやROS 2自体は実行していません。",
      msgTypes: ["sensor_msgs/msg/Image", "std_msgs/msg/String"],
      cli: [
        "ros2 topic echo /robot/front_camera/image_raw --once",
        "ros2 topic echo /image_processing/result",
        "ros2 topic info /robot/front_camera/image_raw",
      ],
      state: {
        nodes: ["/camera", "/image_processing"],
        topics: [
          {
            name: "/robot/front_camera/image_raw",
            type: "sensor_msgs/msg/Image",
            pub: ["/camera"],
            sub: ["/image_processing"],
          },
          {
            name: "/image_processing/result",
            type: "std_msgs/msg/String",
            pub: ["/image_processing"],
          },
        ],
      },
      python: `import cv2
from cv_bridge import CvBridge
bridge = CvBridge()

def callback(msg):
    rgb = bridge.imgmsg_to_cv2(msg, "rgb8")
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    smooth = cv2.GaussianBlur(gray, (0, 0), sigmaX=1.0)
    cv2.imshow("before", gray)
    cv2.imshow("after", smooth)
    cv2.waitKey(1)`,
      realWorld: tx(
        "実機の画像には撮影時のノイズが含まれることがあります。平滑化はばらつきを抑える一方、境界や細部もぼかします。必要な情報を残せる強さを、用途に合わせて選びます。",
        "Camera images can contain noise. Smoothing reduces fluctuations but also blurs boundaries and fine detail. Choose a strength that preserves information needed for the task.",
      ),
    },
    init,
    reset,
    dispose,
    update,
    draw,
  };
}

export default defineStage({
  mode: "lesson",
  order: 13,
  diagram: () =>
    lessonFlow({
      caption: {
        ja: "画素を見て、色や明るさの数値を変え、処理前後を比べます。",
        en: "Inspect pixels, change colour values, and compare the result.",
      },
      steps: [
        {
          icon: "image",
          title: {
            ja: "画素を拡大して見る",
            en: "Inspect the pixels",
          },
          text: {
            ja: "画像を選び、9×9画素の色の並びを観察します。",
            en: "Select part of the image to inspect its 9 × 9 pixels.",
          },
        },
        {
          icon: "settings",
          title: {
            ja: "色と明るさを変える",
            en: "Change colour values",
          },
          text: {
            ja: "RGBで色をつくり、白黒の値への変換も比べます。",
            en: "Mix RGB colours and compare their grayscale values.",
          },
        },
        {
          icon: "compare",
          title: {
            ja: "ざらつきと細部を比べる",
            en: "Compare noise and detail",
          },
          text: {
            ja: "平滑化を弱く・強くし、減るノイズと失う細部を見ます。",
            en: "Compare Gentle and Strong smoothing for noise and detail.",
          },
        },
      ],
    }),
  lessonModal: {
    title: {
      ja: "画素の数値を変えて、画像の見え方を比べる",
      en: "Change pixel values and compare images",
    },
    learn: {
      ja: "画像は、小さな色のマス（画素）の集まりです。拡大・色づくり・白黒化・ノイズ低減を試し、数値の計算が見え方をどう変えるか確かめます。",
      en: "Images are grids of coloured pixels. Try magnification, RGB colour mixing, grayscale, and noise reduction to see how changing numbers changes an image.",
    },
    goal: {
      ja: "4つの実験を開き、「色をつくる」でRGBを変えます。ノイズ低減で「弱く」と「強く」を比べ、「比較を終える」を押しましょう。",
      en: "Visit all four experiments. Change RGB in Make a colour, compare Gentle and Strong noise reduction, then select Finish comparing.",
    },
    first: {
      ja: "写真のカップやレモンの境目をタップ／クリックします。右の9×9画素の拡大表示で、色の違うマスを見つけてみましょう。",
      en: "Tap or click a boundary around the cup or lemon. Find the differently coloured cells in the 9 × 9 magnified view on the right.",
    },
    details: {
      ja: "Pixelはpicture element（画像の要素）に由来します。この教材のRGB（Red, Green, Blue）は各成分8ビット・0〜255で、色の表現に合計24ビットを使います（透明度は別です）。グレースケールには0.299R + 0.587G + 0.114Bを整数化した値を使います。平滑化は、近い画素ほど大きな重みを付けるガウシアンフィルタです。強さは標準偏差σに対応します。ノイズは比較用に加えたもので、処理を変えても同じ入力を使います。ノイズを減らしても、元の画像を完全に復元できるとは限りません。",
      en: "Pixel comes from picture element. This lesson uses RGB (Red, Green, Blue) with 8 bits per component, each ranging from 0 to 255: 24 bits for colour, excluding transparency. Grayscale uses the integer part of 0.299R + 0.587G + 0.114B. Smoothing uses a Gaussian filter that weights closer pixels more heavily; strength corresponds to standard deviation sigma. Noise is added for comparison, and all strengths use the same input. Noise reduction does not guarantee recovery of the original image.",
    },
  },
  build: makeImageProcessing,
});
