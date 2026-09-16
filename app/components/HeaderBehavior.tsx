"use client";

import { useEffect } from "react";

export default function HeaderBehavior() {
  useEffect(() => {
    const header = document.getElementById("site-header");
    const menuToggle = document.getElementById(
      "menu-toggle",
    ) as HTMLButtonElement | null;
    const menu = document.getElementById("mobile-menu");

    const cleanups: Array<() => void> = [];

    if (header) {
      const siteHeader = header;
      function updateHeader() {
        const anchors = document.querySelectorAll("[data-header-dark]");
        let overDark = false;
        anchors.forEach((el) => {
          if (!(el instanceof HTMLElement)) return;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) return;
          if (rect.top <= 80 && rect.bottom >= 80) overDark = true;
        });
        siteHeader.classList.toggle("header-over-dark", overDark);
      }
      window.addEventListener("scroll", updateHeader, { passive: true });
      window.addEventListener("resize", updateHeader, { passive: true });
      updateHeader();
      cleanups.push(() => {
        window.removeEventListener("scroll", updateHeader);
        window.removeEventListener("resize", updateHeader);
      });
    }

    const nav = document.querySelector(".header-links");
    if (nav instanceof HTMLElement) {
      const navEl = nav;
      navEl.style.position = "relative"; // offsetParent for the indicator
      const reduced = window
        .matchMedia("(prefers-reduced-motion: reduce)")
        .matches;
      const TR = reduced
        ? "none"
        : "transform 140ms cubic-bezier(0.2, 0, 0, 1), width 140ms cubic-bezier(0.2, 0, 0, 1), height 140ms cubic-bezier(0.2, 0, 0, 1), opacity 90ms ease-out";
      const indicator = document.createElement("div");
      indicator.className = "nav-hover-indicator";
      indicator.setAttribute("aria-hidden", "true");
      Object.assign(indicator.style, {
        position: "absolute",
        top: "0",
        left: "0",
        width: "0",
        height: "0",
        opacity: "0",
        pointerEvents: "none",
        background: "#000000",
        transition: TR,
      } satisfies Partial<CSSStyleDeclaration>);
      navEl.appendChild(indicator);
      let shown = false;
      let current: HTMLElement | null = null;

      const apply = (link: HTMLElement) => {
        indicator.style.transform = `translate(${link.offsetLeft}px, ${link.offsetTop}px)`;
        indicator.style.width = `${link.offsetWidth}px`;
        indicator.style.height = `${link.offsetHeight}px`;
      };

      const HOVER_CLASS = "nav-link-hover";

      const clearHoverClass = () => {
        navEl
          .querySelectorAll<HTMLElement>(`.nav-link.${HOVER_CLASS}`)
          .forEach((el) => el.classList.remove(HOVER_CLASS));
      };

      const onOver = (e: Event) => {
        const t = e.target;
        const link =
          t instanceof Element
            ? (t.closest("a") as HTMLElement | null)
            : null;
        if (!link || !navEl.contains(link)) return;
        if (link === current) return;
        current = link;
        clearHoverClass();
        link.classList.add(HOVER_CLASS);
        if (!shown) {
          indicator.style.transition = "none";
          apply(link);
          void indicator.offsetWidth;
          indicator.style.transition = TR;
          indicator.style.opacity = "1";
          shown = true;
        } else {
          apply(link);
        }
      };

      const onLeave = () => {
        shown = false;
        current = null;
        clearHoverClass();
        indicator.style.opacity = "0";
      };

      navEl.addEventListener("pointerover", onOver);
      navEl.addEventListener("pointerleave", onLeave);
      cleanups.push(() => {
        navEl.removeEventListener("pointerover", onOver);
        navEl.removeEventListener("pointerleave", onLeave);
        indicator.remove();
      });
    }

    if (menuToggle && menu) {
      function openMenu() {
        menu!.classList.add("is-open");
        menu!.setAttribute("aria-hidden", "false");
        menuToggle!.setAttribute("aria-expanded", "true");
        menuToggle!.setAttribute("aria-label", "Close menu");
        document.body.classList.add("menu-open");
        document.body.style.overflow = "hidden";
      }
      function closeMenu() {
        menu!.classList.remove("is-open");
        menu!.setAttribute("aria-hidden", "true");
        menuToggle!.setAttribute("aria-expanded", "false");
        menuToggle!.setAttribute("aria-label", "Open menu");
        document.body.classList.remove("menu-open");
        document.body.style.overflow = "";
      }
      function toggleMenu() {
        if (menu!.classList.contains("is-open")) closeMenu();
        else openMenu();
      }
      const onToggle = () => toggleMenu();
      menuToggle.addEventListener("click", onToggle);

      const linkClosers: Array<[EventTarget, EventListener]> = [];
      menu.querySelectorAll(".mobile-menu__link").forEach((link) => {
        const handler = () => closeMenu();
        link.addEventListener("click", handler);
        linkClosers.push([link, handler]);
      });

      const onKeydown = (e: KeyboardEvent) => {
        if (e.key === "Escape" && menu.classList.contains("is-open")) {
          closeMenu();
        }
      };
      document.addEventListener("keydown", onKeydown);

      cleanups.push(() => {
        menuToggle.removeEventListener("click", onToggle);
        linkClosers.forEach(([target, handler]) =>
          target.removeEventListener("click", handler),
        );
        document.removeEventListener("keydown", onKeydown);
        closeMenu();
      });
    }

    return () => cleanups.forEach((fn) => fn());
  }, []);

  return null;
}
