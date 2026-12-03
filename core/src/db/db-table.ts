/**
 * Binary codec for Total War DB tables (`db/<table_name>/<file>` entries).
 *
 * Layout (little endian):
 *   [GUID  marker FD FE FC FF][u16 length][length * UTF-16 code units]   optional
 *   [VERSION marker FC FD FE FF][i32 version]                             optional
 *   [u8 "mysterious byte" 0|1][u32 row count][rows...]
 *
 * Tables without a version marker report version 0. Because several historical
 * layouts share that version, a decode is only accepted when every row decodes and
 * the whole payload is consumed.
 */

import { randomUUID } from "crypto";
import { FieldDefinition, FieldType, TableDefinition } from "./schema";

const GUID_MARKER = Buffer.from([0xfd, 0xfe, 0xfc, 0xff]);
const VERSION_MARKER = Buffer.from([0xfc, 0xfd, 0xfe, 0xff]);

/** A decoded cell. Sequence fields hold their nested rows. */
export type CellValue = string | number | boolean | bigint | CellValue[][];
export type DbRow = CellValue[];

export interface DbHeader {
  /** 0 when the table has no version marker. */
  version: number;
  /** The GUID block exactly as stored (marker + length + chars), or null. */
  guid: Buffer | null;
  mysteriousByte: number;
  rowCount: number;
  /** Offset of the first row. */
  dataOffset: number;
}

export interface DecodedTable {
  definition: TableDefinition;
  header: DbHeader;
  rows: DbRow[];
}

export class DbDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbDecodeError";
  }
}

/** Table name of a `db/<table>/<file>` entry path, or "" when it is not a DB entry. */
export function dbTableName(entryName: string): string {
  const parts = entryName.replace(/\\/g, "/").split("/");
  return parts.length >= 3 && parts[0].toLowerCase() === "db" ? parts[1] : "";
}

class Cursor {
  pos = 0;
  constructor(readonly data: Buffer) {}

  need(size: number): void {
    if (size < 0 || this.pos + size > this.data.length) throw new DbDecodeError("Unexpected end of table data");
  }

  u8(): number {
    this.need(1);
    return this.data[this.pos++];
  }

  u16(): number {
    this.need(2);
    const v = this.data.readUInt16LE(this.pos);
    this.pos += 2;
    return v;
  }

  u32(): number {
    this.need(4);
    const v = this.data.readUInt32LE(this.pos);
    this.pos += 4;
    return v;
  }

  i16(): number {
    this.need(2);
    const v = this.data.readInt16LE(this.pos);
    this.pos += 2;
    return v;
  }

  i32(): number {
    this.need(4);
    const v = this.data.readInt32LE(this.pos);
    this.pos += 4;
    return v;
  }

  i64(): number | bigint {
    this.need(8);
    const v = this.data.readBigInt64LE(this.pos);
    this.pos += 8;
    return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
  }

  f32(): number {
    this.need(4);
    const v = this.data.readFloatLE(this.pos);
    this.pos += 4;
    return v;
  }

  f64(): number {
    this.need(8);
    const v = this.data.readDoubleLE(this.pos);
    this.pos += 8;
    return v;
  }

  string(unitBytes: 1 | 2): string {
    const length = this.u16();
    const bytes = length * unitBytes;
    this.need(bytes);
    const text = this.data.toString(unitBytes === 2 ? "utf16le" : "utf8", this.pos, this.pos + bytes);
    this.pos += bytes;
    return text;
  }

  bool(): boolean {
    const v = this.u8();
    if (v > 1) throw new DbDecodeError("Invalid boolean value");
    return v === 1;
  }
}

