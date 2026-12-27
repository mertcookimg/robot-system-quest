// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import {
  getPose,
  loadGhostFor,
  startRecording,
  recordPose,
  saveCurrentAsBest,
} from "../src/core/ghost";
import { loadProgress, recordProgress, saveProgress } from "../src/core/progress";
import { getTopTimes, saveTime } from "../src/core/rankings";
import { StorageKeys, isRecord, loadJson, loadString, saveString } from "../src/core/storage";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const storage = new MemoryStorage();

function setGlobalStorage(value: Storage): void {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value,
  });
}

beforeEach(() => {
  storage.clear();
  setGlobalStorage(storage);
});

afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

test("invalid progress data falls back and is removed", () => {
  storage.setItem(StorageKeys.progress, "null");

  assert.deepEqual(loadProgress(), {});
  assert.equal(storage.getItem(StorageKeys.progress), null);
});

test("invalid ranking entries fall back and are removed", () => {
  storage.setItem(StorageKeys.rankings, JSON.stringify({ delivery: [12.5, null] }));

  assert.deepEqual(getTopTimes("delivery"), []);
  assert.equal(storage.getItem(StorageKeys.rankings), null);
});

test("invalid ghost data falls back and is removed", () => {
  storage.setItem(StorageKeys.ghosts, "null");

  loadGhostFor("delivery");

  assert.equal(getPose(0), undefined);
  assert.equal(storage.getItem(StorageKeys.ghosts), null);
});

test("a damaged entry does not discard valid scores or recordings for other stages", () => {
  const pose = { t: 0, x: 12, y: 34, theta: 0 };
  storage.setItem(
    StorageKeys.progress,
    JSON.stringify({ delivery: { stars: 2 }, racing: { stars: 4 } }),
  );
  storage.setItem(StorageKeys.rankings, JSON.stringify({ delivery: [21], racing: [null] }));
  storage.setItem(StorageKeys.ghosts, JSON.stringify({ delivery: [pose], racing: [{ t: 0 }] }));

  assert.deepEqual(loadProgress(), { delivery: { stars: 2 } });
  assert.deepEqual(getTopTimes("delivery"), [21]);
  assert.deepEqual(getTopTimes("racing"), []);
  loadGhostFor("delivery");
  assert.deepEqual(getPose(0), { x: 12, y: 34, theta: 0 });
  loadGhostFor("racing");
  assert.equal(getPose(0), undefined);

  saveProgress("racing", 1);
  saveTime("racing", 11);
  startRecording();
  recordPose(0, 5, 6, 0);
  saveCurrentAsBest("racing");
  assert.deepEqual(loadProgress(), { delivery: { stars: 2 }, racing: { stars: 1 } });
  assert.deepEqual(getTopTimes("delivery"), [21]);
  assert.deepEqual(getTopTimes("racing"), [11]);
  loadGhostFor("delivery");
  assert.deepEqual(getPose(0), { x: 12, y: 34, theta: 0 });
});

test("malformed JSON falls back and is removed", () => {
  storage.setItem("broken", "{");

  assert.deepEqual(
    loadJson("broken", [], (value): value is string[] => Array.isArray(value)),
    [],
  );
  assert.equal(storage.getItem("broken"), null);
});

test("unavailable storage does not throw", () => {
  const unavailable = {
    getItem(): string | null {
      throw new DOMException("denied", "SecurityError");
    },
    setItem(): void {
      throw new DOMException("denied", "SecurityError");
    },
    removeItem(): void {
      throw new DOMException("denied", "SecurityError");
    },
  } as Storage;
  setGlobalStorage(unavailable);

  assert.equal(loadString(StorageKeys.lang), null);
  assert.doesNotThrow(() => saveString(StorageKeys.lang, "ja"));
  assert.deepEqual(loadJson("blocked", {}, isRecord), {});
});

