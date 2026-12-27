# Maintaining Robot System Quest

Choose a module by the decision it owns. A new scoring rule should be testable without
mounting a dialog. Moving a control on a phone should leave the simulation untouched.
Keep a short, stage-specific rule beside its caller. Extract it when several views need
the same answer, when it owns a separate lifetime, or when it can be tested independently.

## Where a change belongs

| Change | Start here | What to preserve |
| --- | --- | --- |
| Stage identity, order or local multiplayer | [Stage definition](../src/core/stage_def.ts) and the game's own manifest | Menu metadata is available before importing the game. |
| Which activity to resume | [Progress](../src/core/progress.ts) and [Home navigation](../src/core/home_navigation.ts) | One read determines the destination, whether to offer the menu, and the stars on a rebuilt list. |
| Initialization, retry or disposal | [Stage manager](../src/core/stage_manager.ts) | Only the latest selection can initialize after an import. A partially initialized stage still needs cleanup. |
| A service used by stages | [GameContext](../src/types.ts) and its [implementation](../src/core/game_context.ts) | Pass the service through the context. Keep selection and navigation inside the shell. |
| Star thresholds and player instructions | [Star goals](../src/lib/star_goals.ts) and the scoring modules it imports | Define each stage's three goals once. Grade the same quantities and precision shown to players. |
| A result or personal best | [Completion](../src/core/completion.ts) and [storage](../src/core/storage.ts) | Record a completed attempt once. A failed read must never overwrite an existing save. |
| Touch gestures or layout | [Gesture handling](../src/lib/touch_gesture.ts), [key ownership](../src/lib/touch_keys.ts), [layout](../src/lib/touchpad_layout.ts) | Cancel interrupted gestures and restore the original DOM positions and focus. |
| Lesson content or videos | [Lab copy](../src/guide/lab_guides.ts), [chapters](../src/guide/video_chapters.ts), [player](../src/guide/stage_videos.ts) | Keep the stage ID across translations. Start times can differ by edition. |

## Keep one source for each fact

The stage factory supplies its ID, names and ROS 2 concept. Its `defineStage` declaration
supplies the mode, sort order and optional `localMultiplayer` flag. Both generators call
[readCatalog](../scripts/read-stage-catalog.mjs). The [file checks](../src/core/stage_files.ts)
inspect the individual exports before the generators use the registry, because two
definitions with the same ID would occupy a single map entry.

The playable app reads the small menu catalog and imports stage code on selection.
The Guide reads the richer bilingual metadata. Preview renderers are shared between
the two screens. Keep the eager collector and model weights out of the Guide. The
[Vite build](../vite.config.ts) checks the entry points and their dependency graphs.

For an example inside a lesson, the reinforcement learning [comparison](../src/lib/reinforcement/comparison.ts)
evaluates both policies over all starts. The [display](../src/lib/reinforcement/display.ts)
can play a short excerpt. Skipping it or changing playback speed leaves the evaluation
intact. A new metric belongs in the comparison, so the panel and published topics can
use the same value.

## Choose the lifetime explicitly

- **Per selection** — `onSelectedStageReady` binds a UI action to one request. Selecting
  A, then B, then A again creates three requests, even if both visits to A share an
  import. `whenStageReady()` follows replacements until the latest attempt settles.
  Check `isStageReady()` before using a stage that might have failed to initialize.
- **Per visit** — Stage instances are cached. Mount listeners and observers in `init`,
  pair them with cleanup in `dispose`, and handle partial initialization. Keep
  user-triggered reset and undo separate from re-entry.
- **Per attempt** — Schedule delayed work through `GameContext.setTimeout` or
  `awardStars`. The shell clears pending work on restart and exit. Capture elapsed
  time and record eligibility at completion. Live queries such as `getBestTime()`
  follow the selected stage.
- **Per view** — Rebuilding cards or changing language can replace DOM nodes.
  Dispose the old preview observers before starting new ones. Keep the selected
  chapter or activity in state so it survives the new markup.

## Verify the boundary you changed

Start with a test that exercises the decision. The [chapter tests](../tests/guide_video_chapters.test.ts)
and [policy comparison tests](../tests/reinforcement_comparison.test.ts) run without a
browser. Use the [loading tests](../tests/stage_loading.test.ts) for overlapping imports,
the [boot tests](../tests/main_boot.test.ts) for real entry-point behavior, and the
[touch tests](../tests/touch_input.test.ts) for input ownership across layout changes.
DOM tests cannot measure actual text wrapping or canvas placement.

For catalog commands, full checks, and a browser checklist, see
[Adding a New Game or Lesson](ADD_A_STAGE.md#completion-checklist).
