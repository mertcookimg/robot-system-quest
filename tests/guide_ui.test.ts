// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
// Real Guide DOM and stage metadata; canvas pixels are not evaluated here.
import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

let browser: TestBrowser;
let server: ViteDevServer;
let setLang: (lang: "ja" | "en") => void;
let mobileQuery: { matches: boolean; dispatchEvent(event: Event): boolean };
let notifyHeaderResize: () => void;

const element = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;
const dialog = () => element<HTMLDialogElement>("stage-dialog");
const content = () => element("dialog-content");
const videoDisclosure = (mode: "game" | "lesson") =>
  element(`${mode}-video-content`).querySelector<HTMLDetailsElement>(".stage-video-disclosure")!;

function setVideoOpen(mode: "game" | "lesson", open: boolean): void {
  const disclosure = videoDisclosure(mode);
  disclosure.open = open;
  // Happy DOM does not consistently schedule the native toggle event.
  disclosure.dispatchEvent(new Event("toggle"));
}

function openStage(id: string): void {
  dialog().close();
  document.querySelector<HTMLButtonElement>(`[data-stage-id="${id}"]`)!.click();
  assert.equal(dialog().open, true);
}

function resizeMobile(matches: boolean): void {
  mobileQuery.matches = matches;
  mobileQuery.dispatchEvent(new Event("change"));
}

before(async () => {
  browser = new TestBrowser({
    url: "http://localhost/guide/",
  });
  class Query extends browser.EventTarget {
    matches: boolean;
    constructor(
      public media: string,
      matches: boolean,
    ) {
      super();
      this.matches = matches;
    }
  }
  const mobile = new Query("(max-width: 760px)", true);
  mobileQuery = mobile as unknown as typeof mobileQuery;
  browser.matchMedia = ((query: string) =>
    query === mobile.media
      ? mobile
      : new Query(query, query.includes("prefers-reduced-motion"))) as typeof browser.matchMedia;
  browser.requestAnimationFrame = () => 0;
  browser.cancelAnimationFrame = () => {};
  // Happy DOM has no layout engine. Deliver header resizes explicitly.
  class Resize extends browser.ResizeObserver {
    constructor(private callback: ResizeObserverCallback) {
      super();
    }
    observe(target?: Element) {
      if (target?.matches(".guide-header"))
        notifyHeaderResize = () => this.callback([], this as unknown as ResizeObserver);
    }
  }
  browser.installGlobals([...SHELL_GLOBALS, "NodeFilter"], { ResizeObserver: Resize });
  browser.HTMLCanvasElement.prototype.getContext = function () {
    const pixels = (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    });
    return new Proxy(
      { canvas: this },
      {
        get(target, key) {
          if (key === "canvas") return target.canvas;
          if (key === "createImageData") return pixels;
          if (key === "getImageData")
            return (_x: number, _y: number, width: number, height: number) => pixels(width, height);
          if (key === "measureText") return (text: string) => ({ width: text.length * 7 });
          if (String(key).startsWith("create") && String(key).endsWith("Gradient"))
            return () => ({ addColorStop() {} });
          return () => {};
        },
      },
    );
  } as typeof browser.HTMLCanvasElement.prototype.getContext;
  await loadPageBody("guide");
  server = await createTestServer();
  ({ setLang } = await server.ssrLoadModule("/src/i18n/index.ts"));
  setLang("ja");
  await server.ssrLoadModule("/src/guide/main.ts");
});

beforeEach(() => {
  dialog().close();
  element<HTMLButtonElement>("menu-close").click();
  setLang("ja");
  resizeMobile(true);
});

after(async () => {
  await browser?.dispose(server);
});

test("Guide renders all 38 stages and preserves direct Lesson/Game links", () => {
  assert.equal(document.querySelectorAll("#lesson-grid .stage-card").length, 24);
  assert.equal(document.querySelectorAll("#game-grid .stage-card").length, 14);
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    const games = document.querySelectorAll("#game-grid .stage-card").length;
    const lessons = document.querySelectorAll("#lesson-grid .stage-card").length;
    assert.equal(element("stage-count").textContent, String(games + lessons));
    for (const id of ["game-count", "nav-game-count"])
      assert.equal(element(id).textContent, String(games));
    for (const id of ["lesson-count", "nav-lesson-count"])
      assert.equal(element(id).textContent, String(lessons));
  }
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".stage-open-button")) {
    assert.equal(new URL(link.href).searchParams.get("direct"), "stage");
    assert.equal(link.hash.slice(1), link.dataset.guidePlayStage);
  }
});

test("cards, video chapters and guide headings use the same catalog numbering", () => {
  for (const mode of ["game", "lesson"]) {
    const cards = element(`${mode}-grid`).querySelectorAll(".stage-card");
    for (const [index, card] of cards.entries()) {
      const id = card.querySelector<HTMLButtonElement>("[data-stage-id]")!.dataset.stageId!;
      const code = `${mode === "game" ? "G" : "L"}${String(index + 1).padStart(2, "0")}`;
      assert.equal(card.querySelector(".stage-code")!.textContent, code, id);
      const chapter = element(`${mode}-video-content`).querySelector(
        `[data-video-chapter="${id}"] .video-chapter-number`,
      );
      assert.equal(chapter?.textContent, code, id);
      openStage(id);
      assert.equal(
        content().querySelector(".dialog-kicker")!.textContent,
        `${mode.toUpperCase()} ${index + 1}`,
        id,
      );
    }
  }
});

