// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";
import { theme } from "./theme";

/** Load the shared artwork only when a picker or briefing is actually open. */
export function mountCardDemos(root: HTMLElement): () => void {
  let disposed = false;
  let stop: (() => void) | undefined;
  // Wait for the open view's dimensions, including in reduced-motion mode.
  const frame = requestAnimationFrame(async () => {
    if (disposed || !root.isConnected) return;
    try {
      const { setupCardDemos } = await import("../guide/card_demos");
      // The selector can be rebuilt in place while this request is pending.
      if (!disposed && root.isConnected) stop = setupCardDemos(root);
    } catch (error) {
      if (disposed || !root.isConnected) return;
      // Navigation and briefing text remain usable. A new visit retries the import.
      console.warn("Stage previews unavailable", error);
      for (const canvas of root.querySelectorAll<HTMLCanvasElement>(".card-demo")) {
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        canvas.width = 320;
        canvas.height = 160;
        ctx.fillStyle = theme.fgDim;
        ctx.textAlign = "center";
        ctx.font = "14px sans-serif";
        ctx.fillText(tx("プレビューを表示できません", "Preview unavailable"), 160, 85);
      }
    }
  });
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    stop?.();
    stop = undefined;
  };
}
