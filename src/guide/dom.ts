// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

export const byId = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} missing`);
  return element as T;
};

export { escapeHtml } from "../lib/escape_html";
