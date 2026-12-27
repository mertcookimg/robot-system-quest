// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Reuse the text node in frequently updated, plain-text readouts. Replacing
 * children can trigger a document-wide style pass before the next canvas draw. */
export function updateText(element: HTMLElement, text: string): void {
  const child = element.firstChild;
  if (child && child === element.lastChild && child.nodeType === child.TEXT_NODE) {
    if (child.nodeValue !== text) child.nodeValue = text;
  } else if (child || text) {
    element.textContent = text;
  }
}
