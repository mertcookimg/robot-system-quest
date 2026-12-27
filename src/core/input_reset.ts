// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import * as input from "./input";
import { cancelTouchGestures } from "../lib/touch_gesture";
import { releasePlayerInput } from "../lib/two_player";
import { cancelNavpadInput } from "../lib/navpad";
import { suspend as suspendArmInput } from "../lib/armpad";
import { primaryGamepad, readRawGamepads } from "../lib/stage_gamepads";

/** Release every input stream when a menu, terminal or another window owns input. */
export function releaseStageInputs(): void {
  cancelTouchGestures();
  const pads = readRawGamepads();
  const primary = primaryGamepad(pads);
  input.clearAll();
  input.syncKeys();
  releasePlayerInput(pads);
  cancelNavpadInput(primary);
  suspendArmInput(primary);
}
