import { useEffect } from "react";
import { boot, type WindreApi } from "../widget/core.js";

export type { WindreApi };

declare global {
  interface Window { windre?: WindreApi }
}

/**
 * Mounts the Windre core. Renders nothing: put `data-windre` on your own trigger element.
 * `base` is the public URL of the folder `windre capture` wrote (default "/windre/").
 */
export function Windre({ base = "/windre/" }: { base?: string }): null {
  useEffect(() => {
    const api = boot(base);
    if (!api) return;
    window.windre = api;
    return () => {
      api.destroy();
      if (window.windre === api) delete window.windre;
    };
  }, [base]);
  return null;
}

/** Programmatic control, safe to call before the widget has loaded. */
export const windre = {
  open: () => window.windre?.open(),
  close: () => window.windre?.close(),
  toggle: () => window.windre?.toggle(),
  goTo: (id: string) => window.windre?.goTo(id),
};
