// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { cssStageColor } from "./stage_colors";

// The block editor routes RT to the practice toggle in both triangle lessons.
export interface ModeToggleOptions {
  onLabel: string;
  offLabel: string;
  onTitle?: string;
  offTitle?: string;
  /** Button border and text color while active. Default: var(--accent). */
  onColor?: string;
  /** Inactive color. Default: "" (the standard .be-btn style). */
  offColor?: string;
  /** Background. Default while active: rgba(7, 95, 147,0.18). */
  onBackground?: string;
  /** Called on a toggle with the new state. */
  onChange?: (active: boolean) => void;
  /** Optional sound-effect callback. */
  click?: () => void;
}

export interface ModeToggleHandle {
  isActive(): boolean;
  dispose(): void;
}

export function setupModeToggle(buttonId: string, opts: ModeToggleOptions): ModeToggleHandle {
  const actions = document.querySelector(".be-actions");
  if (!actions) {
    return { isActive: () => false, dispose: () => {} };
  }
  let btn = actions.querySelector<HTMLButtonElement>(`#${buttonId}`);
  if (!btn) {
    btn = document.createElement("button");
    btn.id = buttonId;
    btn.className = "be-btn";
    actions.appendChild(btn);
  }
  // Replace listeners by cloning so re-entering a stage doesn't stack handlers.
  const fresh = btn.cloneNode(true) as HTMLButtonElement;
  btn.replaceWith(fresh);
  btn = fresh;

  let active = false;

  const refresh = () => {
    if (!btn) return;
    btn.textContent = active ? opts.onLabel : opts.offLabel;
    btn.title = (active ? opts.onTitle : opts.offTitle) ?? "";
    btn.style.background = cssStageColor(
      active ? (opts.onBackground ?? "rgba(7, 95, 147,0.18)") : "",
    );
    btn.style.borderColor = cssStageColor(active ? (opts.onColor ?? "var(--accent)") : "");
    btn.style.color = cssStageColor(
      active ? (opts.onColor ?? "var(--accent)") : (opts.offColor ?? ""),
    );
  };
  refresh();

  btn.onclick = () => {
    active = !active;
    refresh();
    opts.onChange?.(active);
    opts.click?.();
  };

  return {
    isActive: () => active,
    dispose: () => {
      if (btn?.parentNode) btn.parentNode.removeChild(btn);
      btn = null;
    },
  };
}
