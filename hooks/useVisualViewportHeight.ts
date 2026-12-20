"use client";

import { useEffect } from "react";

/**
 * Keep `--omp-web-visual-height` aligned with the browser's *visual* viewport.
 *
 * Mobile browsers with both a top and a bottom toolbar (Brave, Chrome, ...)
 * make the layout viewport — which `100vh`, `100dvh` and even `100svh` resolve
 * against — larger than the area the user can actually see, so a modal sized
 * with viewport units ends with its bottom sitting under the bottom bar, out
 * of reach. `window.visualViewport.height` is the one measurement that is
 * exactly the visible area on every mobile engine, so modals and overlays size
 * against it instead.
 *
 * The value is published as a CSS variable on `<html>`; consumers use it with
 * a fallback for the brief pre-hydration window:
 * `height: min(860px, calc(var(--omp-web-visual-height, 100dvh) - 36px))`.
 */
export function useVisualViewportHeight(): void {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport ?? null;
    let frameId: number | null = null;

    const update = () => {
      frameId = null;
      // visualViewport.height is the visible area (toolbars excluded). Only
      // Chrome/Android double-report pinch-zoom via offsetTop, which we ignore
      // here: modals under pinch-zoom keep the unzoomed layout height.
      const height = viewport ? viewport.height : window.innerHeight;
      root.style.setProperty("--omp-web-visual-height", `${height}px`);
    };

    // WebKit can dispatch resize before visualViewport.height has settled
    // (keyboard dismissal, toolbar collapse); read on the next frame.
    const scheduleUpdate = () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(update);
    };

    scheduleUpdate();
    if (viewport) {
      viewport.addEventListener("resize", scheduleUpdate);
      viewport.addEventListener("scroll", scheduleUpdate);
    }
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("orientationchange", scheduleUpdate);

    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      if (viewport) {
        viewport.removeEventListener("resize", scheduleUpdate);
        viewport.removeEventListener("scroll", scheduleUpdate);
      }
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("orientationchange", scheduleUpdate);
      root.style.removeProperty("--omp-web-visual-height");
    };
  }, []);
}