test("guide articles escape stage and graph text, including entries without a video or diagram", async () => {
  const { stageArticle } = await server.ssrLoadModule("/src/guide/stage_article.ts");
  const { getStage } = await server.ssrLoadModule("/src/guide/stages.ts");
  const stage = getStage("action_builder");
  const name = `<strong>Look & "listen"</strong>`;
  const channel = { name, type: "example/<em>Reading</em>" };
  const article = document.createElement("div");
  article.innerHTML = stageArticle({
    ...stage,
    id: "fixture",
    name,
    diagram: "",
    ros2: {
      ...stage.ros2,
      state: { nodes: [name], topics: [channel], services: [channel], actions: [channel] },
    },
  });
  assert.equal(article.querySelector("h2")!.textContent, name);
  assert.equal(article.querySelector(".dialog-video-link"), null);
  assert.ok(article.querySelector(".guide-diagram .generic-flow"));
  assert.equal(article.querySelector(".node-strip strong, .topic-list em"), null);
  assert.deepEqual(
    [...article.querySelectorAll(".topic-list code")].map((el) => el.textContent),
    [name, name, name],
  );
  assert.match(article.querySelector(".action-graph-entry p")!.textContent!, /Client —.*Server —/);
});

test("each lesson exposes full term names and optional meanings in both languages", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    openStage("ik_reach");
    assert.match(content().querySelector(".lesson-term-names")!.textContent!, /Inverse Kinematics/);
    assert.match(content().querySelector(".guide-terms")!.textContent!, /Inverse Kinematics/);
    assert.equal(content().querySelector<HTMLDetailsElement>(".guide-terms")!.open, false);
    openStage("lidar_avoidance");
    assert.match(
      content().querySelector(".lesson-term-names")!.textContent!,
      /Light Detection and Ranging/,
    );
  }
});

test("image basics Guide postpones technical names while retaining the complete optional glossary", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    openStage("image_processing");
    assert.equal(content().querySelector(".lesson-term-names"), null);
    const terms = content().querySelector<HTMLDetailsElement>(".guide-terms")!;
    assert.ok(terms);
    assert.equal(terms.open, false);
    assert.match(terms.textContent!, /picture element/);
    assert.match(terms.textContent!, /Red, Green, Blue/);
    assert.match(terms.textContent!, /Gaussian smoothing/);
  }
});

test("Behavior Tree guide asks learners to edit both parents and evaluate both passage scenes", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    openStage("behavior_tree");
    const exercise = content().querySelector(".exercise-card")!.textContent!;
    assert.match(exercise, lang === "ja" ? /同じ木/ : /same tree/);
    assert.match(
      exercise,
      lang === "ja" ? /直進を試さず迂回/ : /without trying the blocked straight route/,
    );
    assert.match(
      content().textContent!,
      lang === "ja" ? /2つの親ノード/ : /top parent and the straight-route parent/,
    );
    assert.match(content().textContent!, /Fallback/);
    assert.match(content().textContent!, /Sequence/);
    assert.match(content().textContent!, /RUNNING/);
    assert.match(content().textContent!, /SUCCESS/);
    assert.match(content().textContent!, /FAILURE/);
    assert.match(
      content().textContent!,
      lang === "ja" ? /ロボットの故障ではありません/ : /not a robot fault/,
    );
    assert.doesNotMatch(exercise, /3秒|4秒|再試行|three-second|four seconds|retry/);
  }
});

test("Guide reads bilingual metadata without registering executable stages", async () => {
  const runtime = await server.ssrLoadModule("/src/core/stage_def.ts");
  assert.equal(runtime.getStages().length, 0);
  const catalog = await server.ssrLoadModule("/src/guide/stages.ts");
  const delivery = catalog.getStages().find((stage: { id: string }) => stage.id === "delivery");
  assert.ok(delivery);
  setLang("ja");
  assert.match(delivery.ros2.title, /ロボット/);
  setLang("en");
  assert.match(delivery.ros2.title, /drive the robot/);
  assert.equal(delivery.init, undefined);
  assert.equal(delivery.update, undefined);
  assert.equal(catalog.getStageModes().get("world_model"), "lesson");
  assert.equal(catalog.getLessonNumbers().get("world_model"), 24);
});

test("Guide distinguishes simulated mapping and localization from full SLAM and AMCL", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    openStage("mapping_mission");
    const mapping = content().querySelector(".lesson-main")!.textContent!;
    assert.match(mapping, /Simultaneous Localization and Mapping/);
    assert.match(mapping, lang === "ja" ? /位置と向きを既知/ : /pose is known/);
    openStage("localization_mission");
    const localization = content().querySelector(".lesson-main")!.textContent!;
    assert.match(localization, /600/);
    assert.match(localization, /Adaptive Monte Carlo Localization/);
    assert.match(localization, lang === "ja" ? /壁までの距離/ : /distance measurements/);
    assert.match(
      content().querySelector(".exercise-card")!.textContent!,
      lang === "ja" ? /機体は移動しません/ : /does not move the robot/,
    );
  }
});

test("Guide states the feedback and vision simplifications in both languages", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const stage of ["feedback_controller", "feedback_mission"]) {
      openStage(stage);
      assert.match(
        content().querySelector(".lesson-main")!.textContent!,
        lang === "ja" ? /誤差のないOdometry/ : /error-free odometry/,
      );
    }
    openStage("image_processing");
    const imageBasics = content().querySelector(".lesson-main")!.textContent!;
    assert.match(imageBasics, /RGB/);
    assert.match(imageBasics, lang === "ja" ? /画素/ : /pixel/i);
    assert.match(imageBasics, lang === "ja" ? /なめらか|平滑化/ : /smooth/i);
    assert.doesNotMatch(imageBasics, /F1|Canny|Non-Maximum Suppression/);
    openStage("edge_detection");
    assert.match(content().querySelector(".lesson-main")!.textContent!, /Non-Maximum Suppression/);
    assert.match(
      content().querySelector(".lesson-main")!.textContent!,
      lang === "ja" ? /色の分類は行いません/ : /not colour classes/,
    );
  }
});

