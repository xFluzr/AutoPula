"use client";

import { useEffect, useState } from "react";

/** Wysokość widocznego okna (bez klawiatury) — na mobile przy inputach. */
export function useVisualViewportHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) {
      setHeight(window.innerHeight);
      return;
    }
    const update = () => setHeight(vv.height);
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  return height;
}

export function scrollInputIntoView(el: HTMLElement) {
  requestAnimationFrame(() => {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}