/** Parse the table header without needing a schema. */
export function readDbHeader(data: Buffer): DbHeader {
  const cursor = new Cursor(data);
  let version = 0;
  let guid: Buffer | null = null;
  let seenGuid = false;
  let seenVersion = false;
  for (;;) {
    if (cursor.pos + 4 > data.length) break;
    const marker = data.subarray(cursor.pos, cursor.pos + 4);
    const isGuid = marker.equals(GUID_MARKER);
    if (!isGuid && !marker.equals(VERSION_MARKER)) break;
    cursor.pos += 4;
    if (isGuid) {
      if (seenGuid) throw new DbDecodeError("Duplicate GUID marker");
      seenGuid = true;
      const length = cursor.u16();
      const start = cursor.pos - 6;
      cursor.need(length * 2);
      cursor.pos += length * 2;
      guid = Buffer.from(data.subarray(start, cursor.pos));
    } else {
      if (seenVersion) throw new DbDecodeError("Duplicate version marker");
      seenVersion = true;
      version = cursor.i32();
    }
  }
  const mysteriousByte = cursor.u8();
  if (mysteriousByte > 1) throw new DbDecodeError("Invalid header flag");
  const rowCount = cursor.u32();
  return { version, guid, mysteriousByte, rowCount, dataOffset: cursor.pos };
}

function readValue(cursor: Cursor, type: FieldType): CellValue {
  if (typeof type === "object") {
    const count = type.kind === "SequenceU16" ? cursor.u16() : cursor.u32();
    return readRows(cursor, type.fields, count);
  }
  switch (type) {
    case "Boolean": return cursor.bool();
    case "I16": return cursor.i16();
    case "I32": return cursor.i32();
    case "I64": return cursor.i64();
    case "F32": return cursor.f32();
    case "F64": return cursor.f64();
    case "ColourRGB": return cursor.u32();
    case "StringU8": return cursor.string(1);
    case "StringU16": return cursor.string(2);
    case "OptionalI16":
    case "OptionalI32":
    case "OptionalI64": {
      cursor.bool(); // presence flag; the integer is always stored
      return readValue(cursor, type.slice("Optional".length) as FieldType);
    }
    case "OptionalStringU8":
    case "OptionalStringU16":
      return cursor.bool() ? readValue(cursor, type.slice("Optional".length) as FieldType) : "";
    default:
      throw new DbDecodeError(`Unsupported field type: ${String(type)}`);
  }
}

function readRows(cursor: Cursor, fields: FieldDefinition[], count: number): DbRow[] {
  // Every field consumes at least one byte, which bounds loops on corrupt counts.
  if (count > 0 && (fields.length === 0 || count * fields.length > cursor.data.length - cursor.pos)) {
    throw new DbDecodeError("Row count does not fit the table data");
  }
  const rows: DbRow[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const row: DbRow = new Array(fields.length);
    for (let f = 0; f < fields.length; f++) row[f] = readValue(cursor, fields[f].type);
    rows[i] = row;
  }
  return rows;
}

/** Decode with one specific definition; throws unless the payload is consumed exactly. */
export function decodeWithDefinition(data: Buffer, definition: TableDefinition): DecodedTable {
  const header = readDbHeader(data);
  const cursor = new Cursor(data);
  cursor.pos = header.dataOffset;
  const rows = readRows(cursor, definition.fields, header.rowCount);
  if (cursor.pos !== data.length) throw new DbDecodeError("Table has trailing bytes for this definition");
  return { definition, header, rows };
}

/**
 * Decode a table, picking the matching definition: an exact version match, or — for
 * unversioned tables — the first historical layout (version <= 0) that decodes fully.
 */
