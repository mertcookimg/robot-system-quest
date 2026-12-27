// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Axis-aligned bounding-box obstacles + circle-vs-AABB collision. Used by
// stages whose level layout is a list of rectangular walls.

import { W, H } from "../types";

export interface Aabb {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * True if a circle of radius `r` at (x, y) does not overlap any wall and
 * stays within the canvas bounds (with the same radius padding).
 */
export function canMoveTo(walls: readonly Aabb[], x: number, y: number, r: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (x < r || x > W - r) return false;
  if (y < r || y > H - r) return false;
  for (const wall of walls) {
    const cx = Math.max(wall.x, Math.min(x, wall.x + wall.w));
    const cy = Math.max(wall.y, Math.min(y, wall.y + wall.h));
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < r * r) return false;
  }
  return true;
}

/** Minimum distance from a point to a finite line segment, including its ends. */
export function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** A moving circle sweeps a capsule. The closest points of a segment and
 * rectangle are at a segment endpoint or a wall corner unless they intersect.
 * Check all three cases in constant time per wall, even for very large moves. */
export function canTravel(
  walls: readonly Aabb[],
  from: { x: number; y: number },
  x: number,
  y: number,
  radius: number,
): boolean {
  if (!canMoveTo(walls, x, y, radius) || !canMoveTo(walls, from.x, from.y, radius)) return false;
  const dx = x - from.x;
  const dy = y - from.y;
  const minX = Math.min(from.x, x),
    maxX = Math.max(from.x, x);
  const minY = Math.min(from.y, y),
    maxY = Math.max(from.y, y);
  for (const wall of walls) {
    const right = wall.x + wall.w,
      bottom = wall.y + wall.h;
    if (
      maxX <= wall.x - radius ||
      minX >= right + radius ||
      maxY <= wall.y - radius ||
      minY >= bottom + radius
    )
      continue;

    // For overlapping bounds, test the last separating axis (normal to the segment).
    if (maxX >= wall.x && minX <= right && maxY >= wall.y && minY <= bottom) {
      const cx = wall.x + wall.w / 2,
        cy = wall.y + wall.h / 2;
      const offset = (cx - from.x) * dy - (cy - from.y) * dx;
      const extent = (wall.w * Math.abs(dy) + wall.h * Math.abs(dx)) / 2;
      if (Math.abs(offset) <= extent) return false;
    }
    for (const px of [wall.x, right]) {
      for (const py of [wall.y, bottom]) {
        if (pointToSegmentDistance(px, py, from.x, from.y, x, y) < radius) return false;
      }
    }
  }
  return true;
}