test("Guide translates its introductions and keeps the selected language on app links", () => {
  for (const lang of ["en", "ja"] as const) {
    setLang(lang);
    if (lang === "en") {
      for (const introduction of document
        .querySelector("main")!
        .querySelectorAll(
          ".hero-copy > p, .hero-learn-tags, .section-heading > p, .skill-card, .catalogue-guide, .flow-card",
        )) {
        assert.doesNotMatch(introduction.textContent!, /[ぁ-んァ-ヶ一-龥]/);
      }
    }
    openStage("navigation");
    const links = [...document.querySelectorAll<HTMLAnchorElement>("a[data-lang-link]")];
    assert.ok(links.length >= 43);
    for (const link of links) {
      const url = new URL(link.href);
      assert.equal(url.searchParams.get("lang"), lang);
      if (link.dataset.guidePlayStage) {
        assert.equal(url.searchParams.get("direct"), "stage");
        assert.equal(url.hash.slice(1), link.dataset.guidePlayStage);
      }
    }
    assert.equal(new URL(location.href).searchParams.get("stage"), "navigation");
  }
});

test("Pub/Sub and TF guides describe the available ports and sliders in both languages", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    openStage("pubsub_builder");
    const exercise = content().querySelector(".exercise-card")!.textContent!;
    assert.match(exercise, /\/cmd_vel/);
    assert.doesNotMatch(exercise, /二つのSubscriber|two Subscribers/);
    openStage("tf_puzzle");
    const instructions = content().querySelector(".mechanism-steps")!.textContent!;
    assert.match(instructions, /tx/);
    assert.match(instructions, /ty/);
    assert.match(instructions, /yaw/);
    assert.doesNotMatch(instructions, /TF Treeから|Build.*tree/);
  }
});

test("Action guide shows the actual Action endpoints and requests only implemented operations", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    openStage("action_builder");
    const action = content().querySelector(".action-graph-entry")!.textContent!;
    assert.match(action, /\/navigate_to_pose/);
    assert.match(action, /nav2_msgs\/action\/NavigateToPose/);
    assert.match(action, /Client\s+\/nav_client/);
    assert.match(action, /Server\s+\/nav_server/);
    const steps = content().querySelector(".mechanism-steps")!.textContent!;
    assert.match(steps, /distance_remaining/);
    assert.match(steps, /SUCCEEDED/);
    assert.doesNotMatch(steps, /Cancel|cancel/i);
  }
});

test("static diagrams and example commands do not claim to execute live communication", () => {
  setLang("en");
  openStage("action_builder");
  assert.match(content().querySelector(".lesson-visual")!.textContent!, /CONCEPT DIAGRAM/);
  assert.match(content().querySelector(".lesson-visual-status")!.textContent!, /COMMAND EXAMPLE/);
  assert.doesNotMatch(content().querySelector(".lesson-visual")!.textContent!, /LIVE|RUNNING/);
  assert.equal(content().querySelector(".topic-pulse"), null);
  openStage("delivery");
  assert.match(content().querySelector(".lesson-visual-bar")!.textContent!, /DEMO ANIMATION/);
});

test("mini lab cards pair the translated action with the first goal in the matching article", () => {
  for (const lang of ["en", "ja"] as const) {
    setLang(lang);
    for (const [id, ja, en] of [
      ["imitation_learning", /自分の操作を記録/, /Record your controls/],
      ["reinforcement_learning", /報酬を設定/, /Choose rewards/],
      ["vla_lab", /画像 ＋ 指示/, /Image \+ instruction/],
      ["world_model", /結果を予想/, /Predict the outcome/],
    ] as const) {
      const card = document.querySelector(`[data-stage-id="${id}"]`)!.closest(".stage-card")!;
      const [action, goal] = card.querySelectorAll(".stage-at-glance strong");
      assert.match(action.textContent!, lang === "ja" ? ja : en, id);
      openStage(id);
      assert.equal(goal.textContent, content().querySelector(".goal-grid p")!.textContent, id);
    }
  }
});

test("World Model starts with a short insight and keeps technical scope in closed details", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    openStage("world_model");
    const insight = content().querySelector(".insight-box p")!.textContent!;
    const details = content().querySelector<HTMLDetailsElement>(".guide-deepening")!;
    assert.ok(insight.length < (lang === "ja" ? 150 : 240));
    assert.equal(details.open, false);
    assert.match(details.textContent!, /4,000/);
    assert.match(details.textContent!, /40/);
    assert.ok(content().querySelector(".exercise-section")!.compareDocumentPosition(details) & 4);
  }
});

test("learning-model implementation details and ROS references remain optional", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const [stage, technical] of [
      ["imitation_learning", /Adam/],
      ["reinforcement_learning", /600/],
      ["vla_lab", /softmax/],
    ] as const) {
      openStage(stage);
      const details = content().querySelector<HTMLDetailsElement>(".guide-deepening")!;
      assert.ok(details, stage);
      assert.equal(details.open, false);
      assert.doesNotMatch(content().querySelector(".insight-box")!.textContent!, technical);
      assert.match(details.textContent!, technical);
      details.querySelector("summary")!.click();
      assert.equal(details.open, true);
      for (const reference of content().querySelectorAll<HTMLDetailsElement>(
        ".guide-communication, .guide-reference",
      ))
        assert.equal(reference.open, false);
    }
    openStage("delivery");
    assert.equal(content().querySelector(".guide-reference, .guide-communication"), null);
  }
});

test("RL guide distinguishes the required before/after comparison from optional reward changes", () => {
  openStage("reinforcement_learning");
  const exercise = content().querySelector(".exercise-card")!.textContent!;
  assert.match(exercise, /ここまででLessonを完了/);
  assert.match(exercise, /発展課題/);
  setLang("en");
  openStage("reinforcement_learning");
  assert.match(content().querySelector(".exercise-card")!.textContent!, /optional extension/);
});

test("opening the next Guide returns its scroll and stage query to the new introduction", () => {
  openStage("world_model");
  dialog().scrollTop = 800;
  content().scrollTop = 500;
  openStage("pubsub_builder");
  assert.equal(dialog().scrollTop, 0);
  assert.equal(content().scrollTop, 0);
  assert.equal(new URL(location.href).searchParams.get("stage"), "pubsub_builder");
});

