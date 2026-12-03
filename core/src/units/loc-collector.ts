/**
 * Collect localisation text: game language packs first (English is always the base,
 * the chosen language overlays it), then mod packs on top in load order.
 */

import * as fs from "fs";
import * as path from "path";
import { PackFile } from "../pack-file";
import { LocEntry, parseLoc } from "../db/loc-file";

/** Language packs per UI language, lowest priority first. */
export const LANGUAGE_LOC_PACKS: Record<string, string[]> = {
  en: ["local_en.pack"],
  zh: ["local_en.pack", "local_zh.pack", "local_cn.pack"],
  ko: ["local_en.pack", "local_kr.pack"],
  ru: ["local_en.pack", "local_ru.pack"],
  es: ["local_en.pack", "local_sp.pack"],
  fr: ["local_en.pack", "local_fr.pack"],
  de: ["local_en.pack", "local_ge.pack"],
  it: ["local_en.pack", "local_it.pack"],
  pl: ["local_en.pack", "local_pl.pack"],
  pt: ["local_en.pack", "local_br.pack"],
  tr: ["local_en.pack", "local_tr.pack"],
  cs: ["local_en.pack", "local_cz.pack"],
};

/** Language pack names for a language code such as `zh`, `zh-CN` or `en-US`. */
export function languagePackNames(language: string): string[] {
  const code = String(language || "en").toLowerCase().split(/[-_]/)[0];
  return LANGUAGE_LOC_PACKS[code] ?? LANGUAGE_LOC_PACKS.en;
}

interface CacheEntry {
  signature: string;
  entries: LocEntry[];
}
const packCache = new Map<string, CacheEntry>();
const MAX_CACHED_PACKS = 4;

function readPackLoc(file: string): LocEntry[] {
  const stat = fs.statSync(file);
  const signature = `${stat.size}:${stat.mtimeMs}`;
  const cached = packCache.get(file);
  if (cached?.signature === signature) return cached.entries;

  const pack = PackFile.open(file);
  const entries: LocEntry[] = [];
  try {
    const locFiles = pack.entries
      .filter((entry) => entry.name.toLowerCase().endsWith(".loc"))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    for (const entry of locFiles) {
      try {
        // Loop instead of push(...list): one loc file can hold >200k entries, past the argument limit.
        for (const item of parseLoc(pack.read(entry))) entries.push(item);
      } catch {
        // A broken .loc file in one mod must not hide every other string.
      }
    }
  } finally {
    pack.close();
  }
  packCache.set(file, { signature, entries });
  while (packCache.size > MAX_CACHED_PACKS) packCache.delete(packCache.keys().next().value as string);
  return entries;
}

export interface CollectLocOptions {
  /** Game `data` folder holding `local_*.pack`. */
  dataDir: string;
  language: string;
  /** Mod / dependency packs, lowest priority first. */
  packPaths?: string[];
}

/** Merge localisation into one key -> text map. Unreadable packs are skipped. */
export function collectLoc(options: CollectLocOptions): Map<string, string> {
  const result = new Map<string, string>();
  const files = [
    ...languagePackNames(options.language).map((name) => path.join(options.dataDir, name)),
    ...(options.packPaths ?? []),
  ];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    try {
      for (const entry of readPackLoc(file)) result.set(entry.key, entry.text);
    } catch {
      // ignore unreadable pack
    }
  }
  return result;
}
