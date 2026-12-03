/**
 * Validation against a real Warhammer III installation.
 * Skipped unless WH3_DATA_DIR points at `<game>/data` (read-only; nothing is modified).
 *
 *   $env:WH3_DATA_DIR = "D:\Steam\steamapps\common\Total War WARHAMMER III\data"; npm test
 */
import * as fs from "fs";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PackFile } from "../pack-file";
import { dbTableName, decodeTable, encodeTable, tableRecords } from "./db-table";
import { loadBundledSchema } from "./schema";

const dataDir = process.env.WH3_DATA_DIR ?? "";
const dbPack = path.join(dataDir, "db.pack");
const available = Boolean(dataDir) && fs.existsSync(dbPack);

describe.skipIf(!available)("real WH3 db.pack", () => {
  // Opened lazily: skipIf still runs this callback, so nothing may touch the game files here.
  let schema: ReturnType<typeof loadBundledSchema>;
  let pack: PackFile;
  beforeAll(() => {
    schema = loadBundledSchema("wh3");
    pack = PackFile.open(dbPack);
  });
  afterAll(() => pack?.close());

  it("reads the index with sane values", () => {
    expect(pack.layout.magic).toBe("PFH5");
    expect(pack.entries.length).toBeGreaterThan(500);
    expect(pack.entries.some((e) => dbTableName(e.name) === "main_units_tables")).toBe(true);
  });

  it("decodes the unit tables and finds a known vanilla unit", () => {
    const entry = pack.list("db/main_units_tables/")[0];
    const table = decodeTable(pack.read(entry), schema.getDefinitions("main_units_tables")!);
    const records = tableRecords(table);
    expect(records.length).toBeGreaterThan(500);
    const swordsmen = records.find((r) => r.unit === "wh_main_emp_inf_swordsmen");
    expect(swordsmen).toBeDefined();
    expect(typeof swordsmen!.land_unit).toBe("string");
  });

  it("decodes every table that has a schema entry, and re-encodes them byte-for-byte", () => {
    let decoded = 0;
    let identical = 0;
    const failures: string[] = [];
    // The bundled schema is a snapshot; a game patch can add table versions it does not know yet.
    const newerThanSchema: string[] = [];
    for (const entry of pack.entries) {
      const table = dbTableName(entry.name);
      const definitions = table ? schema.getDefinitions(table) : undefined;
      if (!definitions) continue;
      const payload = pack.read(entry);
      try {
        const result = decodeTable(payload, definitions);
        decoded++;
        const again = encodeTable(result.rows, result.definition, {
          guid: result.header.guid,
          mysteriousByte: result.header.mysteriousByte,
        });
        if (again.equals(payload)) identical++;
      } catch (error) {
        const message = `${entry.name}: ${(error as Error).message}`;
        if (/No definition for table version/.test(message)) newerThanSchema.push(message);
        else failures.push(message);
      }
    }
    console.log(
      `decoded ${decoded}, byte-identical re-encode ${identical}, newer than schema ${newerThanSchema.length}, failures ${failures.length}`,
    );
    if (newerThanSchema.length) console.log(newerThanSchema.join("\n"));
    if (failures.length) console.log(failures.slice(0, 15).join("\n"));
    expect(decoded).toBeGreaterThan(400);
    expect(identical).toBe(decoded);
    expect(failures).toEqual([]);
  });
});

const uiPack = path.join(dataDir, "ui.pack");
describe.skipIf(!available || !fs.existsSync(uiPack))("real WH3 ui.pack (large, compressed entries)", () => {
  it("opens quickly and decompresses images to valid files", () => {
    const started = Date.now();
    const pack = PackFile.open(uiPack);
    const openMs = Date.now() - started;
    const pngs = pack.entries.filter((e) => e.name.toLowerCase().startsWith("ui\\units\\icons\\") && e.name.toLowerCase().endsWith(".png"));
    const compressed = pngs.filter((e) => e.compressed).length;
    console.log(`ui.pack: ${pack.entries.length} entries, opened in ${openMs} ms, ${pngs.length} unit icons (${compressed} compressed)`);
    expect(pngs.length).toBeGreaterThan(100);
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    let checked = 0;
    for (const entry of pngs.slice(0, 150)) {
      const data = pack.read(entry);
      expect(data.subarray(0, 4).equals(PNG), entry.name).toBe(true);
      checked++;
    }
    console.log(`verified ${checked} icons decode to PNG`);
    pack.close();
  });
});
