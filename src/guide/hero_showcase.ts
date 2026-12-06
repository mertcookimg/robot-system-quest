// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onThemeChange } from "../core/theme";
import { drawPreviewBackground } from "./preview_art";
import { gamePreviews } from "./preview_games";

const scenes = [
  { id: "delivery", title: "DELIVERY // NAVIGATION", log: "/cmd_vel → delivery_robot" },
  { id: "lidar_explorer", title: "EXPLORER // LIDAR", log: "/scan → obstacle map" },
  { id: "robo_soccer", title: "SOCCER // COORDINATION", log: "/ball_pose → striker" },
  { id: "swarm_rescue", title: "RESCUE // MULTI ROBOT", log: "/rescue/status → team" },
] as const;

/** The hero and catalogue share the same artwork, without stretching its geometry. */
export function setupHeroShowcase(): void {
  const canvas = document.getElementById("hero-robot-canvas") as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const title = document.getElementById("hero-scene-title");
  const log = document.getElementById("hero-scene-log");
  const tabs = [...document.querySelectorAll<HTMLElement>(".hero-scene-tabs span")];
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let previousScene = -1;
  let raf = 0;
  let inViewport = true;
  let elapsed = 0;
  let lastFrame: number | null = null;
  const duration = 7.5;

  function draw(): void {
    if (!canvas || !ctx) return;
    const bounds = canvas.getBoundingClientRect();
    const width = bounds.width || 640;
    const height = bounds.height || width / 2;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawPreviewBackground(ctx, width, height);

    const time = motion.matches ? 1.5 : elapsed;
    const scene = motion.matches ? 0 : Math.floor(time / duration) % scenes.length;
    const local = time % duration;
    if (scene !== previousScene) {
      previousScene = scene;
      if (title) title.textContent = scenes[scene].title;
      if (log) log.textContent = scenes[scene].log;
      tabs.forEach((tab, i) => tab.classList.toggle("active", i === scene));
    }

    const scale = Math.min(width / 320, height / 160);
    ctx.save();
    ctx.translate((width - 320 * scale) / 2, (height - 160 * scale) / 2);
    ctx.scale(scale, scale);
    // A short dissolve leaves each scene enough time to show its full action.
    ctx.globalAlpha = motion.matches
      ? 1
      : Math.min(1, (local + 0.15) / 0.45, (duration - local) / 0.45);
    gamePreviews[scenes[scene].id](ctx, local);
    ctx.restore();
  }

  const canAnimate = () => !motion.matches && inViewport && !document.hidden;
  const render = (now: number) => {
    raf = 0;
    if (lastFrame !== null) elapsed += Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    draw();
    if (canAnimate()) raf = requestAnimationFrame(render);
  };
  const resume = () => {
    if (canAnimate() && !raf) raf = requestAnimationFrame(render);
  };
  const pause = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    lastFrame = null;
  };

  onThemeChange(draw);
  motion.addEventListener("change", () => {
    pause();
    draw();
    resume();
  });
  new ResizeObserver(draw).observe(canvas);
  new IntersectionObserver(
    ([entry]) => {
      inViewport = entry.isIntersecting;
      if (inViewport) resume();
      else pause();
    },
    { rootMargin: "120px 0px" },
  ).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
    else resume();
  });
  draw();
  resume();
}
