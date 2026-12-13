"use client";

import { useEffect } from "react";
import { isBodyScrollLocked } from "@/lib/scroll-lock";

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

    if (menuToggle && menu) {
      const menuElement = menu;
      const toggleElement = menuToggle;

      function setPageInert(inert: boolean) {
        document
          .querySelectorAll<HTMLElement>(
            "#main-content, footer, nav[aria-label='Legal']",
          )
          .forEach((element) => {
            element.inert = inert;
          });
      }

      function openMenu() {
        menuElement.classList.add("is-open");
        menuElement.setAttribute("aria-hidden", "false");
        toggleElement.setAttribute("aria-expanded", "true");
        toggleElement.setAttribute("aria-label", "Close menu");
        document.body.classList.add("menu-open");
        document.body.style.overflow = "hidden";
        document.documentElement.style.scrollbarGutter = "stable";
        setPageInert(true);
        menuElement.querySelector<HTMLElement>("a[href]")?.focus();
      }

      function closeMenu() {
        const wasOpen = menuElement.classList.contains("is-open");
        menuElement.classList.remove("is-open");
        menuElement.setAttribute("aria-hidden", "true");
        toggleElement.setAttribute("aria-expanded", "false");
        toggleElement.setAttribute("aria-label", "Open menu");
        document.body.classList.remove("menu-open");
        if (!isBodyScrollLocked()) document.body.style.overflow = "";
        if (!isBodyScrollLocked()) document.documentElement.style.scrollbarGutter = "";
        setPageInert(false);
        if (wasOpen) toggleElement.focus();
      }
      function toggleMenu() {
        if (menuElement.classList.contains("is-open")) closeMenu();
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
        if (!menu.classList.contains("is-open")) return;
        if (e.key === "Escape") {
          closeMenu();
          return;
        }
        if (e.key !== "Tab") return;
        const tabStops = [
          toggleElement,
          ...Array.from(
            menuElement.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"),
          ),
        ];
        if (tabStops.length === 0) return;
        const firstStop = tabStops[0]!;
        const lastStop = tabStops[tabStops.length - 1]!;
        const active = document.activeElement;
        if (e.shiftKey && active === firstStop) {
          e.preventDefault();
          lastStop.focus();
        } else if (!e.shiftKey && active === lastStop) {
          e.preventDefault();
          firstStop.focus();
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
