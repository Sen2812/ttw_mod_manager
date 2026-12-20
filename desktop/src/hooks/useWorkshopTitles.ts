import { useEffect, useMemo } from "react";
import { create } from "zustand";
import {
  getModDisplayName, getWorkshopTitleId, WORKSHOP_TITLE_BATCH_SIZE,
  type WorkshopTitleLocale, type WorkshopTitles,
} from "@core/mod-manager/mod-display";
import { useI18nStore } from "../i18n";
import { useStore } from "../store";
import type { Mod } from "../types";

const useTitleStore = create<Record<WorkshopTitleLocale, WorkshopTitles>>(() => ({ zh: {}, en: {} }));
const BATCH_GAP_MS = 250;
const OFFLINE_RETRY_MS = 60_000;
const MISSING_RETRY_MS = 5 * 60_000;

function mergeTitles(locale: WorkshopTitleLocale, titles: WorkshopTitles) {
  const current = useTitleStore.getState()[locale];
  if (Object.entries(titles).some(([id, title]) => current[id] !== title)) {
    useTitleStore.setState({ [locale]: { ...current, ...titles } });
  }
}

export function useWorkshopTitles(): Readonly<WorkshopTitles> {
  const locale = useI18nStore((s) => s.locale);
  return useTitleStore((s) => s[locale]);
}

export function useModDisplayName(mod?: Mod, fallbackName?: string): string {
  const locale = useI18nStore((s) => s.locale);
  return useTitleStore((s) => mod ? getModDisplayName(mod, s[locale], fallbackName) : "");
}

/** Index titles independently of filtering so a search can find mods beyond the visible rows. */
export function useWorkshopTitleSync() {
  const mods = useStore((s) => s.mods);
  const gameId = useStore((s) => s.currentGame);
  const locale = useI18nStore((s) => s.locale);
  const ids = useMemo(() => [...new Set(mods.map(getWorkshopTitleId).filter(Boolean))].sort().join(","), [mods]);

  useEffect(() => {
    let disposed = false;
    void window.api.getCachedWorkshopTitles?.().then((cached) => {
      if (disposed) return;
      // A fresh lookup may have finished while hydration was pending.
      for (const language of ["zh", "en"] as const) {
        mergeTitles(language, { ...cached[language], ...useTitleStore.getState()[language] });
      }
    }).catch(() => undefined);
    return () => { disposed = true; };
  }, []);

  useEffect(() => {
    if (!ids || !window.api.fetchWorkshopLocalizedTitles) return;
    let disposed = false;
    let timer: number;
    let pending = ids.split(",");
    let offset = 0;
    let missing: string[] = [];
    const schedule = (delay: number) => { timer = window.setTimeout(() => void next(), delay); };

    async function next() {
      const batch = pending.slice(offset, offset + WORKSHOP_TITLE_BATCH_SIZE);
      const result = await window.api.fetchWorkshopLocalizedTitles(gameId, locale, batch).catch(() => null);
      if (disposed) return;
      if (!result) {
        schedule(OFFLINE_RETRY_MS);
        return;
      }
      mergeTitles(locale, result);
      missing.push(...batch.filter((id) => !result[id]));
      offset += batch.length;
      if (offset < pending.length) {
        schedule(BATCH_GAP_MS);
      } else if (missing.length) {
        pending = missing;
        missing = [];
        offset = 0;
        schedule(MISSING_RETRY_MS);
      }
    }

    schedule(BATCH_GAP_MS);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [gameId, ids, locale]);
}
