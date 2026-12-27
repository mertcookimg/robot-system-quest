// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { trackGuideSectionView } from "../core/analytics";
import { getLang, setLang, onLangChange } from "../i18n";
import { byId } from "./dom";
import { guideText as gt } from "./localization";

function followsLinkHere(event: MouseEvent, link: HTMLAnchorElement): boolean {
  return (
    !event.defaultPrevented &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey &&
    link.target !== "_blank"
  );
}

export function setupGuideMenu(): void {
  const sidebar = byId("guide-sidebar");
  const scrim = byId("mobile-scrim");
  const menuToggle = byId<HTMLButtonElement>("menu-toggle");
  const menuClose = byId<HTMLButtonElement>("menu-close");
  const guideShell = document.querySelector<HTMLElement>(".guide-shell")!;
  const mobileMenu = window.matchMedia("(max-width: 760px)");
  let menuOpen = false;

  function renderMenu(): void {
    const open = mobileMenu.matches && menuOpen;
    sidebar.classList.toggle("open", open);
    scrim.classList.toggle("show", open);
    sidebar.inert = mobileMenu.matches && !open;
    sidebar.setAttribute("aria-hidden", String(sidebar.inert));
    guideShell.inert = open;
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", gt("メニューを開く", "Open menu"));
    menuClose.setAttribute("aria-label", gt("メニューを閉じる", "Close menu"));
    if (open) {
      sidebar.setAttribute("role", "dialog");
      sidebar.setAttribute("aria-modal", "true");
      sidebar.setAttribute("aria-label", gt("ガイドメニュー", "Guide menu"));
    } else {
      sidebar.removeAttribute("role");
      sidebar.removeAttribute("aria-modal");
      sidebar.removeAttribute("aria-label");
    }
  }

  function closeMenu(restoreFocus = true): void {
    const wasOpen = menuOpen;
    menuOpen = false;
    renderMenu();
    if (wasOpen && restoreFocus) menuToggle.focus({ preventScroll: true });
  }

  menuToggle.addEventListener("click", () => {
    if (menuOpen) return closeMenu();
    if (!mobileMenu.matches) return;
    menuOpen = true;
    renderMenu();
    sidebar.scrollTop = 0;
    menuClose.focus({ preventScroll: true });
  });
  menuClose.addEventListener("click", () => closeMenu());
  scrim.addEventListener("click", () => closeMenu());
  sidebar.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (!menuOpen || !followsLinkHere(event, link)) return;
      const section = link.getAttribute("href")?.startsWith("#")
        ? document.getElementById(link.hash.slice(1))
        : null;
      closeMenu(!section);
      section?.setAttribute("tabindex", "-1");
      section?.focus({ preventScroll: true });
    });
  });
  document.addEventListener("keydown", (event) => {
    if (!menuOpen || !mobileMenu.matches) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "Tab") {
      const controls = [...sidebar.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)")];
      const first = controls[0];
      const last = controls.at(-1);
      if (
        event.shiftKey &&
        (document.activeElement === first || !sidebar.contains(document.activeElement))
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !sidebar.contains(document.activeElement))
      ) {
        event.preventDefault();
        first?.focus();
      }
    }
  });
  mobileMenu.addEventListener("change", () => {
    const focused = document.activeElement;
    closeMenu(false);
    if (mobileMenu.matches && sidebar.contains(focused)) menuToggle.focus({ preventScroll: true });
    else if (!mobileMenu.matches && (focused === menuClose || focused === menuToggle)) {
      sidebar.querySelector<HTMLAnchorElement>("a[href]")?.focus({ preventScroll: true });
    }
  });
  renderMenu();
  onLangChange(renderMenu);
}

export function setupSectionNavigation(dialog: HTMLDialogElement): void {
  // Language, zoom and touch targets can all change the number of header rows.
  // Keep anchor destinations and the video viewport below the same sticky bar.
  const header = document.querySelector<HTMLElement>(".guide-header")!;
  const updateHeaderHeight = () =>
    document.documentElement.style.setProperty("--guide-header-height", `${header.offsetHeight}px`);
  updateHeaderHeight();
  new ResizeObserver(updateHeaderHeight).observe(header, { box: "border-box" });

  const observedSections = [...document.querySelectorAll<HTMLElement>("main section[id]")];
  const navLinks = [...document.querySelectorAll<HTMLAnchorElement>(".guide-nav a[href^='#']")];
  const sectionVisibility = new Map<HTMLElement, number>();
  const viewedSections = new Set<string>();

  function revealVideoPanel(hash: string): void {
    if (!hash) return;
    const panel = document
      .getElementById(hash.slice(1))
      ?.querySelector<HTMLDetailsElement>(".stage-video-disclosure");
    if (panel) panel.open = true;
  }

  // A click on the current fragment will not fire hashchange. History
  // navigation, on the other hand, can change the fragment without a click.
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (link && followsLinkHere(event, link)) revealVideoPanel(link.hash);
  });
  // A section in browser history may have been opened in another language.
  window.addEventListener("popstate", () => {
    const lang = new URLSearchParams(location.search).get("lang");
    if ((lang === "ja" || lang === "en") && lang !== getLang()) setLang(lang);
  });
  window.addEventListener("hashchange", () => revealVideoPanel(location.hash));
  revealVideoPanel(location.hash);

  function trackVisibleGuideSection(): void {
    let visible: HTMLElement | undefined;
    let bestRatio = 0;
    for (const [section, ratio] of sectionVisibility) {
      if (ratio > bestRatio) {
        bestRatio = ratio;
        visible = section;
      }
    }
    if (!visible) return;

    navLinks.forEach((link) => {
      link.classList.toggle("active", link.hash === `#${visible.id}`);
    });

    // A directly opened stage dialog covers the page underneath, so do not
    // count its background section until the visitor closes the dialog.
    if (dialog.open || viewedSections.has(visible.id)) return;
    viewedSections.add(visible.id);
    trackGuideSectionView(visible.id);
  }

  const sectionObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        sectionVisibility.set(
          entry.target as HTMLElement,
          entry.isIntersecting ? entry.intersectionRatio : 0,
        );
      });
      trackVisibleGuideSection();
    },
    { rootMargin: "-15% 0px -65%", threshold: [0, 0.2, 0.5] },
  );
  observedSections.forEach((section) => sectionObserver.observe(section));
  dialog.addEventListener("close", () => {
    if (!dialog.open) queueMicrotask(trackVisibleGuideSection);
  });
}
