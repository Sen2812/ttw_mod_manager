/**
 * Worker thread for unit data (Warhammer III). Decoding DB tables, loc and image
 * indexes takes seconds, so it runs here instead of blocking the main process.
 *
 * Sessions are kept per scope (`mod:<name>` for the mod preview, `encyclopedia`)
 * so their art can be served later without decoding again. The encyclopedia keeps
 * full units in the worker and only ships roster summaries over IPC.
 */

import { parentPort } from "worker_threads";
import {
  buildEncyclopedia,
  buildModUnitPanel,
  buildUnitCatalogue,
  encyclopediaStatScale,
  imageMimeType,
  loadBundledSchema,
  summarizeEncyclopediaUnit,
  trimEncyclopediaUnit,
  type EncyclopediaUnit,
  type ImageIndex,
  type SchemaIndex,
} from "../../core/src";
import type { UnitImageBytes, UnitsWorkerRequest, UnitsWorkerResponse } from "./units-worker-protocol";

interface Session {
  key: string;
  images: ImageIndex | null;
  /** Full encyclopedia units by key; only set for the encyclopedia scope. */
  unitsByKey?: Map<string, EncyclopediaUnit>;
  close(): void;
}

const sessions = new Map<string, Session>();
let schema: { dir: string; index: SchemaIndex } | null = null;

function schemaFor(dir: string): SchemaIndex {
  if (schema?.dir !== dir) schema = { dir, index: loadBundledSchema("wh3", dir) };
  return schema.index;
}

function release(scope?: string): void {
  for (const [key, session] of sessions) {
    if (scope && key !== scope) continue;
    session.close();
    sessions.delete(key);
  }
}

function handle(request: UnitsWorkerRequest): unknown {
  switch (request.type) {
    case "modUnits": {
      release(request.scope);
      const catalogue = buildUnitCatalogue({
        schema: schemaFor(request.schemaDir),
        dataDir: request.dataDir,
        language: request.language,
        focusPackPath: request.focusPackPath,
        loadOrder: request.loadOrder,
      });
      const panel = buildModUnitPanel(catalogue.units, catalogue.images);
      sessions.set(request.scope, { key: request.sessionKey, images: catalogue.images, close: catalogue.close });
      return {
        units: panel.units,
        art: panel.art,
        scale: encyclopediaStatScale(),
        warnings: catalogue.warnings,
      };
    }
    case "encyclopedia": {
      release(request.scope);
      const encyclopedia = buildEncyclopedia({
        schema: schemaFor(request.schemaDir),
        dataDir: request.dataDir,
        language: request.language,
        loadOrder: request.loadOrder,
      });
      const unitsByKey = new Map(encyclopedia.units.map((unit) => [unit.key, unit]));
      sessions.set(request.scope, {
        key: request.sessionKey,
        images: encyclopedia.images,
        unitsByKey,
        close: encyclopedia.close,
      });
      return {
        races: encyclopedia.races,
        art: encyclopedia.art,
        sources: encyclopedia.sources,
        warnings: encyclopedia.warnings,
        scale: encyclopediaStatScale(encyclopedia.units),
        tooltips: encyclopedia.tooltips,
        units: encyclopedia.units.map(summarizeEncyclopediaUnit),
      };
    }
    case "encyclopediaUnit": {
      const unit = sessions.get(request.scope)?.unitsByKey?.get(request.key);
      return unit ? trimEncyclopediaUnit(unit) : null;
    }
    case "image": {
      const images = sessions.get(request.scope)?.images;
      const mime = imageMimeType(request.path);
      if (!images || !mime) return null;
      const data = images.read(request.path);
      if (!data) return null;
      // Own ArrayBuffer so we can transfer it; Node Buffers often share a pooled slab.
      const bytes = new Uint8Array(data.byteLength);
      bytes.set(data);
      const result: UnitImageBytes = { mime, data: bytes };
      return result;
    }
    case "release":
      release(request.scope);
      return null;
  }
}

parentPort?.on("message", (request: UnitsWorkerRequest) => {
  let response: UnitsWorkerResponse;
  try {
    response = { id: request.id, ok: true, result: handle(request) };
  } catch (error) {
    response = { id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  // Do not transfer the image ArrayBuffer: a transferred buffer has caused empty/corrupt
  // payloads for some cards by the time main encodes the data URL.
  parentPort?.postMessage(response);
});