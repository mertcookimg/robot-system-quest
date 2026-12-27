// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Use the same evaluated English stage metadata as the Guide.
//
// Usage:
//   node scripts/gen-stage-list.mjs           # rewrites README.md
//   node scripts/gen-stage-list.mjs --check   # exits 1 if README is stale
//
// README markers (do not edit between them by hand):
//   <!-- STAGES:GAME -->   ... <!-- STAGES:GAME:END -->
//   <!-- STAGES:LESSON --> ... <!-- STAGES:LESSON:END -->

import { readFile, writeFile } from "node:fs/promises";
import { readCatalog } from "./read-stage-catalog.mjs";

function table(stages, prefix) {
  const lines = [
    "| # | ID | Concept |",
    "|----|----|----|",
    ...stages.map((s, i) => {
      const id = `\`${s.id}\``;
      const concept = (s.meta.ros2?.title || s.meta.name)
        .replaceAll("|", "\\|")
        .replace(/\s*\r?\n\s*/g, " ");
      return `| ${prefix}${i + 1} | ${id} | ${concept} |`;
    }),
  ];
  return lines.join("\n");
}

function rebuild(readme, marker, body) {
  const start = `<!-- STAGES:${marker} -->`;
  const end = `<!-- STAGES:${marker}:END -->`;
  const re = new RegExp(`${start}[\\s\\S]*?${end}`);
  const block = `${start}\n${body}\n${end}`;
  if (re.test(readme)) return readme.replace(re, () => block);
  return null;
}

const stages = await readCatalog("en");
const play = stages.filter((s) => s.mode === "game");
const learn = stages.filter((s) => s.mode === "lesson");

const readmePath = new URL("../README.md", import.meta.url);
const readme = await readFile(readmePath, "utf8");
let updated = readme;
const playBlock = rebuild(updated, "GAME", table(play, "G"));
if (playBlock !== null) updated = playBlock;
else throw new Error('README.md: missing "<!-- STAGES:GAME -->" markers');
const learnBlock = rebuild(updated, "LESSON", table(learn, "L"));
if (learnBlock !== null) updated = learnBlock;
else throw new Error('README.md: missing "<!-- STAGES:LESSON -->" markers');

const check = process.argv.includes("--check");
if (check) {
  if (updated !== readme) {
    console.error("README.md is out of date. Run: npm run gen:stages");
    process.exit(1);
  }
  console.log("README.md stage tables are up to date.");
  process.exit(0);
}
if (updated !== readme) {
  await writeFile(readmePath, updated);
  console.log(`Updated README.md (${play.length} GAME + ${learn.length} LESSON stages)`);
} else {
  console.log("README.md already up to date");
}
