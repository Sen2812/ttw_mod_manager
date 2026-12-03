/**
 * RPFM schema model + lazy loader.
 *
 * The WH3 schema is an ~11 MB RON document with ~1700 tables. Only a handful of
 * tables are ever needed per operation, so the loader first *indexes* where each
 * table's definition list lives (skipping bracket groups without building them)
 * and parses a table only when it is requested.
 */

import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import { RonEnum, RonParser, RonValue, ronGet } from "./ron";

/** Field types stored as a single value. */
export type ScalarFieldType =
  | "Boolean"
  | "F32"
  | "F64"
  | "I16"
  | "I32"
  | "I64"
  | "ColourRGB"
  | "StringU8"
  | "StringU16"
  | "OptionalI16"
  | "OptionalI32"
  | "OptionalI64"
  | "OptionalStringU8"
  | "OptionalStringU16";

/** A nested table: a row count followed by that many rows of `fields`. */
export interface SequenceFieldType {
  kind: "SequenceU16" | "SequenceU32";
  fields: FieldDefinition[];
}

export type FieldType = ScalarFieldType | SequenceFieldType;

export interface FieldDefinition {
  name: string;
  type: FieldType;
  isKey: boolean;
  /** Default as stored in the schema (a string), after applying schema patches. `null` = none. */
  defaultValue: string | null;
  isBitwise: number;
  /** Enum labels by numeric value; empty when the field is not an enum. */
  enumValues: Record<string, string>;
  isPartOfColour: number | null;
  /** `[table, column]` this field points at, if any. */
  reference: [string, string] | null;
}

export interface TableDefinition {
  version: number;
  fields: FieldDefinition[];
}

/** Schema file stem per game id (matches RPFM's `schema_<name>.ron`). */
export const SCHEMA_FILE_NAMES: Record<string, string> = {
  wh3: "wh3",
  wh2: "wh2",
  threeKingdoms: "3k",
  attila: "att",
  troy: "troy",
  pharaoh: "ph",
  dynasties: "ph_dyn",
  rome2: "rom2",
  shogun2: "sho2",
};

const MAX_SCHEMA_BYTES = 64 * 1024 * 1024;

function asString(value: RonValue | undefined, what: string): string {
  if (typeof value !== "string") throw new Error(`Invalid schema: ${what} is not a string`);
  return value;
}

function asNumber(value: RonValue | undefined, fallback = 0): number {
  return typeof value === "number" ? value : fallback;
}

function compactFields(list: RonValue | undefined, patches: RonValue | undefined): FieldDefinition[] {
  if (!Array.isArray(list)) throw new Error("Invalid schema: fields is not a list");
  return list.map((raw) => {
    const name = asString(ronGet(raw, "name"), "field name");
    const rawType = ronGet(raw, "field_type");
    if (!(rawType instanceof RonEnum)) throw new Error(`Invalid schema: field ${name} has no type`);
    let type: FieldType;
    if (rawType.name === "SequenceU16" || rawType.name === "SequenceU32") {
      type = { kind: rawType.name, fields: compactFields(ronGet(rawType.args[0], "fields"), undefined) };
    } else {
      type = rawType.name as ScalarFieldType;
    }
    const patched = ronGet(ronGet(patches, name), "default_value");
    const declared = ronGet(raw, "default_value");
    const enumRaw = ronGet(raw, "enum_values");
    const enumValues: Record<string, string> = {};
    if (enumRaw instanceof Map) {
      for (const [key, label] of enumRaw) enumValues[String(key)] = String(label);
    }
    const reference = ronGet(raw, "is_reference");
    return {
      name,
      type,
      isKey: ronGet(raw, "is_key") === true,
      defaultValue: typeof patched === "string" ? patched : typeof declared === "string" ? declared : null,
      isBitwise: asNumber(ronGet(raw, "is_bitwise")),
      enumValues,
      isPartOfColour: typeof ronGet(raw, "is_part_of_colour") === "number" ? (ronGet(raw, "is_part_of_colour") as number) : null,
      reference:
        Array.isArray(reference) && reference.length === 2 && typeof reference[0] === "string" && typeof reference[1] === "string"
          ? [reference[0], reference[1]]
          : null,
    };
  });
}

