// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { playerUrls, prepareChapters, stageVideoLink } from "../src/guide/video_chapters.ts";

test("video chapters keep catalog identities, omit incomplete editions and sort by start", () => {
  const stages = [{ id: "late" }, { id: "ja-only" }, { id: "first" }];
  const catalog = prepareChapters(
    {
      stages,
      videos: { ja: "Japanese", en: "English" },
      chapterStart: (id, lang) => {
        if (id === "late") return lang === "en" ? 64 : 61;
        if (id === "ja-only") return lang === "ja" ? 20 : undefined;
        return 0;
      },
    },
    "en",
  );
  assert.ok(catalog);
  assert.deepEqual(catalog.chapters, [stages[2], stages[0]]);
  assert.equal(catalog.initialEdition, "en");
  assert.equal(catalog.preferredEdition("ja"), "ja");
  assert.equal(catalog.start("first", "en"), 0);
  assert.equal(catalog.start("late", "en"), 64);
  assert.equal(catalog.start("late", "ja"), 61);
});

test("one recording works for either language and empty video sets are skipped", () => {
  const source = { stages: [{ id: "first" }], videos: { en: "only" }, chapterStart: () => 0 };
  const catalog = prepareChapters(source, "ja");
  assert.ok(catalog);
  assert.equal(catalog.initialEdition, "en");
  assert.equal(catalog.preferredEdition("ja"), "en");
  assert.equal(prepareChapters({ ...source, videos: {} }, "ja"), undefined);
  assert.equal(prepareChapters({ ...source, chapterStart: () => undefined }, "ja"), undefined);
});

test("poster, embedded player and direct link use the same recording and chapter", () => {
  const starts = { first: 0, second: 65 };
  assert.equal(stageVideoLink(starts, "demo", "missing"), undefined);
  for (const [id, seconds] of Object.entries(starts)) {
    const link = stageVideoLink(starts, "demo", id)!;
    assert.equal(link.time, seconds === 0 ? "00:00" : "01:05");
    for (const autoplay of [true, false]) {
      const urls = playerUrls("demo", seconds, autoplay);
      assert.equal(urls.watch, link.href);
      assert.equal(urls.thumbnail, "https://i.ytimg.com/vi/demo/hqdefault.jpg");
      const embed = new URL(urls.embed);
      assert.equal(embed.origin, "https://www.youtube-nocookie.com");
      assert.equal(embed.pathname, "/embed/demo");
      assert.equal(embed.searchParams.get("start"), String(seconds));
      assert.equal(embed.searchParams.get("autoplay"), autoplay ? "1" : "0");
    }
  }
});
