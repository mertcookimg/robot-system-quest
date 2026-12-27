// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { sfx } from "./audio";
import { renderCommunityShare, type CommunityShareContext } from "./community_share";
import { nextDialogControl } from "./modal_visibility";

interface ResultControls {
  dialog: HTMLElement;
  scrollArea: HTMLElement;
  actions: HTMLButtonElement[];
  defaultAction: HTMLButtonElement;
  communityId: string;
}

/** Keyboard, pointer and gamepad share one selection per result dialog.
 * Read the share controls on demand as language changes replace those nodes. */
export function createResultControls({
  dialog,
  scrollArea,
  actions,
  defaultAction,
  communityId,
}: ResultControls) {
  let selected: HTMLElement | null = null;

  function controls(): HTMLElement[] {
    return [...actions, ...dialog.querySelectorAll<HTMLElement>("[data-community-control]")].filter(
      (control) => !control.matches(":disabled") && !control.closest("[hidden]"),
    );
  }

  function highlight(target: HTMLElement | null): void {
    selected = target;
    for (const control of controls()) control.classList.toggle("gp-focus", control === target);
  }

  function focus(target: HTMLElement = defaultAction): boolean {
    const changed = selected !== target;
    highlight(target);
    target.focus({ preventScroll: true });
    return changed;
  }

  function stepFocus(direction: -1 | 1): void {
    const next = nextDialogControl(controls(), direction, selected);
    if (!next) return;
    focus(next);
    next.scrollIntoView?.({ block: "nearest" });
    sfx.click();
  }

  function confirmFocus(): void {
    const available = controls();
    const active = document.activeElement as HTMLElement | null;
    const target = active && available.includes(active) ? active : selected;
    if (target && available.includes(target)) target.click();
    else if (available.includes(defaultAction)) defaultAction.click();
  }

  function renderCommunity(mode: CommunityShareContext["mode"]): void {
    const host = document.getElementById(communityId);
    if (!host) return;
    const active = document.activeElement as HTMLElement | null;
    const previous = active && host.contains(active) ? active.dataset.communityControl : undefined;
    renderCommunityShare(host, { mode });
    if (previous) {
      const replacement = controls().find(
        (control) => control.dataset.communityControl === previous,
      );
      focus(
        replacement ?? host.querySelector<HTMLElement>(".community-share-link") ?? defaultAction,
      );
    }
  }

  function setup(): void {
    dialog.addEventListener("focusin", (event) => {
      if (!dialog.classList.contains("show")) return;
      const target = event.target as HTMLElement;
      if (target !== selected && controls().includes(target)) highlight(target);
    });
    dialog.addEventListener("keydown", (event) => {
      if (!dialog.classList.contains("show")) return;
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        stepFocus(event.shiftKey ? -1 : 1);
        return;
      }
      if (!["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key))
        return;
      event.preventDefault();
      event.stopPropagation();
      const amount = event.key.startsWith("Page")
        ? Math.max(40, scrollArea.clientHeight * 0.8)
        : 40;
      if (event.key === "Home") scrollArea.scrollTop = 0;
      else if (event.key === "End") scrollArea.scrollTop = scrollArea.scrollHeight;
      else scrollArea.scrollTop += event.key.endsWith("Up") ? -amount : amount;
    });
  }

  return { setup, focus, stepFocus, confirmFocus, renderCommunity, clear: () => highlight(null) };
}
