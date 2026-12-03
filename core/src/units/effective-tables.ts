/**
 * "Effective" DB rows: what the game sees after layering packs in load order.
 *
 * Packs are applied lowest priority first (vanilla, then dependencies, then the mod).
 * Rows are identified by the table's key fields; a later source replaces an earlier
 * one. Inside one pack, files load in name order and later rows replace earlier ones —
 * the same rule the game and RPFM use.
 */

import { PackFile } from "../pack-file";
import { CellValue, DecodedTable, dbTableName, decodeTable } from "../db/db-table";
import { SchemaIndex } from "../db/schema";

export type SourceRole = "vanilla" | "dependency" | "mod";

export interface SourceSpec {
  /** Display name, normally the pack file name. */
  name: string;
  path: string;
  role: SourceRole;
}

export type Values = Record<string, CellValue>;

export interface Candidate {
  values: Values;
  /** Index into the sources array (higher = higher priority). */
  sourceIndex: number;
  sourceName: string;
  fromVanilla: boolean;
  /** Entry file name inside the pack, e.g. `data__` or `!!my_units`. */
  internalName: string;
}

export interface EffectiveRows {
  /** table name -> row key -> winning candidate */
  tables: Map<string, Map<string, Candidate>>;
  /** table name -> row key -> every candidate, lowest priority first */
  chains: Map<string, Map<string, Candidate[]>>;
  sources: SourceSpec[];
  /** Tables that could not be decoded (unknown version, corrupt data). Never fatal. */
  warnings: string[];
}

function internalFileName(entryName: string): string {
  const parts = entryName.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] ?? "";
}

function compareInternal(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Row identity: the key fields of the decoded definition (all fields when none are flagged). */
function rowKey(table: DecodedTable, values: Values): string {
  const keyFields = table.definition.fields.filter((f) => f.isKey);
  const fields = keyFields.length > 0 ? keyFields : table.definition.fields.filter((f) => typeof f.type === "string");
  return fields.map((f) => String(values[f.name])).join("\u0001");
}

function toValues(table: DecodedTable, row: CellValue[]): Values {
  const values: Values = {};
  const fields = table.definition.fields;
  for (let i = 0; i < fields.length; i++) values[fields[i].name] = row[i];
  return values;
}

/**
 * Layer the requested tables from `sources` (lowest priority first).
 * Missing or unreadable packs and undecodable tables are reported in `warnings`.
 */
export function collectEffectiveRows(sources: SourceSpec[], schema: SchemaIndex, tableNames: Iterable<string>): EffectiveRows {
  const wanted = new Set(tableNames);
  const tables = new Map<string, Map<string, Candidate>>();
  const chains = new Map<string, Map<string, Candidate[]>>();
  for (const name of wanted) {
    tables.set(name, new Map());
    chains.set(name, new Map());
  }
  const warnings: string[] = [];

  sources.forEach((source, sourceIndex) => {
    let pack: PackFile;
    try {
      pack = PackFile.open(source.path);
    } catch (error) {
      warnings.push(`${source.name}: ${(error as Error).message}`);
      return;
    }
    try {
      const entries = pack.entries
        .filter((entry) => wanted.has(dbTableName(entry.name)))
        .sort((a, b) => compareInternal(internalFileName(a.name), internalFileName(b.name)));
      for (const entry of entries) {
        const tableName = dbTableName(entry.name);
        const definitions = schema.getDefinitions(tableName);
        if (!definitions) {
          warnings.push(`${source.name}: unknown table ${tableName}`);
          continue;
        }
        let decoded: DecodedTable;
        try {
          decoded = decodeTable(pack.read(entry), definitions);
        } catch (error) {
          warnings.push(`${source.name}: ${entry.name}: ${(error as Error).message}`);
          continue;
        }
        const winners = tables.get(tableName)!;
        const chain = chains.get(tableName)!;
        const internalName = internalFileName(entry.name);
        for (const row of decoded.rows) {
          const values = toValues(decoded, row);
          const key = rowKey(decoded, values);
          const candidate: Candidate = {
            values,
            sourceIndex,
            sourceName: source.name,
            fromVanilla: source.role === "vanilla",
            internalName,
          };
          winners.set(key, candidate); // sources and entries are visited lowest priority first
          const list = chain.get(key);
          if (list) list.push(candidate);
          else chain.set(key, [candidate]);
        }
      }
    } finally {
      pack.close();
    }
  });

  return { tables, chains, sources, warnings };
}

/** Convenience lookups used by the catalogue. */
export function rowOf(effective: EffectiveRows, table: string, key: string | null | undefined): Candidate | undefined {
  return key ? effective.tables.get(table)?.get(key) : undefined;
}
