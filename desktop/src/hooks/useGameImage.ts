import { useEffect, useRef, useState } from "react";

/**
 * Art read from the game's ui packs. Cached per scope (`mod:<name>` or `encyclopedia`)
 * as blob:/data: URLs for the lifetime of the panel that opened it.
 *
 * Preload turns worker bytes into a blob URL before crossing contextBridge.
 */
const cache = new Map<string, Promise<string | null>>();

/** Cap concurrent IPC image fetches so fast scrolling does not flood the main process. */
const MAX_CONCURRENT = 6;
let activeFetches = 0;
const waitQueue: Array<() => void> = [];

function pumpQueue(): void {
  while (activeFetches < MAX_CONCURRENT && waitQueue.length > 0) {
    const next = waitQueue.shift();
    if (next) next();
  }
}

function withImageSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeFetches += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeFetches -= 1;
          pumpQueue();
        });
    };
    if (activeFetches < MAX_CONCURRENT) run();
    else waitQueue.push(run);
  });
}

function cacheKey(scope: string, imagePath: string): string {
  return `${scope}\u0000${imagePath}`;
}

function isImageUrl(url: string): boolean {
  return url.startsWith("blob:") || url.startsWith("data:");
}

export function loadGameImage(scope: string, imagePath: string): Promise<string | null> {
  const key = cacheKey(scope, imagePath);
  let pending = cache.get(key);
  if (!pending) {
    pending = withImageSlot(() =>
      window.api
        .getUnitImage(scope, imagePath)
        .then((url) => (typeof url === "string" && isImageUrl(url) ? url : null))
        .catch(() => null),
    );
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
    if (!key.startsWith(prefix)) continue;
    const pending = cache.get(key);
    cache.delete(key);
    // Revoke blob URLs so scrolled-away art does not pin memory forever.
    void pending?.then((url) => {
      if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    });
  }
}

/**
 * Resolve one art path to a displayable URL. With `lazy`, nothing is requested until the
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
      { rootMargin: "240px" },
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
    // Keep the previous frame visible while a new path loads — avoids flash/jank on recycle.
    void loadGameImage(scope, imagePath).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [scope, imagePath, visible]);

  return { src, ref };
}