test("invalid or lower scores never overwrite valid progress", () => {
  assert.equal(saveProgress("delivery", 2), true);
  for (const stars of [1, 2, 4, -1, 2.5, NaN, Infinity]) {
    assert.equal(saveProgress("delivery", stars), false);
    assert.deepEqual(loadProgress(), { delivery: { stars: 2 } });
  }
});

test("the last first-time clear is determined in one read, only after a successful write", (t) => {
  const ids = ["delivery", "racing"];
  saveProgress("delivery", 2);
  const reads = t.mock.method(storage, "getItem");
  const writes = t.mock.method(storage, "setItem", () => {
    throw new DOMException("quota exceeded", "QuotaExceededError");
  });
  assert.deepEqual(recordProgress("racing", 1, ids), {
    completedAllNow: false,
    isNewStarBest: false,
  });
  writes.mock.restore();
  assert.equal(recordProgress("racing", 1, ids).completedAllNow, true);
  assert.equal(recordProgress("racing", 3, ids).completedAllNow, false);
  assert.equal(reads.mock.callCount(), 3);
});

test("a failed read does not erase a valid save", (t) => {
  saveProgress("delivery", 3);
  const get = t.mock.method(storage, "getItem", () => {
    throw new DOMException("temporarily unavailable", "SecurityError");
  });
  assert.deepEqual(loadProgress(), {});
  get.mock.restore();
  assert.deepEqual(loadProgress(), { delivery: { stars: 3 } });
});

test("blocked reads with working writes must not replace another stage's saves", (t) => {
  saveProgress("delivery", 3);
  saveTime("delivery", 10);
  startRecording();
  recordPose(0, 10, 20, 0);
  saveCurrentAsBest("delivery");
  const get = t.mock.method(storage, "getItem", () => {
    throw new DOMException("temporarily unavailable", "SecurityError");
  });
  const writes = t.mock.method(storage, "setItem");
  const saved = saveProgress("racing", 2);
  const ranking = saveTime("racing", 12);
  startRecording();
  recordPose(0, 50, 60, 0);
  saveCurrentAsBest("racing");
  get.mock.restore();
  assert.equal(writes.mock.callCount(), 0);
  assert.equal(saved, false);
  assert.deepEqual(ranking, { rank: 0, isBest: false, top: [] });
  assert.deepEqual(loadProgress(), { delivery: { stars: 3 } });
  assert.deepEqual(getTopTimes("delivery"), [10]);
  loadGhostFor("delivery");
  assert.deepEqual(getPose(0), { x: 10, y: 20, theta: 0 });
});

test("invalid times never invalidate this or another stage's leaderboard", () => {
  saveTime("delivery", 12);
  saveTime("racing", 23);
  for (const time of [NaN, Infinity, -1, 0]) {
    assert.equal(saveTime("delivery", time).isBest, false);
    assert.deepEqual(getTopTimes("delivery"), [12]);
    assert.deepEqual(getTopTimes("racing"), [23]);
  }
});

test("a full leaderboard keeps ten runs and returns the displayed five in a single read", (t) => {
  for (let time = 11; time >= 2; time--) saveTime("delivery", time);
  const reads = t.mock.method(storage, "getItem");
  const result = saveTime("delivery", 1);
  assert.equal(reads.mock.callCount(), 1);
  assert.deepEqual(result.top, [1, 2, 3, 4, 5]);
  saveTime("delivery", 25);
  assert.deepEqual(getTopTimes("delivery", 20), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("a non-finite pose cannot corrupt other stages' saved replays", () => {
  startRecording();
  recordPose(0, 10, 20, 0);
  saveCurrentAsBest("delivery");
  startRecording();
  recordPose(0, 40, 20, NaN);
  recordPose(0.1, 50, 20, 1);
  saveCurrentAsBest("racing");
  loadGhostFor("delivery");
  assert.deepEqual(getPose(0), { x: 10, y: 20, theta: 0 });
  loadGhostFor("racing");
  assert.deepEqual(getPose(0.1), { x: 50, y: 20, theta: 1 });
});
