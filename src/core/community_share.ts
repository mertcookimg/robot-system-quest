// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";

export const DISCUSSIONS_URL = "https://github.com/mertcookimg/robot-system-quest/discussions";

export interface CommunityShareContext {
  mode: "game" | "lesson" | "allclear";
}

/** Open Discussions only when the player follows the link. */
export function renderCommunityShare(host: HTMLElement, context: CommunityShareContext): void {
  const panel = document.createElement("div");
  panel.className = "community-share";
  const invitation = document.createElement("p");
  invitation.className = "community-share-invitation";
  invitation.textContent = tx(
    "日本語でも英語でも、ひとことからお気軽に！",
    "Japanese or English, even a quick comment is welcome!",
  );

  const actions = document.createElement("div");
  actions.className = "community-share-actions";
  const link = document.createElement("a");
  link.className = "community-share-link";
  link.dataset.communityControl = "share";
  link.href = DISCUSSIONS_URL;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent =
    context.mode === "game"
      ? tx("この記録をシェア ↗", "Share this result ↗")
      : context.mode === "lesson"
        ? tx("気づき・感想をシェア ↗", "Share your thoughts ↗")
        : tx("クリアの喜びをシェア ↗", "Share your achievement ↗");
  actions.append(link);

  const note = document.createElement("p");
  note.className = "community-share-note";
  note.textContent = tx(
    "GitHub Discussions · GitHubにログインして投稿できます。",
    "GitHub Discussions · Sign in to GitHub to post.",
  );
  panel.append(invitation, actions, note);
  host.replaceChildren(panel);
}