test("the native dialog can restore focus to the card that opened it", (t) => {
  const button = document.querySelector<HTMLButtonElement>('[data-stage-id="delivery"]')!;
  element("menu-toggle").focus();
  // Happy DOM doesn't implement native dialog focus restoration. Check what
  // the browser would record as the previous focus when opening the dialog.
  const showModal = dialog().showModal.bind(dialog());
  let openedFromCard = false;
  t.mock.method(dialog(), "showModal", () => {
    openedFromCard = document.activeElement === button;
    showModal();
  });
  button.click();
  assert.equal(openedFromCard, true);
  assert.equal(document.activeElement?.id, "dialog-stage-title");
});

test("mobile menu hides closed links, traps focus while open and restores it on Escape", () => {
  const sidebar = element("guide-sidebar");
  const toggle = element<HTMLButtonElement>("menu-toggle");
  const close = element<HTMLButtonElement>("menu-close");
  assert.equal(sidebar.inert, true);
  assert.equal(sidebar.getAttribute("aria-hidden"), "true");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  toggle.focus();
  toggle.click();
  assert.equal(sidebar.inert, false);
  assert.equal(document.querySelector<HTMLElement>(".guide-shell")!.inert, true);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(document.activeElement, close);
  const last = [...sidebar.querySelectorAll<HTMLElement>("a[href], button")].at(-1)!;
  close.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }),
  );
  assert.equal(document.activeElement, last);
  last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  assert.equal(document.activeElement, close);
  close.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
  assert.equal(sidebar.inert, true);
  assert.equal(document.querySelector<HTMLElement>(".guide-shell")!.inert, false);
  assert.equal(document.activeElement, toggle);
  sidebar.scrollTop = 450;
  toggle.click();
  assert.equal(sidebar.scrollTop, 0, "Reopening shows the focused close button");
  close.click();
});

test("menu links focus their section and resizing restores desktop navigation", () => {
  element<HTMLButtonElement>("menu-toggle").click();
  element("guide-sidebar").querySelector<HTMLAnchorElement>('a[href="#skills"]')!.click();
  assert.equal(document.activeElement, element("skills"));
  assert.equal(element("guide-sidebar").inert, true);
  element<HTMLButtonElement>("menu-toggle").click();
  resizeMobile(false);
  assert.equal(element("guide-sidebar").inert, false);
  assert.equal(document.querySelector<HTMLElement>(".guide-shell")!.inert, false);
  assert.equal(element("menu-toggle").getAttribute("aria-expanded"), "false");
  assert.equal(document.activeElement, element("guide-sidebar").querySelector("a[href]"));
  resizeMobile(true);
  assert.equal(element("guide-sidebar").inert, true);
  assert.equal(document.activeElement, element("menu-toggle"));
});

test("closing the mobile menu returns focus to the opener even for pointer activation", () => {
  const toggle = element<HTMLButtonElement>("menu-toggle");
  for (const dismiss of ["menu-close", "mobile-scrim"]) {
    element("guide-lang").querySelector<HTMLButtonElement>("button")!.focus();
    // Pointer activation does not always focus the button that opened the menu.
    toggle.click();
    element(dismiss).click();
    assert.equal(document.activeElement?.id, "menu-toggle");
  }
});

test("section links and videos share the current sticky header height across rotation", () => {
  const header = document.querySelector<HTMLElement>(".guide-header")!;
  try {
    for (const height of [125, 71, 76]) {
      Object.defineProperty(header, "offsetHeight", { configurable: true, value: height });
      notifyHeaderResize();
      assert.equal(
        document.documentElement.style.getPropertyValue("--guide-header-height"),
        `${height}px`,
      );
    }
  } finally {
    Reflect.deleteProperty(header, "offsetHeight");
    notifyHeaderResize();
  }
});

test("opening a link in another tab or widening the page preserves the focused menu link", () => {
  const sidebar = element("guide-sidebar");
  const link = sidebar.querySelector<HTMLAnchorElement>('a[href="#lesson-videos"]')!;
  setVideoOpen("lesson", false);
  element("menu-toggle").click();
  link.focus();
  // Suppress Happy DOM's default navigation after the app has handled the click.
  document.addEventListener("click", (event) => event.preventDefault(), { once: true });
  link.dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true, cancelable: true }));
  assert.equal(sidebar.inert, false);
  assert.equal(videoDisclosure("lesson").open, false);
  assert.equal(document.activeElement === link, true);
  resizeMobile(false);
  assert.equal(document.activeElement === link, true);
});

