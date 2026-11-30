// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

export interface EdgeSettings {
  sigma: number;
  low: number;
  high: number;
}

export const EDGE_PRESETS = [
  { id: "fine", low: 15, high: 35 },
  { id: "standard", low: 35, high: 90 },
  { id: "selective", low: 100, high: 220 },
] as const;
