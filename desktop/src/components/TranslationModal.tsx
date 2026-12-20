import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleAlert, FileText,
  CopyCheck, FolderOpen, Languages, Loader2, Search, Sparkles, Square, X,
} from "lucide-react";
import type { Mod, TranslationLocFile } from "../types";
import { useT } from "../i18n";
import { useModDisplayName } from "../hooks/useWorkshopTitles";
import { useStore } from "../store";
import { groupTranslationEntries, inspectTranslationGroup, type ConsistencyGroup } from "@core/translation/translation-consistency";
import TranslationConsistencyPanel from "./TranslationConsistencyPanel";

type Row = TranslationLocFile["entries"][number];
type Filter = "all" | "pending" | "done" | "failed";
type Batch = { total: number; finished: number; failed: number; conflicts: number; running: boolean; stopped: boolean };
type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "failed";
type Reference = { key: string; text: string };
type Job = { path: string; index: number; row: Row };
type Entry = Job & { id: string; exclusionId: string; key: string; text: string; tooltip: boolean };
type Outcome = "done" | "failed" | "conflict";
const PAGE_SIZE = 40;

function rowId(path: string, index: number) { return JSON.stringify([path, index]); }
function languagePair(source: string, target: string) { return JSON.stringify([source.trim().toLowerCase(), target.trim().toLowerCase()]); }
function fileName(path: string) { return path.split(/[\\/]/).pop() || path; }
function message(reason: unknown) { return reason instanceof Error ? reason.message : String(reason); }

