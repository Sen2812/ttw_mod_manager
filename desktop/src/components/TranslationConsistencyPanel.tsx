import { useState } from "react";
import { ArrowUpRight, CopyCheck } from "lucide-react";
import { useT } from "../i18n";
import type { ConsistencyEntry, ConsistencyGroup, inspectTranslationGroup } from "@core/translation/translation-consistency";

type Position = ConsistencyEntry & { path: string; index: number };
type View = "conflicts" | "duplicates" | "suspected";
type Props<T extends Position> = {
  groups: ConsistencyGroup<T>[];
  suspected: ConsistencyGroup<T>[];
  stats: Map<string, ReturnType<typeof inspectTranslationGroup<T>>>;
  initialGroupId: string;
  excluded: Set<string>;
  getDraft: (entry: T) => string;
  exclusionKey: (entry: T) => string;
  isOtherPair: (entry: T) => boolean;
  disabled: boolean;
  onApply: (entries: T[], text: string, excluded: Set<string>) => void;
  onLocate: (entry: T) => void;
};

const PAGE_SIZE = 20;
const prefix = "translation.consistency";

export default function TranslationConsistencyPanel<T extends Position>(props: Props<T>) {
  const t = useT();
  const conflicts = props.groups.filter((group) => (props.stats.get(group.id)?.variants.size ?? 0) > 1);
  const [view, setView] = useState<View>(() => conflicts.length ? "conflicts" : "duplicates");
  const [selected, setSelected] = useState(props.initialGroupId || conflicts[0]?.id || "");
  const [page, setPage] = useState(() => Math.floor(Math.max(0, conflicts.findIndex((group) => group.id === props.initialGroupId)) / PAGE_SIZE));
  const choices = { conflicts, duplicates: props.groups, suspected: props.suspected };
  const groups = choices[view];
  const pages = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const activePage = Math.min(page, pages - 1);
  const visible = groups.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE);
  // A link from a row may point to a conflict on another page.
  const group = groups.find((item) => item.id === selected) ?? visible[0];
  return <section aria-label={t(prefix + ".title")} className="flex min-h-0 flex-1 flex-col bg-morandi-page">
    <div className="shrink-0 border-b border-morandi-border px-4 py-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><CopyCheck aria-hidden="true" className="h-4 w-4 text-morandi-accent" />{t(prefix + ".title")}</h2>
      <p className="mt-1 text-xs text-morandi-text-muted">{t(prefix + ".hint")}</p>
      <div role="group" aria-label={t(prefix + ".title")} className="mt-3 flex flex-wrap gap-2">
        {(["conflicts", "duplicates", "suspected"] as const).map((item) => <button key={item} type="button" aria-pressed={view === item}
          onClick={() => { setView(item); setPage(0); setSelected(""); }}
          className={`rounded-md border px-2.5 py-1.5 text-xs ${view === item ? "border-morandi-accent/40 bg-morandi-accent-light text-morandi-accent" : "border-morandi-border text-morandi-text-secondary hover:bg-morandi-hover"}`}>
          {t(prefix + "." + item)} <span className="ml-1 tabular-nums">{choices[item].length}</span>
        </button>)}
      </div>
    </div>
    {!group ? <p role="status" className="p-6 text-sm text-morandi-text-muted">{t(prefix + ".empty." + view)}</p>
      : <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[minmax(200px,1fr)_minmax(0,3fr)] md:grid-rows-1">
        <div className="flex min-h-0 flex-col border-b border-morandi-border bg-morandi-sidebar md:border-b-0 md:border-r">
          <nav aria-label={t(prefix + "." + view)} className="max-h-28 flex-1 space-y-1 overflow-auto p-2 md:max-h-none">
            {visible.map((item) => <button type="button" key={item.id} aria-current={group.id === item.id ? "true" : undefined}
              onClick={() => setSelected(item.id)}
              className={`block w-full rounded-md border px-2.5 py-2 text-left text-xs ${group.id === item.id ? "border-morandi-accent/40 bg-morandi-sidebar-active" : "border-transparent hover:bg-morandi-hover"}`}>
              <span className="block truncate font-medium" title={item.source}>{item.source}</span>
              <span className="mt-1 block text-morandi-text-muted">{t(prefix + ".positions", { count: item.entries.length })}</span>
            </button>)}
          </nav>
          {pages > 1 && <div className="flex shrink-0 items-center justify-between border-t border-morandi-border px-2 py-1 text-xs">
            <button type="button" className="btn-morandi-ghost !px-2 !py-1 !text-xs" disabled={!activePage} onClick={() => { setPage(activePage - 1); setSelected(""); }}>{t("translation.prevPage")}</button>
            <span className="tabular-nums">{activePage + 1}/{pages}</span>
            <button type="button" className="btn-morandi-ghost !px-2 !py-1 !text-xs" disabled={activePage + 1 >= pages} onClick={() => { setPage(activePage + 1); setSelected(""); }}>{t("translation.nextPage")}</button>
          </div>}
        </div>
        <GroupEditor key={group.id} {...props} group={group} />
      </div>}
  </section>;
}

