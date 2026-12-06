// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onThemeChange } from "../core/theme";
import { drawPreviewBackground, type PreviewRenderer } from "./preview_art";
import { gamePreviews } from "./preview_games";
import { lessonPreviews, prepareLessonPreview } from "./preview_lessons";

export const cardPreviews: Readonly<Record<string, PreviewRenderer>> = {
  ...gamePreviews,
  ...lessonPreviews,
};

interface Preview {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  width: number;
  height: number;
  offset: number;
  generation: number;
}

/** The same artwork is used by the Guide and the stage picker. */
export function drawCardPreview(
  ctx: CanvasRenderingContext2D,
  id: string,
  time: number,
  width = 320,
  height = 160,
): void {
  ctx.save();
  drawPreviewBackground(ctx, width, height, id in lessonPreviews);
  const scale = Math.min(width / 320, height / 160);
  ctx.translate((width - 320 * scale) / 2, (height - 160 * scale) / 2);
  ctx.scale(scale, scale);
  cardPreviews[id]?.(ctx, time);
  ctx.restore();
}

export function setupCardDemos(root: ParentNode = document): () => void {
  const previews = new Map<HTMLCanvasElement, Preview>();
  for (const canvas of root.querySelectorAll<HTMLCanvasElement>(".card-demo")) {
    const id = canvas.dataset.stageDemo ?? "";
    // Stagger cards without restarting every animation when a menu is rebuilt.
    const offset = ([...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 37) / 10;
    // CSS supplies the aspect ratio; distant cards need no pixel buffer yet.
    canvas.width = 1;
    canvas.height = 1;
    previews.set(canvas, {
      canvas,
      ctx: null,
      width: 320,
      height: 160,
      offset,
      generation: 0,
    });
  }
  if (!previews.size) return () => {};

  const visible = new Set<Preview>();
  const nearby = new Set<Preview>();
  const active = new Set<Preview>();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let raf = 0;
  let disposed = false;
  let lastFrame = -Infinity;

  function paint(preview: Preview, now: number): void {
    if (disposed || !active.has(preview) || !preview.canvas.isConnected) return;
    const { canvas, width, height, offset } = preview;
    const ctx = (preview.ctx ??= canvas.getContext("2d"));
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    drawCardPreview(
      ctx,
      canvas.dataset.stageDemo ?? "",
      motion.matches ? 1.6 : now / 1000 + offset,
      width,
      height,
    );
  }

  function measure(preview: Preview): void {
    const bounds = preview.canvas.getBoundingClientRect();
    // Opening the picker briefly transforms its cards; use layout dimensions
    // so that animation cannot leave the backing store slightly undersized.
    preview.width = preview.canvas.clientWidth || bounds.width || 320;
    preview.height = preview.canvas.clientHeight || bounds.height || 160;
  }

  function activate(preview: Preview): void {
    if (active.has(preview) || !preview.canvas.isConnected) return;
    active.add(preview);
    const generation = ++preview.generation;
    measure(preview);
    const prepared = prepareLessonPreview(preview.canvas.dataset.stageDemo ?? "");
    paint(preview, performance.now());
    if (prepared) {
      const finished = () => {
        // A removed dialog or a card that left and reentered must not receive
        // work scheduled for its previous appearance, even in reduced motion.
        if (preview.generation === generation) paint(preview, performance.now());
      };
      prepared.then(finished, finished);
    }
  }

  function release(preview: Preview): void {
    if (nearby.has(preview) || visible.has(preview) || !active.delete(preview)) return;
    preview.generation++;
    preview.canvas.width = 1;
    preview.canvas.height = 1;
  }

  function stop(): void {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function resume(): void {
    if (!disposed && !motion.matches && !document.hidden && visible.size && !raf) {
      raf = requestAnimationFrame(frame);
    }
  }

  function frame(now: number): void {
    raf = 0;
    if (disposed || motion.matches || document.hidden || !visible.size) return;
    // Small looping illustrations need 30 fps, even on 120/144 Hz displays.
    if (now - lastFrame >= 1000 / 30) {
      for (const preview of visible) {
        if (!preview.canvas.isConnected) {
          visible.delete(preview);
          nearby.delete(preview);
          release(preview);
          continue;
        }
        paint(preview, now);
      }
      lastFrame = now;
    }
    resume();
  }

  function repaint(): void {
    if (disposed) return;
    const now = performance.now();
    for (const preview of active) paint(preview, now);
  }

  const prefetch = new IntersectionObserver(
    (entries) => {
      if (disposed) return;
      for (const entry of entries) {
        const preview = previews.get(entry.target as HTMLCanvasElement);
        if (!preview) continue;
        if (entry.isIntersecting) {
          nearby.add(preview);
          activate(preview);
        } else {
          nearby.delete(preview);
          release(preview);
        }
      }
    },
    { rootMargin: "240px 0px", threshold: 0 },
  );

  const intersection = new IntersectionObserver(
    (entries) => {
      if (disposed) return;
      for (const entry of entries) {
        const preview = previews.get(entry.target as HTMLCanvasElement);
        if (!preview) continue;
        if (entry.isIntersecting) {
          visible.add(preview);
          // Observer delivery order is unspecified: visible cards must work
          // even if their prefetch notification has not arrived yet.
          activate(preview);
        } else {
          visible.delete(preview);
          release(preview);
        }
      }
      if (visible.size) resume();
      else stop();
    },
    { rootMargin: "0px", threshold: 0 },
  );

  const resize = new ResizeObserver((entries) => {
    if (disposed) return;
    for (const entry of entries) {
      const preview = previews.get(entry.target as HTMLCanvasElement);
      if (!preview || !active.has(preview)) continue;
      measure(preview);
      paint(preview, performance.now());
    }
  });

  const visibilityChanged = () => (document.hidden ? stop() : resume());
  const motionChanged = () => {
    stop();
    repaint();
    resume();
  };
  const stopThemeUpdates = onThemeChange(repaint);
  motion.addEventListener("change", motionChanged);
  document.addEventListener("visibilitychange", visibilityChanged);
  for (const preview of previews.values()) {
    prefetch.observe(preview.canvas);
    intersection.observe(preview.canvas);
    resize.observe(preview.canvas);
  }

  return () => {
    disposed = true;
    stop();
    prefetch.disconnect();
    intersection.disconnect();
    resize.disconnect();
    stopThemeUpdates();
    motion.removeEventListener("change", motionChanged);
    document.removeEventListener("visibilitychange", visibilityChanged);
    visible.clear();
    nearby.clear();
    for (const preview of active) release(preview);
    previews.clear();
  };
}