test("all Lesson guides and chapters use the selected walkthrough's timestamps", () => {
  // Chapter order and times from the Japanese and English YouTube descriptions.
  const chapters = [
    ["pubsub_builder", "00:00", "00:00"],
    ["service_builder", "01:01", "01:04"],
    ["action_builder", "02:27", "02:32"],
    ["param_tuner", "03:27", "03:33"],
    ["feedforward_controller", "04:21", "04:26"],
    ["feedforward_mission", "05:27", "05:32"],
    ["feedback_controller", "06:27", "06:35"],
    ["feedback_mission", "07:45", "07:54"],
    ["lidar_avoidance", "08:48", "09:00"],
    ["tf_puzzle", "09:54", "10:07"],
    ["mapping_mission", "10:59", "11:08"],
    ["localization_mission", "12:11", "12:22"],
    ["navigation", "13:16", "13:20"],
    ["behavior_tree", "14:21", "14:26"],
    ["image_processing", "15:41", "15:46"],
    ["edge_detection", "16:59", "17:02"],
    ["object_detection", "18:30", "18:27"],
    ["joint_teleop", "19:51", "19:49"],
    ["ik_reach", "20:52", "20:49"],
    ["pick_place", "21:57", "21:57"],
    ["imitation_learning", "22:57", "22:58"],
    ["reinforcement_learning", "25:32", "25:33"],
    ["vla_lab", "26:48", "26:50"],
    ["world_model", "27:58", "27:59"],
  ] as const;
  assert.equal(document.querySelectorAll("#lesson-grid .stage-video-link").length, 24);
  assert.equal(document.querySelectorAll("#game-grid .stage-video-link").length, 14);
  for (const [lang, videoId] of [
    ["ja", "bnmi8m8xSAs"],
    ["en", "eAEYLMIAbHA"],
  ] as const) {
    setLang(lang);
    const buttons = element("lesson-video-content").querySelectorAll("[data-video-chapter]");
    assert.equal(buttons.length, chapters.length);
    for (const [index, [stageId, ja, en]] of chapters.entries()) {
      const time = lang === "ja" ? ja : en;
      const [minutes, remainder] = time.split(":").map(Number);
      const seconds = minutes * 60 + remainder;
      const button = buttons[index];
      assert.equal(button.getAttribute("data-video-chapter"), stageId);
      assert.equal(
        button.querySelector(".video-chapter-number")!.textContent,
        `L${String(index + 1).padStart(2, "0")}`,
      );
      assert.equal(button.querySelector("time")!.textContent, time);
      assert.equal(button.querySelector("time")!.getAttribute("datetime"), `PT${seconds}S`);

      openStage(stageId);
      const link = content().querySelector<HTMLAnchorElement>(".dialog-video-link")!;
      const url = new URL(link.href);
      assert.equal(url.origin, "https://www.youtube.com");
      assert.equal(url.searchParams.get("v"), videoId);
      assert.equal(url.searchParams.get("t"), `${seconds}s`);
      assert.equal(url.searchParams.has("lang"), false);
      assert.equal(link.hasAttribute("data-lang-link"), false);
      assert.equal(link.querySelector("time")!.textContent, time);
      assert.equal(
        link.querySelector(".video-link-label")!.textContent,
        lang === "ja" ? "動画で見る" : "Watch video",
      );
      assert.match(link.getAttribute("aria-label")!, lang === "ja" ? /動画で見る/ : /Watch video/);
      assert.equal(link.target, "_blank");
      assert.ok(link.relList.contains("noopener"));
      assert.ok(link.relList.contains("noreferrer"));
      // Cards are rendered once on page load. This fixture starts in Japanese.
      if (lang === "ja") {
        const card = document
          .querySelector(`[data-stage-id="${stageId}"]`)!
          .closest(".stage-card")!;
        const cardLink = card.querySelector<HTMLAnchorElement>(".stage-video-link")!;
        assert.equal(cardLink.href, link.href);
        assert.equal(cardLink.querySelector("time")!.textContent, time);
        assert.equal(cardLink.querySelector(".video-link-label")!.textContent, "動画で見る");
      }
    }
  }
});

test("walkthrough loads on request, seeks chapters and preserves the chapter when changing editions", () => {
  const videos = element("lesson-video-content");
  const player = () => videos.querySelector<HTMLIFrameElement>(".lesson-video-player iframe");
  const thumbnail = () =>
    videos.querySelector<HTMLImageElement>(".stage-video-summary-thumbnail img")!;
  const edition = (lang: string) =>
    videos.querySelector<HTMLButtonElement>(`[data-video-lang="${lang}"]`)!;
  const details = () => videos.querySelector<HTMLDetailsElement>(".lesson-video-chapters")!;
  const finalChapterTime = () => videos.querySelector('[data-video-chapter="world_model"] time')!;
  assert.equal(videoDisclosure("lesson").open, false);
  assert.equal(videoDisclosure("game").open, false);
  assert.match(thumbnail().src, /\/bnmi8m8xSAs\/hqdefault\.jpg$/);
  setVideoOpen("lesson", true);
  assert.equal(details().open, false);
  assert.equal(videos.querySelectorAll("[data-video-chapter]").length, 24);
  assert.equal(player(), null);
  assert.equal(edition("ja").getAttribute("aria-pressed"), "true");
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /日本語の画面内解説/);

  edition("en").click();
  assert.equal(player(), null);
  assert.equal(edition("en").getAttribute("aria-pressed"), "true");
  assert.equal(edition("ja").getAttribute("aria-pressed"), "false");
  assert.match(thumbnail().src, /\/eAEYLMIAbHA\/hqdefault\.jpg$/);
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /英語の画面内解説/);
  assert.equal(finalChapterTime().textContent, "27:59");
  assert.equal(finalChapterTime().getAttribute("datetime"), "PT1679S");
  assert.equal(document.documentElement.lang, "ja");
  videos.querySelector<HTMLButtonElement>("[data-video-play]")!.click();
  let url = new URL(player()!.src);
  assert.equal(url.origin, "https://www.youtube-nocookie.com");
  assert.equal(url.pathname, "/embed/eAEYLMIAbHA");
  assert.equal(url.searchParams.get("start"), "0");
  assert.equal(url.searchParams.get("autoplay"), "1");
  assert.equal(document.activeElement, element("lesson-video-player"));

  details().open = true;
  videos.querySelector<HTMLButtonElement>('[data-video-chapter="world_model"]')!.click();
  url = new URL(player()!.src);
  assert.equal(url.searchParams.get("start"), "1679");
  const tryLesson = videos.querySelector<HTMLAnchorElement>(".lesson-video-lesson")!;
  const lessonUrl = new URL(tryLesson.href);
  assert.equal(lessonUrl.hash, "#world_model");
  assert.equal(lessonUrl.searchParams.get("direct"), "stage");
  assert.equal(lessonUrl.searchParams.get("lang"), "ja");
  assert.equal(tryLesson.dataset.guidePlayStage, "world_model");
  assert.equal(videos.querySelectorAll('[data-video-chapter][aria-current="true"]').length, 1);
  assert.equal(
    videos
      .querySelector('[data-video-chapter][aria-current="true"]')!
      .getAttribute("data-video-chapter"),
    "world_model",
  );

  edition("ja").click();
  assert.match(thumbnail().src, /\/bnmi8m8xSAs\/hqdefault\.jpg$/);
  assert.equal(finalChapterTime().textContent, "27:58");
  assert.equal(finalChapterTime().getAttribute("datetime"), "PT1678S");
  url = new URL(player()!.src);
  assert.equal(url.pathname, "/embed/bnmi8m8xSAs");
  assert.equal(url.searchParams.get("start"), "1678");
  assert.equal(url.searchParams.get("autoplay"), "0");
  assert.equal(details().open, true);
  const fallback = videos.querySelector<HTMLAnchorElement>(".lesson-video-youtube")!;
  assert.equal(new URL(fallback.href).searchParams.get("v"), "bnmi8m8xSAs");
  assert.equal(new URL(fallback.href).searchParams.get("t"), "1678s");
  assert.equal(fallback.target, "_blank");
  assert.ok(fallback.relList.contains("noopener"));
  assert.ok(fallback.relList.contains("noreferrer"));

  setLang("en");
  assert.match(thumbnail().src, /\/eAEYLMIAbHA\/hqdefault\.jpg$/);
  url = new URL(player()!.src);
  assert.equal(url.pathname, "/embed/eAEYLMIAbHA");
  assert.equal(url.searchParams.get("start"), "1679");
  assert.equal(details().open, true);
  assert.equal(videoDisclosure("lesson").open, true);
  assert.match(element("lesson-videos-title").textContent!, /All 24 lessons/);
  assert.equal(
    new URL(videos.querySelector<HTMLAnchorElement>(".lesson-video-lesson")!.href).searchParams.get(
      "lang",
    ),
    "en",
  );
  assert.match(
    videos.querySelector(".lesson-video-format")!.textContent!,
    /English on-screen explanations/,
  );
  edition("ja").click();
  assert.match(
    videos.querySelector(".lesson-video-format")!.textContent!,
    /Japanese on-screen explanations/,
  );
});

