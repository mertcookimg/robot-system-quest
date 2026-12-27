// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Build the palette and parameter editors from one set of block definitions.
// Call refresh() when execution changes and dispose() when leaving the stage.

import { setupBlockEditor, type PaletteBlock } from "./block_editor";
import { onLangChange, t, tx } from "../i18n";

export interface BlockParamSpec {
  /** Field name in B (for example, "distance"). A string supports discriminated unions. */
  key: string;
  value: number;
  step?: number; // default 0.1
  min?: number;
  max?: number;
  unit?: string; // default ""
}

export interface BlockKindSpec<B> {
  /** Discriminator value; must match B["kind"]. */
  kind: string;
  label: string;
  args: string;
  defaults: () => B;
  params: (b: B) => BlockParamSpec[];
}

export interface BlockProgramOpts<B> {
  /** Mutable array modified directly when blocks are added, removed, or reordered. */
  program: B[];
  blockKinds: BlockKindSpec<B>[];
  paletteHint?: string;
  /** Short action beside the editable values in motion lessons. */
  operationHint?: () => string;
  isRunning?: () => boolean;
  runIdx?: () => number;
  onRun?: () => void;
  onStop?: () => void;
  /** When omitted, clears the program and refreshes it. */
  onClear?: () => void;
  /** Called whenever the program is added to, removed from, reordered, edited, or cleared. */
  onChange?: () => void;
  /** Highlight every block when the entire pipeline runs live. */
  activeWhenRunning?: boolean;
  /** Allow live pipeline changes; otherwise structural edits stop the current run first. */
  liveStructureEditing?: boolean;
  /** Maximum number of program blocks. Further additions are ignored and call onLimit. */
  maxBlocks?: number;
  /** Called on an attempted addition after maxBlocks is reached, typically to show a warning. */
  onLimit?: () => void;
}

export interface BlockProgramHandle {
  /** Call after changing the program to redraw the list DOM. */
  refresh(): void;
  dispose(): void;
}

