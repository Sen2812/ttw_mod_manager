import { statSync } from "node:fs";
import { withPack } from "../pack-file/pack-reader";

export function isLocalizationEntry(name: string): boolean {
  return /\.loc$/i.test(name);
}

type CachedProbe = { signature: string; hasLoc: boolean };
export type LocalizationCatalogResult = { paths: string[]; unreadable: number };

/** Run on a worker. Open only the header and index, then immediately close each pack. */
export class LocalizationCatalog {
  private readonly cache = new Map<string, CachedProbe>();

  scan(paths: string[]): LocalizationCatalogResult {
    const visible: string[] = [];
    const requested = new Set(paths);
    let unreadable = 0;
    for (const path of this.cache.keys()) if (!requested.has(path)) this.cache.delete(path);
    for (const path of requested) {
      try {
        const stat = statSync(path);
        const signature = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`;
        let probe = this.cache.get(path);
        if (probe?.signature !== signature) {
          const hasLoc = withPack(path, (pack) => pack.entries.some(({ name }) => isLocalizationEntry(name)));
          probe = { signature, hasLoc };
          this.cache.set(path, probe);
        }
        if (probe.hasLoc) visible.push(path);
      } catch {
        this.cache.delete(path);
        unreadable++;
      }
    }
    return { paths: visible, unreadable };
  }
}
