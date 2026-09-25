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

    // The nav used to run a JS sliding black indicator behind the links and
    // recolour the hovered label yellow. Both are gone: the indicator was a
    // large moving block that read as a glitch on the dark header, and the
    // yellow label sat on the black at a contrast that failed on cream. Hover is
    // now pure CSS (an underline), so there is nothing to attach listeners for.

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
