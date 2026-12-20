export type ConsistencyEntry = {
  id: string;
  key: string;
  text: string;
  tooltip: boolean;
};

export type ConsistencyGroup<T extends ConsistencyEntry> = {
  id: string;
  source: string;
  use: string | null;
  entries: T[];
};

// Match known field boundaries so the table and field both contribute context.
function entryUse({ key, tooltip }: ConsistencyEntry): string | null {
  const match = /^(.+?)_(locali[sz]ed_choice_label|locali[sz]ed_title|locali[sz]ed_description|locali[sz]ed_name|locali[sz]ed_text|onscreen_name|short_description|long_description)_(.+)$/i.exec(key);
  return match ? JSON.stringify([match[1].toLowerCase(), match[2].toLowerCase().replace("localized", "localised"), tooltip]) : null;
}

export function groupTranslationEntries<T extends ConsistencyEntry>(entries: readonly T[]) {
  const bySource = new Map<string, T[]>();
  for (const entry of entries) {
    if (!entry.text.trim()) continue;
    const siblings = bySource.get(entry.text);
    if (siblings) siblings.push(entry);
    else bySource.set(entry.text, [entry]);
  }
  const groups: ConsistencyGroup<T>[] = [];
  const suspected: ConsistencyGroup<T>[] = [];
  const byEntry = new Map<string, ConsistencyGroup<T>>();
  for (const [source, siblings] of bySource) {
    if (siblings.length < 2) continue;
    const byUse = new Map<string, T[]>();
    let hasUnknown = false;
    for (const entry of siblings) {
      const use = entryUse(entry);
      if (use === null) {
        hasUnknown = true;
      } else {
        const peers = byUse.get(use);
        if (peers) peers.push(entry);
        else byUse.set(use, [entry]);
      }
    }
    for (const [use, peers] of byUse) {
      if (peers.length < 2) continue;
      const group = { id: JSON.stringify([source, use]), source, use, entries: peers };
      groups.push(group);
      for (const entry of peers) byEntry.set(entry.id, group);
    }
    if (hasUnknown) suspected.push({ id: JSON.stringify([source, null]), source, use: null, entries: siblings });
  }
  return { groups, suspected, byEntry };
}

export function inspectTranslationGroup<T extends ConsistencyEntry>(
  group: ConsistencyGroup<T>,
  isExcluded: (entry: T) => boolean,
  getDraft: (entry: T) => string,
) {
  const variants = new Map<string, T[]>();
  const included: T[] = [];
  for (const entry of group.entries) {
    if (isExcluded(entry)) continue;
    included.push(entry);
    const draft = getDraft(entry);
    if (!draft.trim()) continue;
    const matches = variants.get(draft);
    if (matches) matches.push(entry);
    else variants.set(draft, [entry]);
  }
  return { included, variants };
}
