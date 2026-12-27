// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onLangChange, tx } from "../i18n";
import { setupLanguageSwitchers } from "../i18n/language_switcher";
import { sfx } from "./audio";
import { ui } from "./dom";

function refreshLabels(): void {
  function label(element: HTMLElement, text: string): void {
    (element.querySelector<HTMLElement>("[data-header-label]") ?? element).textContent = text;
  }
  label(ui.homeToggle, tx("ホーム", "Home"));
  label(ui.helpToggle, tx("操作ヘルプ", "Help"));
  const guide = document.querySelector<HTMLElement>(".header-nav .robotics-guide-link");
  if (guide) label(guide, tx("学習ガイド", "Learning guide"));
  for (const [selector, ja, en] of [
    [".header-nav", "画面移動", "Navigation"],
    [".header-preferences", "表示と言語", "Appearance and language"],
    [".header-tools", "プレイ設定", "Play settings"],
  ]) {
    document.querySelector(selector)?.setAttribute("aria-label", tx(ja, en));
  }
  ui.homeToggle.title = tx("ホーム / 概要へ戻る", "Back to Home overview");
  const authorUrl = tx("https://mertcookimg.github.io/", "https://mertcookimg.github.io/en/");
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    "#brand-author, #footer-author, #intro-author-link",
  )) {
    link.href = authorUrl;
  }
}

export function setupHeader(): void {
  refreshLabels();
  setupLanguageSwitchers(() => sfx.click());
  onLangChange(refreshLabels);
}
