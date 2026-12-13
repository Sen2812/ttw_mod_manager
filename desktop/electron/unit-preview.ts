/**
 * Unit data for the renderer (Warhammer III only): the per-mod unit preview and the
 * unit encyclopedia (vanilla + every enabled mod). Decoding runs in `units-worker`;
 * this side validates requests, tracks sessions and serves art. Read-only.
 */

import * as fs from "fs";
import * as path from "path";
import { Worker } from "worker_threads";
import {
  sortByLoadOrder,
  type EncyclopediaRace,
  type EncyclopediaSkinArt,
  type EncyclopediaStatScale,
  type EncyclopediaStatTooltips,
  type EncyclopediaUnit,
  type EncyclopediaUnitSummary,
  type Mod,
} from "../../core/src";
import type { UnitImageBytes, UnitsWorkerRequest, UnitsWorkerResponse } from "./units-worker-protocol";

export type UnitPreviewErrorCode = "UNSUPPORTED_GAME" | "NO_GAME_PATH" | "MOD_NOT_FOUND" | "READ_FAILED";

export interface UnitPreviewResult {
  ok: boolean;
  error?: string;
  errorCode?: UnitPreviewErrorCode;
  units: EncyclopediaUnit[];
  warnings: string[];
  /** Vanilla skin paths for the shared unit panel; empty when the load failed. */
  art?: Partial<Record<EncyclopediaSkinArt, string>>;
  scale?: EncyclopediaStatScale;
}

/** Roster payload: summaries only. Full units stay in the worker until opened. */
export interface EncyclopediaData {
  races: EncyclopediaRace[];
  units: EncyclopediaUnitSummary[];
  scale: EncyclopediaStatScale;
  tooltips: EncyclopediaStatTooltips;
  art: Partial<Record<EncyclopediaSkinArt, string>>;
  sources: string[];
  warnings: string[];
}

export interface EncyclopediaResult {
  ok: boolean;
  error?: string;
  errorCode?: UnitPreviewErrorCode;
  data?: EncyclopediaData;
  /** Changes on every rebuild, so the renderer knows when cached art is stale. */
  generation?: number;
  /** Enabled mods that were read. */
  modCount?: number;
}

export interface UnitPreviewHost {
  gameId: () => string | undefined;
  /** Game `data` folder, if the game was found. */
  dataFolder: () => string | undefined;
  mods: () => Mod[];
  schemaDir: () => string;
  workerPath: () => string;
  log: (message: string) => void;
}