test("all Game cards, guides and chapters use the supplied English showcase timestamps", () => {
  const chapters = [
    ["delivery", "00:00", 0],
    ["follower", "00:16", 16],
    ["lidar_explorer", "00:32", 32],
    ["patrol", "00:54", 54],
    ["racing", "01:13", 73],
    ["robo_soccer", "01:51", 111],
    ["treasure_map", "02:25", 145],
    ["tag_chase", "02:45", 165],
    ["sumo_battle", "03:21", 201],
    ["battery_rush", "03:45", 225],
    ["robo_kitchen", "04:30", 270],
    ["swarm_rescue", "05:15", 315],
    ["robo_baseball", "05:40", 340],
    ["robo_tennis", "06:08", 368],
  ] as const;
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    assert.equal(document.querySelectorAll("#game-grid .stage-video-link").length, 14);
    for (const [stageId, time, seconds] of chapters) {
      const card = document.querySelector(`[data-stage-id="${stageId}"]`)!.closest(".stage-card")!;
      openStage(stageId);
      const links = [
        card.querySelector<HTMLAnchorElement>(".stage-video-link")!,
        content().querySelector<HTMLAnchorElement>(".dialog-video-link")!,
      ];
      for (const link of links) {
        assert.ok(link);
        const url = new URL(link.href);
        assert.equal(url.origin, "https://www.youtube.com");
        assert.equal(url.searchParams.get("v"), "bTiUXUTwiko");
        assert.equal(url.searchParams.get("t"), `${seconds}s`);
        assert.equal(url.searchParams.has("lang"), false);
        assert.equal(link.hasAttribute("data-lang-link"), false);
        assert.equal(link.querySelector("time")!.textContent, time);
        assert.equal(link.target, "_blank");
        assert.ok(link.relList.contains("noopener"));
        assert.ok(link.relList.contains("noreferrer"));
      }
      const chapter = element("game-video-content").querySelector(
        `[data-video-chapter="${stageId}"]`,
      )!;
      assert.equal(chapter.querySelector("time")!.textContent, time);
      assert.equal(chapter.querySelector("time")!.getAttribute("datetime"), `PT${seconds}S`);
    }
  }
});

test("Game showcase loads on demand and keeps its chapter in both Guide languages", () => {
  const videos = element("game-video-content");
  const player = () => videos.querySelector<HTMLIFrameElement>(".lesson-video-player iframe");
  const details = () => videos.querySelector<HTMLDetailsElement>(".lesson-video-chapters")!;
  const lessonPlayer = () =>
    element("lesson-video-content").querySelector<HTMLIFrameElement>("iframe");
  assert.equal(videoDisclosure("game").open, false);
  setVideoOpen("game", true);
  assert.equal(player(), null);
  assert.equal(details().open, false);
  assert.equal(videos.querySelectorAll("[data-video-chapter]").length, 14);
  assert.equal(videos.querySelector('[data-video-lang="ja"]'), null);
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /英語/);
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /ダーク/);
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /ナレーションなし/);

  const previousLesson = lessonPlayer();
  videos.querySelector<HTMLButtonElement>("[data-video-play]")!.click();
  let url = new URL(player()!.src);
  assert.equal(url.origin, "https://www.youtube-nocookie.com");
  assert.equal(url.pathname, "/embed/bTiUXUTwiko");
  assert.equal(url.searchParams.get("start"), "0");
  assert.equal(url.searchParams.get("autoplay"), "1");
  assert.equal(document.activeElement, element("game-video-player"));
  assert.equal(
    lessonPlayer(),
    previousLesson,
    "Playing a Game video must not reload Lesson playback",
  );

  details().open = true;
  videos.querySelector<HTMLButtonElement>('[data-video-chapter="robo_soccer"]')!.click();
  url = new URL(player()!.src);
  assert.equal(url.searchParams.get("start"), "111");
  assert.equal(videos.querySelectorAll('[data-video-chapter][aria-current="true"]').length, 1);
  assert.equal(
    videos
      .querySelector('[data-video-chapter][aria-current="true"]')!
      .getAttribute("data-video-chapter"),
    "robo_soccer",
  );
  const tryGame = () => videos.querySelector<HTMLAnchorElement>(".lesson-video-lesson")!;
  const gameUrl = new URL(tryGame().href);
  assert.equal(gameUrl.hash, "#robo_soccer");
  assert.equal(gameUrl.searchParams.get("direct"), "stage");
  assert.equal(gameUrl.searchParams.get("lang"), "ja");
  assert.equal(tryGame().dataset.guidePlayStage, "robo_soccer");
  assert.equal(tryGame().dataset.stageMode, "game");

  setLang("en");
  url = new URL(player()!.src);
  assert.equal(url.pathname, "/embed/bTiUXUTwiko");
  assert.equal(url.searchParams.get("start"), "111");
  assert.equal(url.searchParams.get("autoplay"), "0");
  assert.equal(details().open, true);
  assert.equal(videoDisclosure("game").open, true);
  assert.equal(videos.querySelector('[data-video-lang="ja"]'), null);
  assert.match(element("game-videos-title").textContent!, /14 games/i);
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /English/);
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /dark mode/i);
  assert.match(videos.querySelector(".lesson-video-format")!.textContent!, /no spoken narration/i);
  assert.equal(new URL(tryGame().href).searchParams.get("lang"), "en");
  const fallback = videos.querySelector<HTMLAnchorElement>(".lesson-video-youtube")!;
  assert.equal(new URL(fallback.href).searchParams.get("v"), "bTiUXUTwiko");
  assert.equal(new URL(fallback.href).searchParams.get("t"), "111s");
  assert.equal(fallback.target, "_blank");
  assert.ok(fallback.relList.contains("noopener"));
  assert.ok(fallback.relList.contains("noreferrer"));

  const previousGame = player();
  element("lesson-video-content")
    .querySelector<HTMLButtonElement>('[data-video-chapter="navigation"]')!
    .click();
  assert.equal(player(), previousGame, "Lesson chapter changes must leave Game playback alone");
  details().open = false;
  setLang("ja");
  assert.equal(new URL(player()!.src).pathname, "/embed/bTiUXUTwiko");
  assert.equal(new URL(player()!.src).searchParams.get("start"), "111");
  assert.equal(details().open, false);
});

