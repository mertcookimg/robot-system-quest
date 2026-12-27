// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Build-time/test collection of every stage via Vite's `import.meta.glob`.
// The browser entry uses stage_catalog.ts instead to load stages on demand.
// Importing this module triggers the eager glob, which runs each stage
// file's top-level code, which in turn calls `defineStage(...)` to register
// itself with the runtime registry.

import type { defineStage } from "./stage_def";
import { validateStageFiles } from "./stage_files";

const modules = import.meta.glob<ReturnType<typeof defineStage>>("../stages/**/*.ts", {
  eager: true,
  import: "default",
});
validateStageFiles(modules);

export const STAGE_MODULE_COUNT = Object.keys(modules).length;
