// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

let browser: TestBrowser;
let server: ViteDevServer;
let share: typeof import("../src/core/community_share");
let setLang: (lang: "ja" | "en") => void;
let host: HTMLElement;
const discussions = "https://github.com/mertcookimg/robot-system-quest/discussions";

before(async () => {
  browser = new TestBrowser({ url: "https://example.test/?lang=en" });
  browser.installGlobals([
    "window",
    "document",
    "navigator",
    "location",
    "history",
    "localStorage",
  ]);
  server = await createTestServer();
  share = (await server.ssrLoadModule("/src/core/community_share.ts")) as typeof share;
  ({ setLang } = await server.ssrLoadModule("/src/i18n/index.ts"));
});

beforeEach(() => {
  document.body.replaceChildren();
  host = document.createElement("div");
  document.body.append(host);
  setLang("en");
});

after(async () => {
  await browser?.dispose(server);
});

test("completion invitations use localized direct Discussions links without copy controls", () => {
  const labels = new Map<string, string>();
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const mode of ["game", "lesson", "allclear"] as const) {
      share.renderCommunityShare(host, { mode });
      const links = host.querySelectorAll<HTMLAnchorElement>("a[href]");
      assert.equal(links.length, 1);
      const link = links[0];
      assert.equal(link.href, discussions);
      assert.equal(link.target, "_blank");
      assert.ok(link.relList.contains("noopener"));
      assert.ok(link.relList.contains("noreferrer"));
      assert.equal(host.querySelector("button, textarea, input"), null);
      const label = link.textContent.trim();
      assert.ok(label.length > 0);
      const invitation = host.querySelector(".community-share-invitation")!.textContent;
      assert.match(invitation, lang === "ja" ? /日本語.*英語/ : /Japanese.*English/);
      if (lang === "en")
        assert.doesNotMatch(
          host.textContent,
          /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
        );
      labels.set(`${lang}-${mode}`, label);
    }
  }
  assert.notEqual(labels.get("ja-game"), labels.get("ja-lesson"));
  assert.notEqual(labels.get("en-game"), labels.get("en-lesson"));
  assert.notEqual(labels.get("ja-game"), labels.get("en-game"));
});