test("collapsing either video stops playback while preserving its chapter and the other player", () => {
  const cases = [
    ["game", "robo_soccer", "111"],
    ["lesson", "navigation", "800"],
  ] as const;
  for (const [mode, stageId] of cases) {
    setVideoOpen(mode, true);
    const videos = element(`${mode}-video-content`);
    const chapters = videos.querySelector<HTMLDetailsElement>(".lesson-video-chapters")!;
    chapters.open = true;
    chapters.dispatchEvent(new Event("toggle"));
    videos.querySelector<HTMLButtonElement>(`[data-video-chapter="${stageId}"]`)!.click();
  }
  for (const [mode, , start] of cases) {
    const videos = element(`${mode}-video-content`);
    const player = () => videos.querySelector<HTMLIFrameElement>("iframe");
    const chapters = () => videos.querySelector<HTMLDetailsElement>(".lesson-video-chapters")!;
    const other = mode === "game" ? "lesson" : "game";
    const otherPlayer = element(`${other}-video-content`).querySelector("iframe");
    chapters().open = true;
    const beforeChapterToggle = player();
    chapters().dispatchEvent(new Event("toggle"));
    assert.equal(player(), beforeChapterToggle, "Chapter expansion must not stop playback");
    if (mode === "lesson")
      videos.querySelector<HTMLButtonElement>('[data-video-lang="en"]')!.click();

    setVideoOpen(mode, false);
    assert.equal(player(), null, "A collapsed panel cannot leave a hidden player running");
    assert.equal(element(`${other}-video-content`).querySelector("iframe"), otherPlayer);
    assert.equal(chapters().open, true);

    setVideoOpen(mode, true);
    assert.equal(player(), null, "Opening the panel does not restart playback");
    videos.querySelector<HTMLButtonElement>("[data-video-play]")!.click();
    let url = new URL(player()!.src);
    assert.equal(url.searchParams.get("start"), start);
    if (mode === "lesson") assert.equal(url.pathname, "/embed/eAEYLMIAbHA");
    setVideoOpen(mode, false);
    setLang("en");
    assert.equal(videoDisclosure(mode).open, false);
    assert.equal(chapters().open, true);
    assert.equal(player(), null, "Language changes must not reload a collapsed video");
    const fallback = videos.querySelector<HTMLAnchorElement>(".lesson-video-youtube")!;
    assert.equal(new URL(fallback.href).searchParams.get("t"), `${start}s`);
    setVideoOpen(mode, true);
    videos.querySelector<HTMLButtonElement>("[data-video-play]")!.click();
    url = new URL(player()!.src);
    assert.equal(url.searchParams.get("start"), start);
  }
});

test("video navigation opens only its compact panel without starting playback", () => {
  setVideoOpen("game", false);
  setVideoOpen("lesson", false);
  document.querySelector<HTMLAnchorElement>('.hero-video-link[href="#game-videos"]')!.click();
  assert.equal(videoDisclosure("game").open, true);
  assert.equal(videoDisclosure("lesson").open, false);
  assert.equal(element("game-video-content").querySelector("iframe"), null);
  setVideoOpen("game", false);
  element<HTMLButtonElement>("menu-toggle").click();
  element("guide-sidebar").querySelector<HTMLAnchorElement>('a[href="#lesson-videos"]')!.click();
  assert.equal(videoDisclosure("lesson").open, true);
  assert.equal(videoDisclosure("game").open, false);
  assert.equal(element("lesson-video-content").querySelector("iframe"), null);
});

test("returning to a video section through history reveals its panel without autoplay", () => {
  const previous = location.href;
  try {
    for (const mode of ["game", "lesson"] as const) {
      setVideoOpen("game", false);
      setVideoOpen("lesson", false);
      history.replaceState(history.state, "", `#${mode}-videos`);
      window.dispatchEvent(new Event("hashchange"));
      assert.equal(videoDisclosure(mode).open, true);
      assert.equal(videoDisclosure(mode === "lesson" ? "game" : "lesson").open, false);
      assert.equal(element(`${mode}-video-content`).querySelector("iframe"), null);
    }
  } finally {
    history.replaceState(history.state, "", previous);
  }
});