/** Image scope of the encyclopedia session; mod previews use `mod:<name>`. */
export const ENCYCLOPEDIA_SCOPE = "encyclopedia";
export const modScope = (modName: string): string => `mod:${modName}`;

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export class UnitPreviewService {
  private worker: Worker | null = null;
  private nextId = 1;
  private generation = 0;
  private readonly pending = new Map<number, Pending>();
  /** scope -> session key and the result it produced */
  private readonly sessions = new Map<string, { key: string; result: unknown }>();

  constructor(private readonly host: UnitPreviewHost) {}

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(this.host.workerPath());
    worker.on("message", (response: UnitsWorkerResponse) => {
      const entry = this.pending.get(response.id);
      if (!entry) return;
      this.pending.delete(response.id);
      if (response.ok) entry.resolve(response.result);
      else entry.reject(new Error(response.error));
    });
    const fail = (error: Error) => {
      this.host.log(`[units] worker stopped: ${error.message}`);
      for (const entry of this.pending.values()) entry.reject(error);
      this.pending.clear();
      this.sessions.clear();
      if (this.worker === worker) this.worker = null;
    };
    worker.on("error", fail);
    worker.on("exit", (code) => fail(new Error(`exit code ${code}`)));
    this.worker = worker;
    return worker;
  }

  private send<T>(request: DistributiveOmit<UnitsWorkerRequest, "id">): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      worker.postMessage({ ...request, id });
    });
  }

  /**
   * Every enabled pack in load order, which is what the game actually reads.
   * Text, art and rows from other enabled mods are visible even when not declared as dependencies.
   */
  private enabledLoadOrder(): string[] {
    return sortByLoadOrder(this.host.mods())
      .filter((m) => m.isEnabled && !m.isMovie && !!m.path && fs.existsSync(m.path))
      .map((m) => m.path);
  }

  /** Data folder when the current game is WH3 and its db.pack exists; otherwise an error code. */
  private gameData(): { dataDir: string } | { errorCode: UnitPreviewErrorCode; error: string } {
    if (this.host.gameId() !== "wh3") return { errorCode: "UNSUPPORTED_GAME", error: "Unit data supports Warhammer III only" };
    const dataDir = this.host.dataFolder();
    if (!dataDir || !fs.existsSync(path.join(dataDir, "db.pack"))) return { errorCode: "NO_GAME_PATH", error: "Game data folder not found" };
    return { dataDir };
  }

  private static stamp(file: string): string {
    try {
      const stat = fs.statSync(file);
      return `${file}:${stat.size}:${stat.mtimeMs}`;
    } catch {
      return `${file}:missing`;
    }
  }

  async load(modName: string, language: string): Promise<UnitPreviewResult> {
    const game = this.gameData();
    if ("errorCode" in game) return { ok: false, ...game, units: [], warnings: [] };
    const mod = this.host.mods().find((m) => m.name === modName);
    if (!mod?.path || !fs.existsSync(mod.path)) {
      return { ok: false, errorCode: "MOD_NOT_FOUND", error: `Mod pack not found: ${modName}`, units: [], warnings: [] };
    }
    const scope = modScope(modName);
    const loadOrder = this.enabledLoadOrder();
    const sessionKey = [UnitPreviewService.stamp(mod.path), language, ...loadOrder].join("|");
    const cached = this.sessions.get(scope);
    if (cached?.key === sessionKey) return cached.result as UnitPreviewResult;

    try {
      const data = await this.send<{
        units: EncyclopediaUnit[];
        warnings: string[];
        art: Partial<Record<EncyclopediaSkinArt, string>>;
        scale: EncyclopediaStatScale;
      }>({
        type: "modUnits",
        scope,
        sessionKey,
        schemaDir: this.host.schemaDir(),
        dataDir: game.dataDir,
        language,
        loadOrder,
        focusPackPath: mod.path,
      });
      const result: UnitPreviewResult = { ok: true, ...data };
      this.sessions.set(scope, { key: sessionKey, result });
      this.host.log(`[units] ${mod.name}: ${data.units.length} unit(s), ${data.warnings.length} warning(s)`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.host.log(`[units] failed for ${modName}: ${message}`);
      return { ok: false, errorCode: "READ_FAILED", error: message, units: [], warnings: [] };
    }
  }

  /** Units of vanilla + every enabled mod, as the game resolves them. Cached until the load order or files change. */
  async encyclopedia(language: string, force = false): Promise<EncyclopediaResult> {
    const game = this.gameData();
    if ("errorCode" in game) return { ok: false, ...game };
    const loadOrder = this.enabledLoadOrder();
    const sessionKey = [language, UnitPreviewService.stamp(path.join(game.dataDir, "db.pack")), ...loadOrder.map(UnitPreviewService.stamp)].join("|");
    const cached = this.sessions.get(ENCYCLOPEDIA_SCOPE);
    if (!force && cached?.key === sessionKey) return cached.result as EncyclopediaResult;

    const started = Date.now();
    try {
      const data = await this.send<EncyclopediaData>({
        type: "encyclopedia",
        scope: ENCYCLOPEDIA_SCOPE,
        sessionKey,
        schemaDir: this.host.schemaDir(),
        dataDir: game.dataDir,
        language,
        loadOrder,
      });
      const result: EncyclopediaResult = { ok: true, data, generation: ++this.generation, modCount: loadOrder.length };
      this.sessions.set(ENCYCLOPEDIA_SCOPE, { key: sessionKey, result });
      this.host.log(
        `[units] encyclopedia: ${data.units.length} unit(s) from ${loadOrder.length} mod(s) in ${Date.now() - started} ms, ${data.warnings.length} warning(s)`,
      );
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.host.log(`[units] encyclopedia failed: ${message}`);
      return { ok: false, errorCode: "READ_FAILED", error: message };
    }
  }

  /** Full unit for the detail panel; null when the encyclopedia session has no such key. */
  async encyclopediaUnit(key: string): Promise<EncyclopediaUnit | null> {
    if (!key || !this.sessions.has(ENCYCLOPEDIA_SCOPE)) return null;
    try {
      return await this.send<EncyclopediaUnit | null>({ type: "encyclopediaUnit", scope: ENCYCLOPEDIA_SCOPE, key });
    } catch {
      return null;
    }
  }

  /**
   * Raw image bytes for preload to turn into a blob URL.
   * Avoids shipping huge base64 data-URL strings across IPC on every roster card.
   */
  async image(scope: string, imagePath: string): Promise<UnitImageBytes | null> {
    if (!this.sessions.has(scope)) return null;
    try {
      const payload = await this.send<UnitImageBytes | null>({ type: "image", scope, path: imagePath });
      if (!payload?.mime || !payload.data?.byteLength) return null;
      return { mime: payload.mime, data: payload.data };
    } catch {
      return null;
    }
  }

  release(scope?: string): void {
    if (scope) this.sessions.delete(scope);
    else this.sessions.clear();
    if (this.worker) void this.send({ type: "release", scope }).catch(() => undefined);
  }

  dispose(): void {
    void this.worker?.terminate();
    this.worker = null;
  }
}
