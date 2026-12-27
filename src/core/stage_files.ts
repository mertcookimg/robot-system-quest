// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { StageListing } from "./stage_def";

type Manifest = Pick<StageListing, "id" | "mode" | "order">;

/** Validate the eager glob before writing either catalog or the README.
 * The runtime registry alone cannot reveal duplicate IDs overwritten in its map. */
export function validateStageFiles(files: Record<string, Manifest>): void {
  const ids = new Map<string, string>();
  const orders = new Map<string, string>();
  for (const [file, manifest] of Object.entries(files)) {
    if (!manifest) throw new Error(`${file}: missing default stage definition`);
    const { id, mode, order } = manifest;
    if (
      !/^[a-z][a-z0-9_]*$/.test(id) ||
      file !== `../stages/${mode}/${id}.ts` ||
      (mode !== "game" && mode !== "lesson")
    ) {
      throw new Error(`${file}: expected ../stages/${mode}/${id}.ts for this stage definition`);
    }
    if (!Number.isFinite(order) || order <= 0) {
      throw new Error(`${file}: defineStage.order must be a positive number`);
    }
    const previous = ids.get(id);
    if (previous) throw new Error(`${file}: duplicate Stage.id "${id}" (also in ${previous})`);
    ids.set(id, file);
    const key = `${mode}:${order}`;
    const conflict = orders.get(key);
    if (conflict)
      throw new Error(`${file}: duplicate ${mode} order ${order} (also in ${conflict})`);
    orders.set(key, file);
  }
}
