import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import { describe, expect, it } from "vitest";
import { defaultSchemaDir, loadBundledSchema, parseSchema } from "./schema";

const FIELD = (name: string, type: string, extra = "") => `(
  name: "${name}", field_type: ${type}, is_key: false, default_value: ${extra || "None"},
  is_filename: false, filename_relative_path: None, is_reference: None, lookup: None,
  description: "", ca_order: 0, is_bitwise: 0, enum_values: {}, is_part_of_colour: None,
)`;

const SAMPLE = `(
  version: 5,
  definitions: {
    "alpha_tables": [
      (version: 1, fields: [${FIELD("key", "StringU8")}, ${FIELD("value", "I32", 'Some("7")')}], localised_fields: [], localised_key_order: []),
      (version: 2, fields: [${FIELD("key", "StringU8")}, ${FIELD("amount", "F32", 'Some("1.5")')},
        ${FIELD("rows", "SequenceU16((version: 0, fields: [" + FIELD("inner", "Boolean") + "], localised_fields: [], localised_key_order: []))")}], localised_fields: [], localised_key_order: []),
    ],
    "beta_tables": [
      (version: 0, fields: [${FIELD("note", "OptionalStringU8")}], localised_fields: [], localised_key_order: []),
    ],
  },
  patches: {
    "alpha_tables": { "amount": { "default_value": "9" } },
  },
)`;

describe("SchemaIndex", () => {
  it("indexes tables and parses them lazily", () => {
    const schema = parseSchema(SAMPLE);
    expect(schema.tableNames()).toEqual(["alpha_tables", "beta_tables"]);
    expect(schema.hasTable("alpha_tables")).toBe(true);
    expect(schema.getDefinitions("missing")).toBeUndefined();
    const alpha = schema.getDefinitions("alpha_tables")!;
    expect(alpha.map((d) => d.version)).toEqual([1, 2]);
    expect(schema.getLatest("alpha_tables")!.version).toBe(2);
    expect(schema.getDefinitions("alpha_tables")).toBe(alpha); // cached
  });

  it("applies schema patches to defaults and keeps declared defaults otherwise", () => {
    const schema = parseSchema(SAMPLE);
    const [v1, v2] = schema.getDefinitions("alpha_tables")!;
    expect(v1.fields.find((f) => f.name === "value")!.defaultValue).toBe("7");
    expect(v2.fields.find((f) => f.name === "amount")!.defaultValue).toBe("9"); // patched
    expect(v2.fields.find((f) => f.name === "key")!.defaultValue).toBeNull();
  });

  it("parses nested sequence definitions", () => {
    const rows = parseSchema(SAMPLE).getLatest("alpha_tables")!.fields.find((f) => f.name === "rows")!;
    expect(rows.type).toEqual({ kind: "SequenceU16", fields: [expect.objectContaining({ name: "inner", type: "Boolean" })] });
  });

  it("rejects wrong format versions and empty schemas", () => {
    expect(() => parseSchema("(version: 4, definitions: {\"a\": []}, patches: {})")).toThrow(/format version/);
    expect(() => parseSchema("(version: 5, definitions: {}, patches: {})")).toThrow(/no table definitions/);
  });
});

describe("bundled WH3 schema", () => {
  const dir = defaultSchemaDir();
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).games.wh3;

  it("matches the recorded checksum", () => {
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, manifest.file)));
    expect(crypto.createHash("sha256").update(raw).digest("hex")).toBe(manifest.sha256);
  });

  it("indexes every table and parses the unit tables", () => {
    const schema = loadBundledSchema("wh3");
    expect(schema.tableNames().length).toBe(manifest.table_count);
    const main = schema.getLatest("main_units_tables")!;
    expect(main.fields.some((f) => f.name === "land_unit")).toBe(true);
    const land = schema.getLatest("land_units_tables")!;
    expect(land.fields.some((f) => f.name === "key" && f.isKey)).toBe(true);
  });

  it("throws for games without a bundled schema", () => {
    expect(() => loadBundledSchema("unknownGame")).toThrow(/No schema mapping/);
    expect(() => loadBundledSchema("wh2")).toThrow(/Bundled schema not found/);
  });
});
