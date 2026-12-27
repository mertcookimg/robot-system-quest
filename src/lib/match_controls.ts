// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { onLangChange, t } from "../i18n";
import type { GameContext } from "../types";
import { makeOverlayPanel, type ChoiceControl } from "./overlay_panel";
import * as twoPlayer from "./two_player";

const LEVELS = ["easy", "normal", "hard"] as const;
export type Difficulty = (typeof LEVELS)[number];

interface DifficultyOptions {
  initial: Difficulty;
  /** Team games can keep AI opponents and adjust their strength mid-match in both modes. */
  live?: boolean;
  labelKey?: string;
}

/** Keep choices across retries and stage visits, but only listen while the stage is mounted. */
export function makeMatchControls(stageId: string, levels?: DifficultyOptions) {
  let twoPlayers = false;
  let difficulty: Difficulty = levels?.initial ?? "normal";
  let mounted: { toggle(): void; dispose(): void } | undefined;

  const label = (key: string) => () => t(`${stageId}.overlay.${key}`);
  const choice = (key: string) => ({ key, label: label(key) });

  function init(g: GameContext, reset: () => void) {
    mounted?.dispose();

    function applyChange(restart: boolean) {
      panel.refresh();
      g.sfx.click();
      if (restart) (g.resetStage ?? reset)();
    }

    function setTwoPlayers(active: boolean) {
      if (active === twoPlayers) return;
      twoPlayers = active;
      applyChange(true);
    }

    const controls: ChoiceControl[] = [
      {
        kind: "choice",
        label: label("players"),
        choices: [choice("1p"), choice("2p")],
        active: () => (twoPlayers ? "2p" : "1p"),
        onSelect: (key) => setTwoPlayers(key === "2p"),
      },
    ];
    if (levels) {
      controls.push({
        kind: "choice",
        label: label(levels.labelKey ?? "difficulty"),
        choices: LEVELS.map(choice),
        active: () => difficulty,
        dividerBefore: true,
        visible: () => levels.live || !twoPlayers,
        onSelect(key) {
          const next = LEVELS.find((level) => level === key);
          if (!next || (!levels.live && (twoPlayers || difficulty === next))) return;
          difficulty = next;
          applyChange(!levels.live);
        },
      });
    }

    const panel = makeOverlayPanel(g.overlay, controls, { placement: "dock" });
    const unsubscribe = onLangChange(panel.refresh);
    twoPlayer.setActive(true);
    mounted = {
      toggle: () => setTwoPlayers(!twoPlayers),
      dispose() {
        panel.dispose();
        unsubscribe();
        twoPlayer.setActive(false);
      },
    };
  }

  return {
    init,
    get twoPlayers() {
      return twoPlayers;
    },
    get difficulty() {
      return difficulty;
    },
    pollToggle() {
      if (mounted && twoPlayer.pollToggleEdge()) mounted.toggle();
    },
    pollP1() {
      return twoPlayer.pollP1({ arrowKeys: !twoPlayers });
    },
    dispose() {
      mounted?.dispose();
      mounted = undefined;
    },
  };
}
