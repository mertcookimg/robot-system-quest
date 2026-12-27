// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Keep URLs shareable without making navigation depend on History API access.
 * Sandboxed pages may be able to read the location but unable to replace it. */
export function replaceUrl(url: string): void {
  try {
    history.replaceState(history.state, "", url);
  } catch {
    // The current stage and language still work without an updated address bar.
  }
}