function GroupEditor<T extends Position>({ group, stats, excluded, getDraft, exclusionKey, isOtherPair, disabled, onApply, onLocate }: Props<T> & { group: ConsistencyGroup<T> }) {
  const t = useT();
  const variants = [...(stats.get(group.id)?.variants ?? [])];
  const [text, setText] = useState<string>();
  const [overrides, setOverrides] = useState(new Map<string, boolean>());
  const value = text ?? (variants.length === 1 ? variants[0][0] : "");
  const known = group.use !== null;
  const eligible = group.entries.filter((entry) => !isOtherPair(entry));
  const included = eligible.filter((entry) => overrides.get(entry.id) ?? !excluded.has(exclusionKey(entry)));
  function apply(replace: boolean) {
    const nextExcluded = new Set(excluded);
    for (const entry of eligible) {
      const key = exclusionKey(entry);
      if (overrides.get(entry.id) === true) nextExcluded.delete(key);
      if (overrides.get(entry.id) === false) nextExcluded.add(key);
    }
    onApply(replace ? included : [], value, overrides.size ? nextExcluded : excluded);
    setOverrides(new Map());
    setText(undefined);
  }
  return <div className="min-h-0 overflow-auto p-4">
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="rounded-lg border border-morandi-border-light bg-morandi-card p-3">
        <h3 className="text-xs font-semibold text-morandi-text-muted">{t("translation.source")}</h3>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{group.source}</p>
      </div>
      {known ? <div className="space-y-2">
        <h3 className="text-xs font-semibold">{t(prefix + ".candidate")}</h3>
        {variants.length > 0 && <div className="flex flex-wrap gap-2">
          {variants.map(([candidate, entries]) => <button type="button" key={candidate} title={candidate} aria-pressed={candidate === value} disabled={disabled}
            className={`max-w-full rounded-md border px-2 py-1 text-left text-xs ${candidate === value ? "border-morandi-accent/40 bg-morandi-accent-light text-morandi-accent" : "border-morandi-border hover:bg-morandi-hover"}`}
            onClick={() => setText(candidate)}><span className="block max-w-72 truncate">{candidate} · {entries.length}</span></button>)}
        </div>}
        <textarea aria-label={t(prefix + ".candidate")} value={value} rows={2} disabled={disabled}
          placeholder={t(prefix + ".candidateHint")} className="input-morandi min-h-[64px] w-full resize-y" onChange={(event) => setText(event.target.value)} />
      </div> : <p className="text-xs text-morandi-text-muted">{t(prefix + ".suspectedHint")}</p>}
      <div>
        <h3 className="mb-2 text-xs font-semibold">{t(prefix + ".positions", { count: group.entries.length })}</h3>
        <ul className="divide-y divide-morandi-border-light rounded-lg border border-morandi-border-light bg-morandi-card">
          {group.entries.map((entry) => {
            const otherPair = isOtherPair(entry);
            const checked = !otherPair && (overrides.get(entry.id) ?? !excluded.has(exclusionKey(entry)));
            const location = `${entry.path} · ${entry.index + 1}`;
            return <li key={entry.id} className="flex items-start gap-2 p-2.5 text-xs">
              {known && <input type="checkbox" checked={checked} disabled={disabled || otherPair} className="mt-1 shrink-0"
                aria-label={`${t(prefix + ".include")} · ${location}`}
                onChange={(event) => setOverrides((current) => new Map(current).set(entry.id, event.target.checked))} />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-morandi-text-muted" title={location}>{location}</p>
                <p className="mt-0.5 break-all font-mono text-morandi-text-secondary">{entry.key}</p>
                <p className="mt-1 whitespace-pre-wrap break-words">{getDraft(entry) || "—"}
                  {otherPair && <span className="ml-2 text-morandi-warning">{t(prefix + ".otherPair")}</span>}
                </p>
              </div>
              <button type="button" className="icon-btn h-7 w-7 shrink-0" aria-label={`${t(prefix + ".locate")} · ${location}`} title={t(prefix + ".locate")} onClick={() => onLocate(entry)}><ArrowUpRight className="h-4 w-4" /></button>
            </li>;
          })}
        </ul>
      </div>
      {known && <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-morandi" disabled={disabled || !value.trim() || !included.length} onClick={() => apply(true)}>{t(prefix + ".apply", { count: included.length })}</button>
        <button type="button" className="btn-morandi-ghost" disabled={disabled || !overrides.size} onClick={() => apply(false)}>{t(prefix + ".saveScope")}</button>
      </div>}
    </div>
  </div>;
}
