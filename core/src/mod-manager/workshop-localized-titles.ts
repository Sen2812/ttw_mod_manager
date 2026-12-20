import * as fs from "fs";
import * as path from "path";
import { isUsableWorkshopTitle, WORKSHOP_TITLE_BATCH_SIZE, type WorkshopTitleLocale, type WorkshopTitles } from "./mod-display";

const TITLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type Entry = { title: string; fetchedAt: number };
type CacheData = Record<WorkshopTitleLocale, Record<string, Entry>>;

/** Keep localized display titles separate from the language-neutral metadata cache. */
export class WorkshopLocalizedTitles {
  private readonly file: string;
  private readonly entries: CacheData = { zh: {}, en: {} };

  constructor(dataDir: string, private readonly log?: (message: string) => void) {
    this.file = path.join(dataDir, "workshop-localized-titles.json");
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<CacheData> | null;
      for (const locale of ["zh", "en"] as const) {
        for (const [id, entry] of Object.entries(data?.[locale] ?? {})) {
          if (/^\d{5,15}$/.test(id) && typeof entry?.title === "string" &&
              isUsableWorkshopTitle(entry.title, id) && Number.isFinite(entry.fetchedAt)) {
            this.entries[locale][id] = entry;
          }
        }
      }
    } catch {
      // An absent or corrupt cache must not prevent querying Steam.
    }
  }

  cachedTitles(locale: WorkshopTitleLocale): WorkshopTitles {
    return Object.fromEntries(Object.entries(this.entries[locale]).map(([id, entry]) => [id, entry.title]));
  }

  async lookup(
    locale: WorkshopTitleLocale,
    ids: string[],
    fetchTitles: (ids: string[]) => Promise<WorkshopTitles>,
  ): Promise<WorkshopTitles> {
    const requested = [...new Set(ids.filter((id) => /^\d{5,15}$/.test(id)))].slice(0, WORKSHOP_TITLE_BATCH_SIZE);
    const entries = this.entries[locale];
    const missing = requested.filter((id) => !entries[id] || Date.now() - entries[id].fetchedAt >= TITLE_TTL_MS);
    if (missing.length) {
      const titles = await fetchTitles(missing);
      const fetchedAt = Date.now();
      let changed = false;
      for (const id of missing) {
        const title = titles[id];
        if (typeof title !== "string" || !isUsableWorkshopTitle(title, id)) continue;
        entries[id] = { title: title.trim(), fetchedAt };
        changed = true;
      }
      if (changed) {
        try {
          fs.writeFileSync(this.file, JSON.stringify(this.entries), "utf8");
        } catch (e) {
          this.log?.(`Workshop localized title cache write failed: ${e}`);
        }
      }
    }
    return Object.fromEntries(requested.filter((id) => entries[id]).map((id) => [id, entries[id].title]));
  }
}