export default function TranslationModal({ mod, onClose, backLabel }: { mod: Mod; onClose: () => void; backLabel?: string }) {
  const t = useT();
  const displayName = useModDisplayName(mod, mod.name);
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<TranslationLocFile[] | null>(null);
  const [locPath, setLocPath] = useState("");
  const [sourcePath, setSourcePath] = useState(mod.path);
  const [sourceLanguage, setSourceLanguage] = useState("English");
  const [targetLanguage, setTargetLanguage] = useState("简体中文");
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const draftsRef = useRef(drafts);
  const draftPairs = useRef(new Map<string, string>());
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [showConsistency, setShowConsistency] = useState(false);
  const [reviewGroupId, setReviewGroupId] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [settings, setSettings] = useState<{ issue?: string; concurrency: number }>();
  const settingsRevision = useStore((state) => state.translationSettingsRevision);
  const openSettings = useStore((state) => state.setShowSettingsPage);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [focusedRow, setFocusedRow] = useState("");
  const [locatedRow, setLocatedRow] = useState("");
  const [page, setPage] = useState(0);
  const [active, setActive] = useState<Set<string>>(new Set());
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<Record<string, Reference[]>>({});
  const [batch, setBatch] = useState<Batch>();
  const [notices, setNotices] = useState("");
  const [outputPath, setOutputPath] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState("");
  const [closing, setClosing] = useState(false);

  const stopBatch = useRef(false);
  const busy = useRef(false);
  const revision = useRef(0);
  const savedRevision = useRef(0);
  const rowRevisions = useRef(new Map<string, number>());
  const output = useRef("");
  const saveQueue = useRef(Promise.resolve(true));
  const isWorking = active.size > 0 || !!batch?.running;
  const jobs = useMemo(() => files?.flatMap((file) => {
    const occurrences = new Map<string, number>();
    return file.entries.map((row, index): Entry => {
      const identity = JSON.stringify([file.path, row.key, row.text, row.tooltip]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      return { path: file.path, index, row, ...row, id: rowId(file.path, index), exclusionId: JSON.stringify([identity, occurrence]) };
    });
  }) ?? [], [files]);
  const consistency = useMemo(() => groupTranslationEntries(jobs), [jobs]);
  const entriesById = useMemo(() => new Map(jobs.map((entry) => [entry.id, entry])), [jobs]);
  const pair = languagePair(sourceLanguage, targetLanguage);
  const exclusionKey = (entry: Entry) => JSON.stringify([pair, entry.exclusionId]);
  const isExcluded = (entry: Entry) => excluded.has(exclusionKey(entry));
  const consistencyStats = useMemo(() => new Map(consistency.groups.map((group) => [
    group.id, inspectTranslationGroup(group, isExcluded, (entry) => draftPairs.current.get(entry.id) === pair ? drafts[entry.path]?.[entry.index] ?? "" : ""),
  ])), [consistency, drafts, excluded, pair]);
  const conflictCount = [...consistencyStats.values()].filter((info) => info.variants.size > 1).length;
  const fileStats = useMemo(() => new Map(files?.map((file) => {
    const count = file.entries.reduce((done, _, index) => done + Number(!!drafts[file.path]?.[index]?.trim()), 0);
    return [file.path, count];
  })), [files, drafts]);
  const done = [...fileStats.values()].reduce((sum, count) => sum + count, 0);
  const pending = jobs.filter((job) => job.row.text.trim() && !drafts[job.path]?.[job.index]?.trim());
  const current = files?.find((file) => file.path === locPath);
  const searchText = query.trim().toLocaleLowerCase();
  const visible = current?.entries.flatMap((row, index) => {
    const id = rowId(locPath, index);
    const draft = drafts[locPath]?.[index] ?? "";
    if (focusedRow !== id && (
      (filter === "pending" && (!!draft.trim() || !row.text.trim())) ||
      (filter === "done" && !draft.trim()) ||
      (filter === "failed" && !failures[id]) ||
      (searchText && ![row.key, row.text, draft].some((value) => value.toLocaleLowerCase().includes(searchText)))
    )) return [];
    return [{ row, index, draft, id }];
  }) ?? [];
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const activePage = Math.min(page, pages - 1);
  const canTranslate = !!settings && !settings.issue && sourceLanguage.trim() && targetLanguage.trim();
  function statsFor(entry: Entry | undefined) {
    const group = entry && !isExcluded(entry) ? consistency.byEntry.get(entry.id) : undefined;
    return group && consistencyStats.get(group.id);
  }
  const batchEntries = pending.filter((entry) => canTranslate || statsFor(entry)?.variants.size === 1);
  const progress = jobs.length ? Math.round(done * 100 / jobs.length) : 0;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    void (async () => {
      try {
        const result = await window.api.openTranslationWorkspace(mod.path);
        if (cancelled) return;
        if (!result.ok) throw new Error(result.error);
        const nextFiles = result.files ?? [];
        const previous = new Map((result.translatedFiles ?? []).map((file) => [file.path, file.entries]));
        const savedPair = languagePair(result.sourceLanguage ?? "English", result.targetLanguage ?? "简体中文");
        draftPairs.current = new Map();
        draftsRef.current = Object.fromEntries(nextFiles.map((file) => {
          const saved = previous.get(file.path);
          const byKey = new Map(saved?.map((entry) => [entry.key, entry]));
          return [file.path, file.entries.map((row, index) => {
            const prior = saved?.[index]?.key === row.key ? saved[index] : byKey.get(row.key);
            if (prior?.text.trim()) draftPairs.current.set(rowId(file.path, index), prior.languagePair ?? savedPair);
            return prior?.text ?? "";
          })];
        }));
        setDrafts(draftsRef.current);
        setExcluded(new Set(result.consistencyExclusions));
        if (result.sourceLanguage) setSourceLanguage(result.sourceLanguage);
        setSourcePath(result.sourcePath ?? mod.path);
        setLocPath(nextFiles[0]?.path ?? "");
        if (result.targetLanguage) setTargetLanguage(result.targetLanguage);
        output.current = result.outputPath ?? "";
        setOutputPath(output.current);
        setSaveStatus(output.current ? "saved" : "idle");
        setFiles(nextFiles);
      } catch (reason) {
        if (!cancelled) setLoadError(message(reason));
      }
    })();
    return () => { cancelled = true; };
  }, [mod.path, loadAttempt]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const value = await window.api.getTranslationSettings();
        const issue = value.keyUnavailable ? "translation.savedKeyUnavailable"
          : !value.hasApiKey ? "translation.configureHint"
          : !value.model.trim() ? "translation.settingsSavedNeedsModel" : undefined;
        if (!cancelled) setSettings({ issue, concurrency: Math.max(1, Math.min(8, Math.floor(value.concurrency) || 3)) });
      } catch {
        if (!cancelled) setSettings({ issue: "translation.settingsLoadError", concurrency: 3 });
      }
    })();
    return () => { cancelled = true; };
  }, [settingsRevision, loadAttempt]);

  useEffect(() => {
    if (!files || revision.current === savedRevision.current || closing) return;
    const snapshot = revision.current;
    const timer = window.setTimeout(() => { void save(snapshot); }, 700);
    return () => window.clearTimeout(timer);
  }, [drafts, files, excluded, sourceLanguage, targetLanguage, closing]);

  useEffect(() => { scroll.current?.scrollTo(0, 0); }, [locPath, filter, query, activePage]);
  useEffect(() => {
    if (!locatedRow) return;
    const row = [...(scroll.current?.querySelectorAll<HTMLElement>("[data-translation-row]") ?? [])]
      .find((element) => element.dataset.translationRow === locatedRow);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
    setLocatedRow("");
  }, [locatedRow]);

  function save(snapshot = revision.current) {
    const snapshotFiles = files?.map((file) => ({ path: file.path, entries: file.entries.map((row, index) => ({
      ...row, text: draftsRef.current[file.path]?.[index] ?? "", languagePair: draftPairs.current.get(rowId(file.path, index)),
    })) }));
    const task = saveQueue.current.then(async () => {
      if (!snapshotFiles || snapshot <= savedRevision.current) return true;
      setSaveStatus("saving");
      try {
        const result = await window.api.saveTranslationWorkspace({
          sourcePath, outputPath: output.current || undefined, sourceLanguage: sourceLanguage.trim() || "English",
          targetLanguage: targetLanguage.trim() || "简体中文", files: snapshotFiles, consistencyExclusions: [...excluded],
        });
        if (!result.ok) throw new Error(result.error);
        output.current = result.outputPath ?? output.current;
        setOutputPath(output.current);
        savedRevision.current = snapshot;
        setSaveStatus(snapshot === revision.current ? "saved" : "dirty");
        setSaveError("");
        return true;
      } catch (reason) {
        setSaveStatus("failed");
        setSaveError(message(reason));
        return false;
      }
    });
    saveQueue.current = task;
    return task;
  }

  async function closeWorkspace() {
    if (busy.current || closing) return;
    setClosing(true);
    if (revision.current === savedRevision.current || await save()) onClose();
    else setClosing(false);
  }

  function markDirty() {
    revision.current++;
    setSaveStatus("dirty");
  }

  function updateDrafts(entries: readonly Job[], text: string, refs: Reference[] = []) {
    const next = { ...draftsRef.current };
    const changedPaths = new Set<string>();
    const ids = entries.map(({ path, index }) => {
      if (!changedPaths.has(path)) {
        next[path] = [...(next[path] ?? [])];
        changedPaths.add(path);
      }
      next[path][index] = text;
      const id = rowId(path, index);
      if (text.trim()) draftPairs.current.set(id, pair);
      else draftPairs.current.delete(id);
      rowRevisions.current.set(id, (rowRevisions.current.get(id) ?? 0) + 1);
      return id;
    });
    if (!ids.length) return;
    draftsRef.current = next;
    markDirty();
    setDrafts(next);
    setFailures((all) => {
      if (!ids.some((id) => id in all)) return all;
      const remaining = { ...all };
      for (const id of ids) delete remaining[id];
      return remaining;
    });
    setReferences((all) => {
      if (!refs.length && !ids.some((id) => id in all)) return all;
      const next = { ...all };
      for (const id of ids) {
        if (refs.length) next[id] = refs;
        else delete next[id];
      }
      return next;
    });
  }

  const getDraft = (entry: Entry) => draftsRef.current[entry.path]?.[entry.index] ?? "";
  const getRevision = (entry: Entry) => rowRevisions.current.get(entry.id);
  const isOtherPair = (entry: Entry) => !!getDraft(entry).trim() && draftPairs.current.get(entry.id) !== pair;

  function groupFor(entry: Entry) {
    return isExcluded(entry) ? undefined : consistency.byEntry.get(entry.id);
  }

  async function translate(entries: Entry[], group?: ConsistencyGroup<Entry>, draft?: string, queued?: Map<string, number | undefined>): Promise<Outcome> {
    const candidates = queued ? entries.filter((entry) => queued.get(entry.id) === getRevision(entry) && !getDraft(entry).trim()) : entries;
    if (!candidates.length) return "done";
    const inspect = () => group ? inspectTranslationGroup(group, isExcluded, (entry) => isOtherPair(entry) ? "" : getDraft(entry)).variants : new Map<string, Entry[]>();
    const variants = inspect();
    if (variants.size > 1) return "conflict";
    if (variants.size === 1) {
      updateDrafts(candidates, variants.keys().next().value!);
      return "done";
    }
    if (!canTranslate) return "done";
    const job = candidates[0];
    const started = new Map(candidates.map((entry) => [entry.id, getRevision(entry)]));
    const unchanged = () => candidates.filter((entry) => started.get(entry.id) === getRevision(entry));
    setActive((all) => new Set([...all, ...started.keys()]));
    try {
      const result = await window.api.translateModEntry({
        modPath: sourcePath, locPath: job.path, key: job.row.key, rowIndex: job.index,
        sourceLanguage: sourceLanguage.trim(), targetLanguage: targetLanguage.trim(), draft,
      });
      if (!result.ok || !result.entry) throw new Error(result.error || t("translation.requestFailed"));
      const currentVariants = inspect();
      if (currentVariants.size > 1) return "conflict";
      const existing = currentVariants.keys().next().value;
      updateDrafts(unchanged(), existing ?? result.entry.text, existing === undefined ? result.references : undefined);
      return "done";
    } catch (reason) {
      const affected = unchanged();
      if (!affected.length) return "done";
      setFailures((all) => ({ ...all, ...Object.fromEntries(affected.map((entry) => [entry.id, message(reason)])) }));
      return "failed";
    } finally {
      setActive((all) => new Set([...all].filter((id) => !started.has(id))));
    }
  }

  async function single(entry: Entry, draft?: string) {
    if (busy.current || closing || !entry.text.trim()) return;
    const group = draft === undefined ? groupFor(entry) : undefined;
    const candidates = group ? [entry, ...group.entries.filter((peer) => peer !== entry && !isExcluded(peer) && !getDraft(peer).trim())] : [entry];
    busy.current = true;
    setNotices("");
    try {
      const result = await translate(candidates, group, draft);
      if (result === "failed") setNotices(t("translation.rowFailedHint"));
      if (result === "conflict") { setReviewGroupId(group?.id ?? ""); setShowConsistency(true); }
    } finally {
      busy.current = false;
    }
  }

  async function runBatch(queue: Entry[]) {
    if (!queue.length || busy.current || closing) return;
    busy.current = true;
    stopBatch.current = false;
    setNotices("");
    const initial: Batch = { total: queue.length, finished: 0, failed: 0, conflicts: 0, running: true, stopped: false };
    const revisions = new Map(queue.map((entry) => [entry.id, getRevision(entry)]));
    const tasks = new Map<string | ConsistencyGroup<Entry>, { entries: Entry[]; group?: ConsistencyGroup<Entry> }>();
    for (const entry of queue) {
      const group = groupFor(entry);
      const taskKey = group ?? entry.id;
      const task = tasks.get(taskKey);
      if (task) task.entries.push(entry);
      else tasks.set(taskKey, { entries: [entry], group });
    }
    const work = [...tasks.values()];
    setBatch(initial);
    let next = 0;
    let finished = 0;
    let failed = 0;
    let conflicts = 0;
    const worker = async () => {
      while (!stopBatch.current && next < work.length) {
        const { entries, group } = work[next++];
        const result = await translate(entries, group, undefined, revisions);
        finished += entries.length;
        if (result === "failed") failed += entries.length;
        if (result === "conflict") conflicts += entries.length;
        setBatch({ ...initial, finished, failed, conflicts, stopped: stopBatch.current });
      }
    };
    await Promise.all(Array.from({ length: Math.min(settings?.concurrency ?? 3, work.length) }, worker));
    setBatch({ ...initial, finished, failed, conflicts, running: false, stopped: finished < queue.length });
    busy.current = false;
  }

  function applyConsistency(entries: Entry[], text: string, nextExcluded: Set<string>) {
    if (busy.current || closing) return;
    if (nextExcluded !== excluded) {
      setExcluded(nextExcluded);
      if (!entries.length) markDirty();
    }
    updateDrafts(entries, text);
  }

  function selectFile(path: string) {
    setLocPath(path);
    setFocusedRow("");
    setPage(0);
  }

  async function revealPack() {
    try {
      const result = await window.api.openFolder(outputPath);
      if (!result.ok) throw new Error(result.error || t("translation.openOutputFailed"));
    } catch (reason) { setNotices(message(reason)); }
  }

  return createPortal(
    <dialog ref={dialog} aria-labelledby="translation-workspace-title" onCancel={(e) => { e.preventDefault(); void closeWorkspace(); }}
      className="translation-workspace fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-morandi-page p-0 text-morandi-text open:flex open:flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-morandi-border bg-morandi-card px-4 py-3">
        <button autoFocus type="button" className="icon-btn h-9 w-9 shrink-0 border border-morandi-border" onClick={() => void closeWorkspace()} disabled={isWorking || closing} aria-label={backLabel ?? t("translation.back")} title={backLabel ?? t("translation.back")}>
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 id="translation-workspace-title" className="text-xs font-medium text-morandi-text-muted">{t("translation.workbench")}</h1>
          <p className="truncate text-base font-semibold" title={displayName}>{displayName}</p>
        </div>
        {current && <div className="flex shrink-0 items-center gap-2">
          <input className="input-morandi h-8 w-24 lg:w-28" aria-label={t("translation.sourceLanguage")} title={t("translation.sourceLanguage")} disabled={isWorking || closing} value={sourceLanguage} onChange={(e) => setSourceLanguage(e.target.value)} onBlur={(e) => setSourceLanguage(e.target.value.trim() || "English")} />
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-morandi-text-muted" />
          <input className="input-morandi h-8 w-24 lg:w-28" aria-label={t("translation.targetLanguage")} title={t("translation.targetLanguage")} disabled={isWorking || closing} value={targetLanguage} onChange={(e) => setTargetLanguage(e.target.value)} onBlur={(e) => setTargetLanguage(e.target.value.trim() || "简体中文")} />
        </div>}
        {current && <button type="button" aria-pressed={showConsistency} className={`shrink-0 ${showConsistency ? "btn-morandi" : "btn-morandi-ghost"}`} onClick={() => { setReviewGroupId(""); setShowConsistency((value) => !value); }}>
          <CopyCheck className="h-4 w-4" /> {t(showConsistency ? "translation.consistency.back" : "translation.consistency.title")}
          {!showConsistency && conflictCount > 0 && <span className="rounded bg-morandi-warning-light px-1.5 text-morandi-warning tabular-nums">{conflictCount}</span>}
        </button>}
        {current && (batch?.running ? (
          <button type="button" className="btn-morandi-ghost shrink-0" disabled={batch.stopped} onClick={() => { stopBatch.current = true; setBatch((value) => value && { ...value, stopped: true }); }}>
            <Square className="h-3.5 w-3.5" /> {t("translation.stopBatch")}
          </button>
        ) : (
          <button type="button" className="btn-morandi shrink-0" disabled={isWorking || !batchEntries.length || closing} onClick={() => void runBatch(batchEntries)}>
            <Sparkles className="h-4 w-4" /> {t("translation.fillPending")} <span className="tabular-nums opacity-75">{batchEntries.length}</span>
          </button>
        ))}
      </header>

      {current && settings?.issue && <div role="status" className="flex shrink-0 items-center gap-2 border-b border-morandi-border-light bg-morandi-warning-light px-4 py-2 text-xs text-morandi-warning">
        <CircleAlert className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1">{t(settings.issue)}</span>
        <button type="button" className="btn-morandi-ghost !text-xs shrink-0" onClick={() => openSettings(true)}>{t("settings.title")}</button>
      </div>}

      {batch && <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-morandi-border-light bg-morandi-card px-4 py-2 text-xs">
        <div role="status" className="flex items-center gap-2">
          {batch.running && <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-morandi-accent" />}
          <span>{t(batch.running && batch.stopped ? "translation.stopping" : batch.stopped ? "translation.stoppedBatch" : batch.running ? "translation.batchRunning" : "translation.batchFinished")}</span>
          <span className="font-mono tabular-nums">{batch.finished}/{batch.total}</span>
          {!!batch.failed && <span className="text-morandi-danger">{t("translation.failedCount", { count: batch.failed })}</span>}
          {!!batch.conflicts && <button type="button" className="rounded px-1.5 py-0.5 text-morandi-warning hover:bg-morandi-warning-light" onClick={() => { setReviewGroupId(""); setShowConsistency(true); }}>{t("translation.consistency.skipped", { count: batch.conflicts })}</button>}
        </div>
        <progress aria-label={t("translation.batchRunning")} className="translation-progress h-1.5 w-24 sm:w-36" max={batch.total} value={batch.finished} />
        {!batch.running && <button type="button" className="icon-btn ml-auto h-7 w-7" aria-label={t("common.close")} onClick={() => setBatch(undefined)}><X className="h-3.5 w-3.5" /></button>}
      </div>}

      {notices && <div role="status" className="flex shrink-0 items-center gap-2 border-b border-morandi-border-light px-4 py-1.5 text-xs text-morandi-warning">
        <span className="min-w-0 flex-1 break-words">{notices}</span><button className="icon-btn h-7 w-7" aria-label={t("common.close")} onClick={() => setNotices("")}><X className="h-3.5 w-3.5" /></button>
      </div>}

      {current ? showConsistency ? <TranslationConsistencyPanel key={pair}
        groups={consistency.groups} suspected={consistency.suspected} stats={consistencyStats} excluded={excluded}
        initialGroupId={reviewGroupId} getDraft={getDraft} exclusionKey={exclusionKey} isOtherPair={isOtherPair}
        disabled={isWorking || closing || !sourceLanguage.trim() || !targetLanguage.trim()} onApply={applyConsistency}
        onLocate={(entry) => {
          setShowConsistency(false);
          setLocPath(entry.path);
          setFocusedRow("");
          setFilter("all");
          setQuery("");
          setPage(Math.floor(entry.index / PAGE_SIZE));
          setLocatedRow(entry.id);
        }}
      /> : <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="hidden w-[208px] shrink-0 flex-col border-r border-morandi-border bg-morandi-sidebar md:flex lg:w-[235px]">
          <div className="border-b border-morandi-border-light px-4 pb-4 pt-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <h2 className="font-semibold">{t("translation.overallProgress")}</h2><span className="font-mono text-morandi-accent">{progress}%</span>
            </div>
            <progress aria-label={t("translation.overallProgress")} className="translation-progress mt-2.5 block h-1.5 w-full" max={jobs.length || 1} value={done} />
            <p className="mt-2 text-xs text-morandi-text-muted">{t("translation.translatedCount", { done, total: jobs.length })}</p>
          </div>
          <div className="flex min-h-0 flex-1 flex-col px-2 py-3">
            <h2 className="mb-2 flex justify-between px-2 text-xs font-semibold text-morandi-text-muted">{t("translation.files")} <span className="font-mono">{files?.length ?? 0}</span></h2>
            <nav aria-label={t("translation.files")} className="min-h-0 flex-1 space-y-1 overflow-auto pb-1">
              {files?.map((file) => <button type="button" key={file.path} title={file.path} aria-current={file.path === locPath ? "true" : undefined}
                className={`flex w-full items-start gap-2 rounded-md border px-2 py-2 text-left text-xs ${file.path === locPath ? "border-morandi-accent/40 bg-morandi-sidebar-active text-morandi-text" : "border-transparent text-morandi-text-secondary hover:bg-morandi-hover"}`}
                onClick={() => selectFile(file.path)}>
                <FileText aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${file.path === locPath ? "text-morandi-accent" : "text-morandi-text-muted"}`} />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{fileName(file.path)}</span><span className="mt-1 block font-mono text-[11px] text-morandi-text-muted">{fileStats.get(file.path) ?? 0}/{file.entries.length}</span></span>
              </button>)}
            </nav>
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-morandi-border bg-morandi-page px-3 py-2.5 lg:px-5">
            <select className="select-morandi mb-2 w-full md:hidden" aria-label={t("translation.files")} value={locPath} onChange={(e) => selectFile(e.target.value)}>
              {files?.map((file) => <option key={file.path} value={file.path}>{file.path}</option>)}
            </select>
            <p className="mb-2 truncate font-mono text-xs text-morandi-text-secondary" title={locPath}>{locPath}</p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[12rem] flex-1">
                <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-morandi-text-muted" />
                <input type="search" className="input-morandi h-8 w-full !pl-8" aria-label={t("translation.search")} placeholder={t("translation.search")} value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
              </label>
              <div role="group" aria-label={t("translation.filter")} className="flex rounded-md border border-morandi-border bg-morandi-sidebar p-0.5">
                {(["all", "pending", "done", "failed"] as const).map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => { setFilter(item); setPage(0); }}
                  className={`rounded px-2.5 py-1 text-xs ${filter === item ? "bg-morandi-sidebar-active font-semibold text-morandi-text" : "text-morandi-text-muted hover:text-morandi-text"}`}>
                  {t(`translation.filter.${item}`)}
                </button>)}
              </div>
            </div>
          </div>
          <div className="hidden shrink-0 grid-cols-2 divide-x divide-morandi-border border-b border-morandi-border bg-morandi-sidebar text-xs font-semibold md:grid">
            <div className="flex items-center gap-2 px-4 py-2.5"><span className="h-2 w-2 rounded-full bg-morandi-text-muted" />{t("translation.source")}</div>
            <div className="flex items-center gap-2 px-4 py-2.5"><span className="h-2 w-2 rounded-full bg-morandi-accent" />{t("translation.result")}</div>
          </div>
          <div ref={scroll} className="min-h-0 flex-1 overflow-auto px-3 py-3 lg:px-5">
            <div className="mx-auto max-w-[1400px] space-y-2.5">
            {visible.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE).map(({ row, index, draft, id }) => {
              const processing = active.has(id);
              const failed = failures[id];
              const status = processing ? "processing" : failed ? "failed" : draft.trim() ? "done" : "pending";
              const rowReferences = references[id];
              const polish = !!draft.trim();
              const entry = entriesById.get(id)!;
              const variantCount = statsFor(entry)?.variants.size ?? 0;
              const reuse = !polish && variantCount === 1;
              const conflict = variantCount > 1;
              return <article key={id} data-translation-row={id} tabIndex={locatedRow === id ? -1 : undefined} className="overflow-hidden rounded-lg border border-morandi-border-light bg-morandi-card focus-within:border-morandi-accent/50"
                onFocus={() => setFocusedRow(id)}
                onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedRow(""); }}>
                <div className="flex items-center gap-2 border-b border-morandi-border-light bg-morandi-sidebar px-3 py-1.5">
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-morandi-text-muted">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-morandi-text-muted" title={row.key}>{row.key}</span>
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${status === "done" ? "bg-morandi-success-light text-morandi-success" : status === "failed" ? "bg-morandi-danger-light text-morandi-danger" : status === "processing" ? "bg-morandi-accent-light text-morandi-accent" : "text-morandi-text-muted"}`}>
                    {processing && <Loader2 className="h-3 w-3 animate-spin" />}{t(`translation.row.${status}`)}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 md:divide-x md:divide-morandi-border-light">
                  <div className="min-w-0 px-3 py-3 lg:px-4">
                    <p className="mb-1 text-xs font-medium text-morandi-text-muted md:sr-only">{t("translation.source")}</p>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-morandi-text-secondary">{row.text || "—"}</p>
                  </div>
                  <div className="min-w-0 space-y-2 px-3 py-3 lg:px-4">
                    <textarea aria-label={`${t("translation.result")} · ${row.key}`} placeholder={t("translation.draftPlaceholder")}
                      className="input-morandi min-h-[68px] w-full resize-y text-sm leading-relaxed" rows={2} value={draft}
                      disabled={closing || processing}
                      onChange={(e) => { setFocusedRow(id); updateDrafts([entry], e.target.value); }} />
                    <div className="flex justify-end">
                      <button type="button" className="btn-morandi-ghost !px-2 !py-1 !text-xs" disabled={(!canTranslate && !reuse && (polish || !conflict)) || !row.text.trim() || isWorking || closing}
                        onClick={() => void single(entry, polish ? draft : undefined)}>
                        {polish ? <Sparkles className="h-3.5 w-3.5" /> : reuse || conflict ? <CopyCheck className="h-3.5 w-3.5" /> : <Languages className="h-3.5 w-3.5" />}
                        {t(polish ? "translation.polish" : conflict ? "translation.consistency.reviewConflict" : reuse ? "translation.consistency.reuse" : "translation.translateOne")}
                      </button>
                    </div>
                    {failed && <p role="alert" className="max-h-24 overflow-auto break-words text-xs text-morandi-danger">{failed}</p>}
                    {!!rowReferences?.length && <details className="border-t border-morandi-border-light pt-2 text-xs text-morandi-text-secondary">
                      <summary className="cursor-pointer">{t("translation.referencesUsed", { count: rowReferences.length })}</summary>
                      <ul className="mt-2 space-y-2 border-l border-morandi-accent/50 pl-2">
                        {rowReferences.map((reference, position) => <li key={position}><p className="break-all font-mono text-[10px] text-morandi-text-muted">{reference.key}</p><p className="mt-1 whitespace-pre-wrap break-words">{reference.text}</p></li>)}
                      </ul>
                    </details>}
                  </div>
                </div>
              </article>;
            })}
            {!visible.length && <p role="status" className="py-12 text-center text-sm text-morandi-text-muted">{t(current.entries.length ? "translation.noResults" : "translation.emptyLoc")}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-morandi-border-light bg-morandi-card px-3 py-1 text-xs text-morandi-text-muted lg:px-5">
            <span>{t("translation.entryRange", { start: visible.length ? activePage * PAGE_SIZE + 1 : 0, end: Math.min((activePage + 1) * PAGE_SIZE, visible.length), count: visible.length })}</span>
            {pages > 1 && <div className="flex items-center gap-2">
              <button className="icon-btn h-7 w-7" aria-label={t("translation.prevPage")} disabled={activePage === 0} onClick={() => setPage(activePage - 1)}><ChevronLeft className="h-4 w-4" /></button>
              <span className="font-mono">{activePage + 1}/{pages}</span>
              <button className="icon-btn h-7 w-7" aria-label={t("translation.nextPage")} disabled={activePage + 1 >= pages} onClick={() => setPage(activePage + 1)}><ChevronRight className="h-4 w-4" /></button>
            </div>}
          </div>
        </section>
      </div> : <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-6">
        <div className="w-full max-w-md rounded-xl border border-morandi-border-light bg-morandi-card p-8 text-center">
          {loadError !== null ? <div role="alert">
            <CircleAlert className="mx-auto mb-3 h-6 w-6 text-morandi-danger" />
            <p className="font-semibold">{t("translation.loadFailed")}</p>
            {loadError && <p className="mt-2 break-words text-sm text-morandi-text-muted">{loadError}</p>}
            <button className="btn-morandi-ghost mt-3" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>{t("common.refresh")}</button>
          </div> : files === null ? <div role="status" className="text-sm text-morandi-text-muted"><Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin text-morandi-accent" />{t("translation.loading")}</div> : <div role="status">
            <FileText className="mx-auto mb-3 h-6 w-6 text-morandi-accent" />
            <p className="font-semibold">{t("translation.noLocFiles")}</p>
            <p className="mt-2 text-sm leading-relaxed text-morandi-text-muted">{t("translation.noLocFilesHint")}</p>
          </div>}
        </div>
      </div>}

      <footer className="flex shrink-0 items-center gap-3 border-t border-morandi-border bg-morandi-sidebar px-4 py-1.5 text-xs text-morandi-text-muted">
        <span className="flex shrink-0 items-center gap-1.5" role="status" title={saveError}>
          {saveStatus === "saved" ? <Check className="h-3.5 w-3.5 text-morandi-success" /> : saveStatus === "saving" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saveStatus === "failed" ? <CircleAlert className="h-3.5 w-3.5 text-morandi-danger" /> : <span className="h-1.5 w-1.5 rounded-full bg-morandi-text-muted" />}
          {t(`translation.save.${saveStatus}`)}
        </span>
        {saveStatus === "failed" && <button className="btn-morandi-ghost !py-0.5 !text-xs" disabled={closing} onClick={() => void save()}>{t("translation.retrySave")}</button>}
        {saveStatus === "failed" && saveError && <span className="min-w-0 flex-1 truncate text-morandi-danger" title={saveError}>{saveError}</span>}
        {outputPath && <button type="button" className="ml-auto flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 hover:bg-morandi-hover hover:text-morandi-text" title={outputPath} onClick={() => void revealPack()}>
          <FolderOpen className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{fileName(outputPath)}</span><ArrowUpRight className="h-3 w-3 shrink-0" />
        </button>}
      </footer>
    </dialog>,
    document.body,
  );
}
