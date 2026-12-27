// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Lang } from "../i18n";

export interface VideoSource<T> {
  stages: readonly T[];
  videos: Partial<Record<Lang, string>>;
  chapterStart(stageId: string, edition: Lang): number | undefined;
}

/** Only offer chapters that can be kept when the viewer switches editions. */
export function prepareChapters<T extends { id: string }>(
  { stages, videos, chapterStart }: VideoSource<T>,
  language: Lang,
) {
  const editions = (Object.keys(videos) as Lang[]).filter((lang) => videos[lang]);
  if (!editions.length) return;
  const preferredEdition = (lang: Lang) => (videos[lang] ? lang : editions[0]);
  const initialEdition = preferredEdition(language);
  const starts = new Map<string, Partial<Record<Lang, number>>>();
  const chapters = stages.filter((stage) => {
    const times: Partial<Record<Lang, number>> = {};
    for (const edition of editions) {
      const seconds = chapterStart(stage.id, edition);
      if (seconds === undefined) return false;
      times[edition] = seconds;
    }
    starts.set(stage.id, times);
    return true;
  });
  if (!chapters.length) return;
  // Every retained stage has a start in every available edition. Keep the
  // initial order and catalog numbers even when the viewer changes language.
  const start = (id: string, edition: Lang) => starts.get(id)![edition]!;
  chapters.sort((a, b) => start(a.id, initialEdition) - start(b.id, initialEdition));
  return { chapters, editions, preferredEdition, initialEdition, start };
}

export function timestamp(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function watchUrl(videoId: string, start: number): string {
  return `https://www.youtube.com/watch?v=${videoId}&t=${start}s`;
}

export function playerUrls(videoId: string, start: number, autoplay: boolean) {
  return {
    watch: watchUrl(videoId, start),
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    embed: `https://www.youtube-nocookie.com/embed/${videoId}?start=${start}&autoplay=${autoplay ? 1 : 0}&rel=0`,
  };
}

export function stageVideoLink(
  starts: Readonly<Record<string, number>>,
  videoId: string,
  stageId: string,
): { href: string; time: string } | undefined {
  const start = starts[stageId];
  if (start === undefined) return;
  return { href: watchUrl(videoId, start), time: timestamp(start) };
}