/** Quick controls beside the scene edit the same field as the program. */
export function stepBlockParameter(input: HTMLInputElement, direction: -1 | 1) {
  const current = Number.parseFloat(input.value);
  const next = (Number.isFinite(current) ? current : 0) + direction * Number(input.step);
  input.value = String(Number(next.toFixed(6)));
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function setupBlockProgram<B extends { kind: string }>(
  opts: BlockProgramOpts<B>,
): BlockProgramHandle {
  const programListEl = document.getElementById("be-program") as HTMLOListElement | null;
  if (!programListEl) {
    return { refresh: () => {}, dispose: () => {} };
  }

  const programHintEl = document.getElementById("be-program-hint");
  const emptyProgramEl = document.getElementById("be-program-empty") ?? document.createElement("p");
  emptyProgramEl.id = "be-program-empty";
  emptyProgramEl.className = "be-program-empty";
  programListEl.after(emptyProgramEl);
  const isRunning = opts.isRunning ?? (() => false);
  const runIdx = opts.runIdx ?? (() => -1);
  const changed = () => opts.onChange?.();
  const hint = opts.operationHint ? document.createElement("p") : undefined;
  if (hint) {
    hint.className = "be-operation-hint";
    hint.setAttribute("role", "status");
    programListEl.before(hint);
  }
  let limitReached = false;
  function renderHint() {
    const empty = !opts.program.length;
    emptyProgramEl.hidden = !empty;
    emptyProgramEl.textContent = t("block.program.empty_help");
    if (programHintEl)
      programHintEl.textContent = empty
        ? t("block.program.empty_short")
        : t("block.program.count", { n: opts.program.length });
    if (!hint) return;
    hint.hidden = empty;
    const message = empty
      ? ""
      : limitReached
        ? tx(
            "このブロックは1つだけです。下の数値を変更しましょう。",
            "Use one block here. Edit the values below.",
          )
        : opts.operationHint!();
    if (hint.textContent !== message) hint.textContent = message;
  }
  const offLanguage = hint && onLangChange(renderHint);

  function prepareStructureEdit(): boolean {
    if (!isRunning() || opts.liveStructureEditing) return true;
    opts.onStop?.();
    return !isRunning();
  }

  function restoreActionFocus(rowIndex: number, selector: string): void {
    const row = programListEl?.children[rowIndex];
    const preferred = row?.querySelector<HTMLButtonElement>(selector);
    const target =
      preferred && !preferred.disabled
        ? preferred
        : row?.querySelector<HTMLButtonElement>(".be-block-actions button:not(:disabled)");
    const paletteButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>("#block-editor .be-palette-block"),
    ).find((button) => !button.disabled && !button.hidden && button.style.display !== "none");
    (target ?? paletteButton)?.focus({ preventScroll: true });
  }

  function refresh(): void {
    if (!programListEl) return;
    programListEl.innerHTML = "";
    limitReached = false;
    renderHint();
    opts.program.forEach((b, i) => {
      const li = document.createElement("li");
      li.className = "be-block";
      if (isRunning() && (opts.activeWhenRunning || i === runIdx())) li.classList.add("active");
      if (isRunning() && !opts.activeWhenRunning && i < runIdx()) li.classList.add("done");

      const no = document.createElement("span");
      no.className = "be-blockno";
      li.appendChild(no);
      const fn = document.createElement("span");
      fn.className = "be-fn";
      fn.textContent = b.kind;
      li.appendChild(fn);
      const open = document.createElement("span");
      open.className = "be-paren";
      open.textContent = "(";
      li.appendChild(open);

      const spec = opts.blockKinds.find((k) => k.kind === b.kind);
      const params = spec ? spec.params(b) : [];
      const paramsWrap = document.createElement("span");
      paramsWrap.className = "be-params";
      params.forEach((p, idx) => {
        const field = document.createElement("label");
        field.className = "be-param";
        const paramName = document.createElement("span");
        paramName.className = "be-param-name";
        paramName.textContent = p.key;
        field.appendChild(paramName);

        const inp = document.createElement("input");
        inp.type = "number";
        inp.id = `be-param-${i}-${p.key}`;
        field.htmlFor = inp.id;
        inp.inputMode = "decimal";
        inp.step = String(p.step ?? 0.1);
        if (p.min !== undefined) inp.min = String(p.min);
        if (p.max !== undefined) inp.max = String(p.max);
        inp.value = String(p.value);
        inp.setAttribute("aria-label", p.key);
        inp.title = p.key;
        // `input` event fires both for keyboard typing AND for the
        // synthesized event blockpad dispatches when the gamepad nudges
        // a value. `change` alone misses the latter (it only fires on
        // blur / Enter), so values updated via pad would silently revert
        // when RUN was pressed.
        const commit = () => {
          const v = parseFloat(inp.value);
          if (Number.isFinite(v)) {
            const bounded = Math.max(p.min ?? -Infinity, Math.min(p.max ?? Infinity, v));
            if (bounded !== v) inp.value = String(bounded);
            (b as Record<string, unknown>)[p.key] = bounded;
            if (limitReached) {
              limitReached = false;
              renderHint();
            }
            changed();
          }
        };
        inp.addEventListener("input", commit);
        inp.addEventListener("change", commit);

        const makeStepButton = (direction: -1 | 1): HTMLButtonElement => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "be-param-step";
          button.textContent = direction < 0 ? "−" : "+";
          button.setAttribute("aria-label", `${p.key} ${direction < 0 ? "decrease" : "increase"}`);
          button.addEventListener("click", () => stepBlockParameter(inp, direction));
          return button;
        };

        field.appendChild(makeStepButton(-1));
        field.appendChild(inp);
        field.appendChild(makeStepButton(1));
        if (p.unit) {
          const u = document.createElement("span");
          u.className = "be-unit";
          u.textContent = p.unit;
          field.appendChild(u);
        }
        paramsWrap.appendChild(field);
        if (idx < params.length - 1) {
          const c = document.createElement("span");
          c.className = "be-comma";
          c.textContent = ",";
          paramsWrap.appendChild(c);
        }
      });
      if (params.length) li.appendChild(paramsWrap);

      const close = document.createElement("span");
      close.className = "be-paren";
      close.textContent = ")";
      li.appendChild(close);

      // up / down / delete
      const actions = document.createElement("span");
      actions.className = "be-block-actions";
      const up = document.createElement("button");
      up.className = "be-up";
      up.textContent = "↑";
      up.title = t("block.btn.up");
      up.disabled = i === 0;
      up.onclick = () => {
        if (i > 0) {
          const restoreFocus = programListEl.contains(document.activeElement);
          if (!prepareStructureEdit()) return;
          [opts.program[i - 1], opts.program[i]] = [opts.program[i], opts.program[i - 1]];
          refresh();
          changed();
          if (restoreFocus) restoreActionFocus(i - 1, ".be-up");
        }
      };
      actions.appendChild(up);
      const down = document.createElement("button");
      down.className = "be-down";
      down.textContent = "↓";
      down.title = t("block.btn.down");
      down.disabled = i === opts.program.length - 1;
      down.onclick = () => {
        if (i < opts.program.length - 1) {
          const restoreFocus = programListEl.contains(document.activeElement);
          if (!prepareStructureEdit()) return;
          [opts.program[i], opts.program[i + 1]] = [opts.program[i + 1], opts.program[i]];
          refresh();
          changed();
          if (restoreFocus) restoreActionFocus(i + 1, ".be-down");
        }
      };
      actions.appendChild(down);
      const rm = document.createElement("button");
      rm.className = "be-remove";
      rm.textContent = "×";
      rm.title = t("block.btn.remove");
      rm.onclick = () => {
        const restoreFocus = programListEl.contains(document.activeElement);
        if (!prepareStructureEdit()) return;
        opts.program.splice(i, 1);
        refresh();
        changed();
        if (restoreFocus) restoreActionFocus(Math.min(i, opts.program.length - 1), ".be-remove");
      };
      actions.appendChild(rm);
      li.appendChild(actions);

      programListEl!.appendChild(li);
    });
  }

  // Wire the palette and RUN/STOP/CLEAR controls through block_editor.
  const palette: PaletteBlock[] = opts.blockKinds.map((k) => ({
    id: k.kind,
    name: k.label,
    args: k.args,
    onAdd: () => {
      if (opts.maxBlocks !== undefined && opts.program.length >= opts.maxBlocks) {
        opts.onLimit?.();
        if (hint && opts.maxBlocks === 1) {
          limitReached = true;
          renderHint();
          hint.scrollIntoView({ block: "nearest" });
        }
        return;
      }
      if (!prepareStructureEdit()) return;
      opts.program.push(k.defaults());
      refresh();
      changed();
    },
  }));

  setupBlockEditor({
    paletteHint: opts.paletteHint ?? "",
    paletteBlocks: palette,
    onRun: () => opts.onRun?.(),
    onStop: () => opts.onStop?.(),
    onClear: () => {
      if (!prepareStructureEdit()) return;
      if (opts.onClear) opts.onClear();
      else opts.program.length = 0;
      refresh();
      changed();
    },
  });

  refresh();

  return {
    refresh,
    dispose() {
      offLanguage?.();
      hint?.remove();
      if (programListEl) programListEl.innerHTML = "";
      emptyProgramEl.remove();
    },
  };
}
