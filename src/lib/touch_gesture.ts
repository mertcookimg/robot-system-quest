// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// One finger owns each control, but different controls can be held together.
const active = new Set<() => void>();

export function cancelTouchGestures(): void {
  for (const cancel of active) cancel();
}

function cancelWhenHidden(): void {
  if (document.hidden) cancelTouchGestures();
}

interface Gesture {
  accept?(event: PointerEvent): boolean;
  start(event: PointerEvent): void;
  move?(event: PointerEvent): void;
  end(event: PointerEvent, cancelled: boolean): void;
}

/** Allow a focused hold button to be operated with the keyboard. Losing
 * focus must cancel, not confirm, a release-to-send action. */
export function bindHoldButton(
  button: HTMLButtonElement,
  change: (down: boolean, cancelled: boolean) => void,
) {
  let key = "";
  let pointerHeld = false;
  function endKey(cancelled: boolean) {
    if (!key) return;
    key = "";
    active.delete(cancelKey);
    change(false, cancelled);
  }
  const cancelKey = () => endKey(true);
  button.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (event.repeat || key || pointerHeld) return;
    key = event.key;
    active.add(cancelKey);
    change(true, false);
  });
  button.addEventListener("keyup", (event) => {
    if (event.key === key) endKey(false);
  });
  button.addEventListener("blur", cancelKey);
  bindTouchGesture(button, {
    accept: (event) => !key && (event.pointerType !== "mouse" || event.button === 0),
    start() {
      pointerHeld = true;
      change(true, false);
    },
    end(_event, cancelled) {
      pointerHeld = false;
      change(false, cancelled);
    },
  });
}

/** Share pointer capture and interruption handling across the canvas and pad. */
export function bindTouchGesture(target: HTMLElement, gesture: Gesture): void {
  let owner: PointerEvent | null = null;
  let orientation: MediaQueryList | undefined;

  function finish(event?: PointerEvent) {
    if (!owner || (event && event.pointerId !== owner.pointerId)) return;
    const last = owner;
    // Clear ownership first. Releasing capture can itself fire lostpointercapture.
    owner = null;
    active.delete(cancel);
    orientation?.removeEventListener("change", cancel);
    window.removeEventListener("pointerup", finish, true);
    window.removeEventListener("pointercancel", finish, true);
    if (target.hasPointerCapture?.(last.pointerId)) target.releasePointerCapture(last.pointerId);
    gesture.end(event ?? last, event?.type !== "pointerup");
  }

  function cancel() {
    finish();
  }

  target.addEventListener("pointerdown", (event) => {
    if (gesture.accept && !gesture.accept(event)) return;
    event.preventDefault();
    if (owner) return;
    owner = event;
    active.add(cancel);
    orientation ??= window.matchMedia("(orientation: landscape)");
    orientation.addEventListener("change", cancel);
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // Some embedded browsers cannot capture. Still observe an outside release.
      window.addEventListener("pointerup", finish, true);
      window.addEventListener("pointercancel", finish, true);
    }
    gesture.start(event);
  });
  if (gesture.move) {
    target.addEventListener("pointermove", (event) => {
      if (event.pointerId !== owner?.pointerId) return;
      owner = event;
      gesture.move!(event);
    });
  }
  target.addEventListener("pointerup", finish);
  target.addEventListener("pointercancel", finish);
  target.addEventListener("lostpointercapture", finish);
  // Shared listener identities keep one page-level subscription per event.
  window.addEventListener("blur", cancelTouchGestures);
  window.addEventListener("pagehide", cancelTouchGestures);
  document.addEventListener("visibilitychange", cancelWhenHidden);
}