export function decodeTable(data: Buffer, definitions: TableDefinition[]): DecodedTable {
  const header = readDbHeader(data);
  const candidates =
    header.version > 0
      ? definitions.filter((d) => d.version === header.version)
      : definitions.filter((d) => d.version <= 0);
  if (candidates.length === 0) {
    throw new DbDecodeError(`No definition for table version ${header.version}`);
  }
  let lastError: unknown;
  for (const definition of candidates) {
    try {
      return decodeWithDefinition(data, definition);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new DbDecodeError("Cannot decode table");
}

function writeString(type: "StringU8" | "StringU16", value: string): Buffer {
  const body = Buffer.from(value, type === "StringU16" ? "utf16le" : "utf8");
  const units = type === "StringU16" ? body.length / 2 : body.length;
  if (units > 0xffff) throw new Error("String is too long for a DB table");
  const head = Buffer.alloc(2);
  head.writeUInt16LE(units, 0);
  return Buffer.concat([head, body]);
}

function writeNumber(type: "I16" | "I32" | "I64" | "F32" | "F64" | "ColourRGB", value: CellValue): Buffer {
  let buffer: Buffer;
  switch (type) {
    case "I16": buffer = Buffer.alloc(2); buffer.writeInt16LE(Number(value)); break;
    case "I32": buffer = Buffer.alloc(4); buffer.writeInt32LE(Number(value)); break;
    case "I64": buffer = Buffer.alloc(8); buffer.writeBigInt64LE(BigInt(value as number | bigint)); break;
    case "F32": buffer = Buffer.alloc(4); buffer.writeFloatLE(Number(value)); break;
    case "F64": buffer = Buffer.alloc(8); buffer.writeDoubleLE(Number(value)); break;
    case "ColourRGB": buffer = Buffer.alloc(4); buffer.writeUInt32LE(Number(value)); break;
  }
  return buffer;
}

function writeValue(value: CellValue, type: FieldType): Buffer {
  if (typeof type === "object") {
    const rows = value as DbRow[];
    const head = Buffer.alloc(type.kind === "SequenceU16" ? 2 : 4);
    if (type.kind === "SequenceU16") head.writeUInt16LE(rows.length);
    else head.writeUInt32LE(rows.length);
    return Buffer.concat([head, ...rows.map((row) => writeRow(row, type.fields))]);
  }
  switch (type) {
    case "Boolean": return Buffer.from([value ? 1 : 0]);
    case "I16": case "I32": case "I64": case "F32": case "F64": case "ColourRGB":
      return writeNumber(type, value);
    case "StringU8": case "StringU16":
      return writeString(type, String(value));
    case "OptionalI16": case "OptionalI32": case "OptionalI64":
      return Buffer.concat([Buffer.from([1]), writeValue(value, type.slice("Optional".length) as FieldType)]);
    case "OptionalStringU8": case "OptionalStringU16":
      return value === ""
        ? Buffer.from([0])
        : Buffer.concat([Buffer.from([1]), writeValue(value, type.slice("Optional".length) as FieldType)]);
    default:
      throw new Error(`Unsupported field type: ${String(type)}`);
  }
}

function writeRow(row: DbRow, fields: FieldDefinition[]): Buffer {
  if (row.length !== fields.length) throw new Error("Row does not match the definition field count");
  return Buffer.concat(row.map((value, index) => writeValue(value, fields[index].type)));
}

export interface EncodeOptions {
  /** GUID block to keep (as returned in `DbHeader.guid`). A fresh GUID is generated when absent. */
  guid?: Buffer | null;
  mysteriousByte?: number;
}

/** Serialise rows with a definition. Versioned definitions (> 0) get a version marker. */
export function encodeTable(rows: DbRow[], definition: TableDefinition, options: EncodeOptions = {}): Buffer {
  let guid = options.guid ?? null;
  if (!guid) {
    const text = Buffer.from(randomUUID(), "utf16le");
    const head = Buffer.alloc(2);
    head.writeUInt16LE(text.length / 2);
    guid = Buffer.concat([GUID_MARKER, head, text]);
  }
  const parts: Buffer[] = [guid];
  if (definition.version > 0) {
    const version = Buffer.alloc(4);
    version.writeInt32LE(definition.version);
    parts.push(VERSION_MARKER, version);
  }
  const tail = Buffer.alloc(5);
  tail[0] = options.mysteriousByte ?? 0;
  tail.writeUInt32LE(rows.length, 1);
  parts.push(tail, ...rows.map((row) => writeRow(row, definition.fields)));
  return Buffer.concat(parts);
}

/** A row as a `{ fieldName: value }` record. */
export function rowToRecord(definition: TableDefinition, row: DbRow): Record<string, CellValue> {
  const record: Record<string, CellValue> = {};
  definition.fields.forEach((field, index) => {
    record[field.name] = row[index];
  });
  return record;
}

/** All rows of a decoded table as records. */
export function tableRecords(table: DecodedTable): Record<string, CellValue>[] {
  return table.rows.map((row) => rowToRecord(table.definition, row));
}
