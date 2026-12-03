/**
 * Finds UI art (unit icons, portraits, skin textures) across `ui*.pack` and mod packs.
 * Later sources win, so a mod's art overrides the vanilla art with the same path.
 *
 * The index keeps the packs open so many images can be read cheaply; call `close()`.
 */

import { PackEntry, PackFile, normalizeEntryName } from "../pack-file";

interface ImageSource {
  pack: PackFile;
  entry: PackEntry;
}

export const DEFAULT_IMAGE_PREFIXES = ["ui/units/", "ui/portraits/", "ui/skins/", "ui/battle ui/", "ui/common ui/"];

export class ImageIndex {
  private readonly map = new Map<string, ImageSource>();
  /** Indexed paths by file name, for art that the game files under another folder. */
  private readonly byFileName = new Map<string, string[]>();
  private readonly packs: PackFile[] = [];

  /**
   * @param packPaths lowest priority first; unreadable packs are skipped
   * @param prefixes  only entries under these folders are indexed
   */
  static build(packPaths: string[], prefixes: string[] = DEFAULT_IMAGE_PREFIXES): ImageIndex {
    const index = new ImageIndex();
    const wanted = prefixes.map((p) => p.toLowerCase());
    for (const packPath of packPaths) {
      let pack: PackFile;
      try {
        pack = PackFile.open(packPath);
      } catch {
        continue;
      }
      index.packs.push(pack);
      for (const entry of pack.entries) {
        const lower = normalizeEntryName(entry.name);
        if (!/\.(png|dds|jpg|jpeg|tga)$/.test(lower)) continue;
        if (!wanted.some((p) => lower.startsWith(p))) continue;
        index.map.set(lower, { pack, entry });
        const fileName = lower.slice(lower.lastIndexOf("/") + 1);
        const same = index.byFileName.get(fileName) ?? [];
        same.push(lower);
        index.byFileName.set(fileName, same);
      }
    }
    return index;
  }

  get size(): number {
    return this.map.size;
  }

  has(path: string): boolean {
    return this.map.has(normalizeEntryName(path));
  }

  /** First candidate that exists, or "". */
  resolve(candidates: string[]): string {
    for (const candidate of candidates) if (candidate && this.has(candidate)) return candidate;
    return "";
  }

  /** Indexed paths under `folder` whose full path matches `pattern`, sorted. */
  matching(folder: string, pattern: RegExp): string[] {
    const prefix = normalizeEntryName(folder);
    const found: string[] = [];
    for (const candidate of this.map.keys()) {
      if (candidate.startsWith(prefix) && pattern.test(candidate)) found.push(candidate);
    }
    return found.sort();
  }

  /**
   * An indexed path with the same file name under one of `folders`, or "".
   * Used when a reference names the right file but the wrong folder (e.g. `portholes/<culture>/x.png` vs `units/no_culture/x.png`).
   */
  findByFileName(path: string, folders: string[]): string {
    const normalized = normalizeEntryName(path);
    const fileName = normalized.slice(normalized.lastIndexOf("/") + 1);
    for (const candidate of this.byFileName.get(fileName) ?? []) {
      if (folders.some((folder) => candidate.startsWith(folder))) return candidate;
    }
    return "";
  }

  /** Decompressed bytes of the winning entry, or null. */
  read(path: string): Buffer | null {
    const source = this.map.get(normalizeEntryName(path));
    return source ? source.pack.read(source.entry) : null;
  }

  close(): void {
    for (const pack of this.packs) pack.close();
    this.packs.length = 0;
    this.map.clear();
    this.byFileName.clear();
  }
}

/** MIME type for formats an `<img>` can show directly; null for dds/tga. */
export function imageMimeType(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return null;
}