interface Slice {
  start: number;
}

/** Lazily parsed view over an RPFM schema document. */
export class SchemaIndex {
  private readonly definitions = new Map<string, Slice>();
  private readonly patches = new Map<string, Slice>();
  private readonly cache = new Map<string, TableDefinition[]>();

  constructor(private readonly source: string) {
    this.buildIndex();
  }

  private indexMap(parser: RonParser, target: Map<string, Slice>): void {
    parser.expect("{");
    while (!parser.accept("}")) {
      const key = parser.readString();
      parser.expect(":");
      parser.skipTrivia();
      target.set(key, { start: parser.pos });
      parser.skipBalanced();
      if (parser.peek() !== "}") parser.expect(",");
    }
  }

  private buildIndex(): void {
    const parser = new RonParser(this.source);
    parser.expect("(");
    let version: number | undefined;
    while (!parser.accept(")")) {
      const key = parser.readIdentifier();
      parser.expect(":");
      if (key === "definitions") this.indexMap(parser, this.definitions);
      else if (key === "patches") this.indexMap(parser, this.patches);
      else {
        const value = parser.readValue();
        if (key === "version") version = typeof value === "number" ? value : undefined;
      }
      if (parser.peek() !== ")") parser.expect(",");
    }
    if (version !== 5) throw new Error(`Unsupported schema format version: ${String(version)}`);
    if (this.definitions.size === 0) throw new Error("Schema has no table definitions");
  }

  /** All table names, e.g. `main_units_tables`. */
  tableNames(): string[] {
    return [...this.definitions.keys()];
  }

  hasTable(table: string): boolean {
    return this.definitions.has(table);
  }

  /** Every known version of a table (oldest first as stored), or `undefined` for unknown tables. */
  getDefinitions(table: string): TableDefinition[] | undefined {
    const cached = this.cache.get(table);
    if (cached) return cached;
    const slice = this.definitions.get(table);
    if (!slice) return undefined;

    const patchSlice = this.patches.get(table);
    const tablePatches = patchSlice ? new RonParser(this.source, patchSlice.start).readValue() : undefined;
    const list = new RonParser(this.source, slice.start).readValue();
    if (!Array.isArray(list) || list.length === 0) throw new Error(`Invalid schema for table ${table}`);
    const parsed = list.map((definition) => ({
      version: asNumber(ronGet(definition, "version")),
      fields: compactFields(ronGet(definition, "fields"), tablePatches),
    }));
    this.cache.set(table, parsed);
    return parsed;
  }

  /** The definition with the highest version for a table. */
  getLatest(table: string): TableDefinition | undefined {
    const all = this.getDefinitions(table);
    return all?.reduce((best, item) => (item.version > best.version ? item : best));
  }
}

/** Parse schema text into a lazy index. */
export function parseSchema(source: string): SchemaIndex {
  return new SchemaIndex(source);
}

/** Load a schema from a `.ron` or `.ron.gz` file. */
export function loadSchemaFile(file: string): SchemaIndex {
  let raw = fs.readFileSync(file);
  if (file.endsWith(".gz")) raw = zlib.gunzipSync(raw, { maxOutputLength: MAX_SCHEMA_BYTES });
  if (raw.length > MAX_SCHEMA_BYTES) throw new Error("Schema file is too large");
  return parseSchema(raw.toString("utf8"));
}

/** Default folder holding the bundled schema snapshots (`core/resources/schemas`). */
export function defaultSchemaDir(): string {
  return path.resolve(__dirname, "..", "..", "resources", "schemas");
}

/** Load the bundled schema snapshot for a game. Throws when none is bundled. */
export function loadBundledSchema(gameId: string, schemaDir: string = defaultSchemaDir()): SchemaIndex {
  const stem = SCHEMA_FILE_NAMES[gameId];
  if (!stem) throw new Error(`No schema mapping for game: ${gameId}`);
  const file = path.join(schemaDir, `schema_${stem}.ron.gz`);
  if (!fs.existsSync(file)) throw new Error(`Bundled schema not found: ${file}`);
  return loadSchemaFile(file);
}
