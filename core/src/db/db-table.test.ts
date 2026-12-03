import { describe, expect, it } from "vitest";
import {
  DbDecodeError,
  type DbRow,
  dbTableName,
  decodeTable,
  encodeTable,
  readDbHeader,
  rowToRecord,
  tableRecords,
} from "./db-table";
import { FieldDefinition, FieldType, TableDefinition } from "./schema";

function field(name: string, type: FieldType): FieldDefinition {
  return { name, type, isKey: false, defaultValue: null, isBitwise: 0, enumValues: {}, isPartOfColour: null, reference: null };
}

const ALL_TYPES: TableDefinition = {
  version: 3,
  fields: [
    field("key", "StringU8"),
    field("wide", "StringU16"),
    field("flag", "Boolean"),
    field("small", "I16"),
    field("count", "I32"),
    field("huge", "I64"),
    field("ratio", "F32"),
    field("precise", "F64"),
    field("colour", "ColourRGB"),
    field("opt_int", "OptionalI32"),
    field("opt_text", "OptionalStringU8"),
    field("opt_wide", "OptionalStringU16"),
    {
      ...field("children", { kind: "SequenceU16", fields: [field("name", "StringU8"), field("on", "Boolean")] }),
    },
  ],
};

const ROW: DbRow = [
  "wh_main_emp_inf_swordsmen",
  "你好 😀",
  true,
  -12,
  123456,
  9007199254740993n, // beyond Number.MAX_SAFE_INTEGER
  0.5,
  Math.PI,
  0x0504ff,
  42,
  "optional",
  "",
  [["a", true], ["b", false]],
];

describe("encodeTable / decodeTable", () => {
  it("round-trips every supported field type", () => {
    const encoded = encodeTable([[...ROW]], ALL_TYPES);
    const decoded = decodeTable(encoded, [ALL_TYPES]);
    expect(decoded.header.version).toBe(3);
    expect(decoded.header.rowCount).toBe(1);
    expect(decoded.rows[0]).toEqual([...ROW]);
    expect(rowToRecord(decoded.definition, decoded.rows[0]).wide).toBe("你好 😀");
    expect(tableRecords(decoded)).toHaveLength(1);
  });

  it("returns small I64 values as numbers and large ones as bigint", () => {
    const def: TableDefinition = { version: 1, fields: [field("n", "I64")] };
    const decoded = decodeTable(encodeTable([[5], [9007199254740993n]], def), [def]);
    expect(decoded.rows).toEqual([[5], [9007199254740993n]]);
  });

  it("preserves the GUID and header flag when re-encoding", () => {
    const first = decodeTable(encodeTable([[...ROW]], ALL_TYPES, { mysteriousByte: 1 }), [ALL_TYPES]);
    expect(first.header.guid).not.toBeNull();
    const second = decodeTable(
      encodeTable(first.rows, ALL_TYPES, { guid: first.header.guid, mysteriousByte: first.header.mysteriousByte }),
      [ALL_TYPES],
    );
    expect(second.header.guid!.equals(first.header.guid!)).toBe(true);
    expect(second.header.mysteriousByte).toBe(1);
  });

  it("writes no version marker for version <= 0 and reads it back as version 0", () => {
    const def: TableDefinition = { version: 0, fields: [field("a", "I32")] };
    const encoded = encodeTable([[7]], def);
    const header = readDbHeader(encoded);
    expect(header.version).toBe(0);
    expect(decodeTable(encoded, [def]).rows).toEqual([[7]]);
  });

  it("selects the exact version for versioned tables", () => {
    const v1: TableDefinition = { version: 1, fields: [field("a", "I32")] };
    const v2: TableDefinition = { version: 2, fields: [field("a", "I32"), field("b", "I32")] };
    const decoded = decodeTable(encodeTable([[1, 2]], v2), [v1, v2]);
    expect(decoded.definition).toBe(v2);
    expect(() => decodeTable(encodeTable([[1]], v1), [v2])).toThrow(/No definition for table version 1/);
  });

  it("tries each historical layout for unversioned tables and requires full consumption", () => {
    const old: TableDefinition = { version: -1, fields: [field("a", "I32"), field("b", "I32")] };
    const newer: TableDefinition = { version: 0, fields: [field("a", "I32")] };
    const payload = encodeTable([[1, 2], [3, 4]], old);
    expect(decodeTable(payload, [newer, old]).definition).toBe(old);
    expect(() => decodeTable(payload, [newer])).toThrow(DbDecodeError);
  });

  it("rejects truncated data, trailing bytes and absurd row counts", () => {
    const encoded = encodeTable([[...ROW]], ALL_TYPES);
    expect(() => decodeTable(encoded.subarray(0, encoded.length - 3), [ALL_TYPES])).toThrow(DbDecodeError);
    expect(() => decodeTable(Buffer.concat([encoded, Buffer.from([0])]), [ALL_TYPES])).toThrow(/trailing/);
    const forged = Buffer.from(encoded);
    forged.writeUInt32LE(0x7fffffff, readDbHeader(encoded).dataOffset - 4);
    expect(() => decodeTable(forged, [ALL_TYPES])).toThrow(/Row count/);
  });

  it("rejects duplicate markers and invalid booleans", () => {
    const encoded = encodeTable([[1]], { version: 1, fields: [field("flag", "Boolean")] });
    const guid = readDbHeader(encoded).guid!;
    expect(() => readDbHeader(Buffer.concat([guid, encoded]))).toThrow(/Duplicate GUID/);
    const bad = Buffer.from(encoded);
    bad[bad.length - 1] = 2;
    expect(() => decodeTable(bad, [{ version: 1, fields: [field("flag", "Boolean")] }])).toThrow(/Invalid boolean/);
  });

  it("encodes an empty table", () => {
    const def: TableDefinition = { version: 1, fields: [field("a", "I32")] };
    expect(decodeTable(encodeTable([], def), [def]).rows).toEqual([]);
  });
});

describe("dbTableName", () => {
  it("extracts the table from db entry paths", () => {
    expect(dbTableName("db\\main_units_tables\\data__")).toBe("main_units_tables");
    expect(dbTableName("DB/land_units_tables/x")).toBe("land_units_tables");
    expect(dbTableName("text\\db\\foo.loc")).toBe("");
    expect(dbTableName("db\\only_two")).toBe("");
  });
});
