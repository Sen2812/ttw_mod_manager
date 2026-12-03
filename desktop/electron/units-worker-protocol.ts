/** Messages between the main process and `units-worker`. */

interface BuildRequest {
  id: number;
  scope: string;
  /** Identity of the inputs; the main process skips the worker when it matches the cached session. */
  sessionKey: string;
  schemaDir: string;
  dataDir: string;
  language: string;
  /** Enabled packs in load order, lowest priority first. */
  loadOrder: string[];
}

export type UnitsWorkerRequest =
  | (BuildRequest & { type: "modUnits"; focusPackPath: string })
  | (BuildRequest & { type: "encyclopedia" })
  | { id: number; type: "encyclopediaUnit"; scope: string; key: string }
  | { id: number; type: "image"; scope: string; path: string }
  | { id: number; type: "release"; scope?: string };

/** PNG/DDS bytes for the renderer; smaller and cheaper to clone than a base64 data URL. */
export interface UnitImageBytes {
  mime: string;
  data: Uint8Array;
}

export type UnitsWorkerResponse = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };
