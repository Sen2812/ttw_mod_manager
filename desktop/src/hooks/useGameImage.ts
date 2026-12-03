import { useEffect, useRef, useState } from "react";

/**
 * Art read from the game's ui packs. Cached per scope (`mod:<name>` or `encyclopedia`)
 * as data URLs for the lifetime of the panel that opened it.
 *
 * Preload converts the worker bytes into a data URL string before crossing the
 * contextBridge — TypedArrays are not reliably preserved into the page world.
 */
const cache = new Map<string, Promise<string | null>>();

function cacheKey(scope: string, imagePath: string): string {
  return `${scope}\u0000${imagePath}`;
}

export function loadGameImage(scope: string, imagePath: string): Promise<string | null> {
  const key = cacheKey(scope, imagePath);
  let pending = cache.get(key);
  if (!pending) {
    pending = window.api
      .getUnitImage(scope, imagePath)
      .then((url) => (typeof url === "string" && url.startsWith("data:") ? url : null))
      .catch(() => null);
    cache.set(key, pending);
    // A miss may be a session that is still loading; let the next render ask again.
    void pending.then((url) => {
      if (!url) cache.delete(key);
    });
  }
  return pending;
}

export function clearGameImageCache(scope: string): void {
  const prefix = `${scope}\u0000`;
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

/**
 * Resolve one art path to a data URL. With `lazy`, nothing is requested until the
 * element scrolls into view (long non-virtualized lists). Virtualized rosters
 * should leave `lazy` off — only mounted rows exist anyway.
 */
export function useGameImage(scope: string, imagePath: string, lazy = false) {
  const [src, setSrc] = useState<string | null>(null);
  const [visible, setVisible] = useState(!lazy);
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!lazy || visible) return;
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [lazy, visible]);

  useEffect(() => {
    if (!imagePath || !visible) {
      setSrc(null);
      return;
    }
    let cancelled = false;
    setSrc(null);
    void loadGameImage(scope, imagePath).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [scope, imagePath, visible]);

  return { src, ref };
}
