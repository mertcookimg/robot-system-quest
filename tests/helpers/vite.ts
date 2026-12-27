// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { createServer, type InlineConfig } from "vite";
export type { ViteDevServer } from "vite";

/** Each fixture owns its module graph. No web server, file watching or dependency discovery. */
export function createTestServer(options: Pick<InlineConfig, "plugins" | "define"> = {}) {
  return createServer({
    configFile: false,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    ...options,
  });
}
