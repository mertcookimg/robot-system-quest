// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";
import { readCatalog } from "./read-stage-catalog.mjs";

const destination = new URL("../src/guide/stages.generated.json", import.meta.url);
const runtimeDestination = new URL("../src/core/stages.generated.json", import.meta.url);

const ja = await readCatalog("ja");
const en = await readCatalog("en");
const catalog = ja.map(({ meta, diagram, ...entry }, index) => {
  if (
    en[index]?.id !== entry.id ||
    en[index].mode !== entry.mode ||
    en[index].localMultiplayer !== entry.localMultiplayer
  ) {
    throw new Error(`Stage identity, order or controls differ by language for ${entry.id}`);
  }
  return {
    ...entry,
    diagram: diagram === en[index].diagram ? diagram : { ja: diagram, en: en[index].diagram },
    ja: meta,
    en: en[index].meta,
  };
});
const listings = catalog.map((entry, index) => ({
  id: entry.id,
  mode: entry.mode,
  order: index + 1,
  localMultiplayer: entry.localMultiplayer,
  ja: { name: entry.ja.name, lesson: entry.ja.lesson },
  en: { name: entry.en.name, lesson: entry.en.lesson },
}));
for (const [name, path, data] of [
  ["Guide catalog", destination, catalog],
  ["Stage listings", runtimeDestination, listings],
]) {
  const output = await format(JSON.stringify(data), {
    ...(await resolveConfig(fileURLToPath(path))),
    parser: "json",
  });
  const previous = await readFile(path, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return "";
  });
  if (process.argv.includes("--check")) {
    if (previous !== output) {
      console.error(`${name} is out of date. Run: npm run gen:guide`);
      process.exitCode = 1;
    } else console.log(`${name} is up to date (${data.length} stages, JA/EN).`);
  } else if (previous !== output) {
    await writeFile(path, output);
    console.log(`Generated ${name} (${data.length} stages, JA/EN).`);
  } else console.log(`${name} already up to date.`);
}
