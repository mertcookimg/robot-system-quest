// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Centralized localStorage keys + tiny JSON helpers.
// Keep version suffixes in sync with the keys that already exist in users'
// browsers so we don't accidentally wipe progress. Bump the version only when
// the schema for that key changes.

export const StorageKeys = {
  rankings: "robot_quest_rankings_v2",
  ghosts: "robot_quest_ghosts_v2",
  progress: "robot_quest_progress_v5",
  lessonSeen: "robot_quest_lesson_seen_v1",
  audio: "robot_audio",
  ghostOn: "robot_ghost",
  mode: "robot_mode",
  lang: "robot_quest_lang_v1",
  theme: "robot_quest_theme_v1",
  robotColor: "robot_quest_robot_color_v1",
} as const;

export type StorageValidator<T> = (value: unknown) => value is T;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function removeInvalidValue(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable (for example in a sandboxed iframe).
  }
}

export function loadJson<T>(key: string, fallback: T, isValid: StorageValidator<T>): T {
  return loadJsonForUpdate(key, fallback, isValid) ?? fallback;
}

/** Missing or corrupt data may be initialized. A failed read must never
 * authorize a write over an existing save whose contents are unknown. */
export function loadJsonForUpdate<T>(
  key: string,
  fallback: T,
  isValid: StorageValidator<T>,
): T | undefined {
  const raw = readString(key);
  if (raw === undefined) return undefined;
  if (raw == null) return fallback;
  try {
    const value: unknown = JSON.parse(raw);
    if (isValid(value)) return value;
  } catch {
    // Discard malformed JSON just like a value with the wrong shape.
  }
  removeInvalidValue(key);
  return fallback;
}

/** A stage's invalid record cannot invalidate another stage. Keep the stored
 * copy untouched until the next save unless no entry could be recovered. */
export function loadStageRecords<T>(
  key: string,
  validEntry: StorageValidator<T>,
): Record<string, T> | undefined {
  const data = loadJsonForUpdate(key, {}, isRecord);
  if (!data) return undefined;
  const entries = Object.entries(data);
  const valid = entries.filter((entry): entry is [string, T] => validEntry(entry[1]));
  if (entries.length && !valid.length) removeInvalidValue(key);
  return Object.fromEntries(valid);
}

export function saveJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Progress transitions can distinguish a failed write from a saved clear.
    return false;
  }
}

export function loadString(key: string): string | null {
  return readString(key) ?? null;
}

function readString(key: string): string | null | undefined {
  try {
    return localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

export function saveString(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}