test("every Lesson flow keeps readable text in the selected Guide language", async () => {
  const stages = await server.ssrLoadModule("/src/guide/stages.ts");
  const modes = stages.getStageModes() as Map<string, string>;
  const ids = [...modes].filter(([, mode]) => mode === "lesson").map(([id]) => id);
  assert.equal(ids.length, 24);
  const japanese = new Map<string, string>();
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const id of ids) {
      openStage(id);
      const flow = content().querySelector(".lesson-flow")!;
      assert.ok(flow, `${id} has a concept flow`);
      assert.equal(flow.querySelectorAll(".lesson-flow-step").length, 3);
      const text = flow.textContent!;
      if (lang === "ja") japanese.set(id, text);
      else {
        assert.notEqual(text, japanese.get(id), `${id} has translated diagram text`);
        assert.doesNotMatch(text, /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u);
      }
    }
  }
});

test("every guide offers a direct start before its diagram and preserves language and stage", () => {
  const stageIds = [...document.querySelectorAll<HTMLButtonElement>(".stage-detail-button")].map(
    (button) => button.dataset.stageId!,
  );
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const id of stageIds) {
      openStage(id);
      const start = content().querySelector<HTMLAnchorElement>(".dialog-actions .dialog-play")!;
      const url = new URL(start.href);
      assert.equal(url.hash, `#${id}`);
      assert.equal(url.searchParams.get("lang"), lang);
      assert.equal(url.searchParams.get("direct"), "stage");
      assert.equal(start.dataset.guidePlayStage, id);
      assert.ok(start.compareDocumentPosition(content().querySelector(".lesson-visual")!) & 4);
      assert.equal(
        content().querySelector<HTMLAnchorElement>(".lesson-rail .dialog-play")!.href,
        start.href,
      );
      assert.equal(document.activeElement?.id, "dialog-stage-title");
    }
  }
});

test("closing or replacing a guide cancels its pending or active game demo", () => {
  const previousRequest = globalThis.requestAnimationFrame;
  const previousCancel = globalThis.cancelAnimationFrame;
  const frames = new Map<number, FrameRequestCallback>();
  let next = 1;
  Object.defineProperty(globalThis, "requestAnimationFrame", {
    configurable: true,
    value: (callback: FrameRequestCallback) => {
      const id = next++;
      frames.set(id, callback);
      return id;
    },
  });
  Object.defineProperty(globalThis, "cancelAnimationFrame", {
    configurable: true,
    value: (id: number) => frames.delete(id),
  });
  try {
    openStage("delivery");
    assert.equal(frames.size, 1);
    dialog().close();
    dialog().dispatchEvent(new Event("close"));
    assert.equal(frames.size, 0, "A closed guide must not start an animation later");
    openStage("delivery");
    openStage("navigation");
    assert.equal(frames.size, 0, "A Lesson must not inherit a previous Game's demo");
    dialog().dispatchEvent(new Event("close"));
    assert.equal(new URL(location.href).searchParams.get("stage"), "navigation");
    assert.equal(dialog().open, true, "A queued old close event must not affect a new guide");
    openStage("follower");
    const [id, callback] = [...frames.entries()][0];
    frames.delete(id);
    callback(100);
    assert.equal(frames.size, 1, "The open guide may start its demo loop");
    dialog().close();
    dialog().dispatchEvent(new Event("close"));
    assert.equal(frames.size, 0, "Closing also stops an active demo loop");
  } finally {
    dialog().close();
    Object.defineProperty(globalThis, "requestAnimationFrame", {
      configurable: true,
      value: previousRequest,
    });
    Object.defineProperty(globalThis, "cancelAnimationFrame", {
      configurable: true,
      value: previousCancel,
    });
  }
});

test("the header switch keeps the current chapter while translating cards and shell both ways", () => {
  setVideoOpen("lesson", true);
  const videos = element("lesson-video-content");
  const chapters = () => videos.querySelector<HTMLDetailsElement>(".lesson-video-chapters")!;
  chapters().open = true;
  chapters().dispatchEvent(new Event("toggle"));
  videos.querySelector<HTMLButtonElement>('[data-video-chapter="world_model"]')!.click();
  for (const lang of ["en", "ja"] as const) {
    element("guide-lang").querySelector<HTMLButtonElement>(`[data-lang="${lang}"]`)!.click();
    assert.equal(document.documentElement.lang, lang);
    assert.equal(videoDisclosure("lesson").open, true);
    assert.equal(chapters().open, true);
    assert.equal(
      videos.querySelector<HTMLElement>(".lesson-video-lesson")!.dataset.guidePlayStage,
      "world_model",
    );
    const link = videos.querySelector<HTMLAnchorElement>(".lesson-video-youtube")!;
    assert.equal(new URL(link.href).searchParams.get("t"), lang === "en" ? "1679s" : "1678s");
    assert.match(
      element("lesson-grid").querySelector(".stage-detail-button")!.getAttribute("aria-label")!,
      lang === "en" ? /Read guide/ : /説明を読む/,
    );
    assert.equal(
      element("menu-toggle").getAttribute("aria-label"),
      lang === "en" ? "Open menu" : "メニューを開く",
    );
    assert.equal(
      /[ぁ-んァ-ヶ一-龥]/.test(document.querySelector(".hero-copy > p")!.textContent!),
      lang === "ja",
    );
  }
  setVideoOpen("lesson", false);
});

test("browser history restores the language of a Guide section and its app links", () => {
  for (const lang of ["en", "ja"] as const) {
    history.replaceState(null, "", `?lang=${lang}#games`);
    window.dispatchEvent(new Event("popstate"));
    assert.equal(document.documentElement.lang, lang);
    assert.equal(location.hash, "#games");
    const links = document.querySelectorAll<HTMLAnchorElement>(".stage-open-button");
    assert.equal(links.length, 38);
    for (const link of links) assert.equal(new URL(link.href).searchParams.get("lang"), lang);
  }
});
