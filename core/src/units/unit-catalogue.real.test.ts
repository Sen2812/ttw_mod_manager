/**
 * Real-data check. Skipped unless WH3_DATA_DIR (`<game>/data`) is set.
 * Optional WH3_WORKSHOP_DIR (`.../workshop/content/1142710`) enables the mod test.
 *
 *   $env:WH3_DATA_DIR = "...\Total War WARHAMMER III\data"; npm test
 */
import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { loadBundledSchema } from "../db/schema";
import { PackFile } from "../pack-file";
import { buildUnitCatalogue } from "./unit-catalogue";
import { imageMimeType } from "./image-index";

const dataDir = process.env.WH3_DATA_DIR ?? "";
const workshopDir = process.env.WH3_WORKSHOP_DIR ?? "";

function findModWithUnits(): string | null {
  if (!workshopDir || !fs.existsSync(workshopDir)) return null;
  for (const folder of fs.readdirSync(workshopDir)) {
    const dir = path.join(workshopDir, folder);
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".pack"));
    } catch {
      continue;
    }
    for (const name of names) {
      try {
        const pack = PackFile.open(path.join(dir, name));
        const has = pack.entries.some((e) => e.name.toLowerCase().startsWith("db\\main_units_tables\\"));
        pack.close();
        if (has) return path.join(dir, name);
      } catch {
        // ignore
      }
    }
  }
  return null;
}

describe.skipIf(!dataDir)("unit catalogue on real data", () => {
  it("vanilla Swordsmen have sensible stats", () => {
    const schema = loadBundledSchema("wh3");
    const vanilla = path.join(dataDir, "db.pack");
    // db.pack as the "mod": every vanilla unit is touched by it.
    const catalogue = buildUnitCatalogue({ schema, dataDir, language: "en", focusPackPath: vanilla });
    try {
      const swordsmen = catalogue.units.find((u) => u.key === "wh_main_emp_inf_swordsmen");
      expect(swordsmen).toBeDefined();
      console.log(JSON.stringify(swordsmen, null, 1));
      expect(swordsmen!.name).toBe("Swordsmen");
      expect(swordsmen!.modelCount).toBeGreaterThan(40);
      expect(swordsmen!.stats.health).toBeGreaterThan(1000);
      expect(swordsmen!.stats.armour).toBeGreaterThan(0);
      expect(swordsmen!.icon).not.toBe("");
      const png = catalogue.images!.read(swordsmen!.icon)!;
      expect(png.subarray(1, 4).toString()).toBe("PNG");

      const handgunners = catalogue.units.find((u) => u.key === "wh_main_emp_inf_handgunners");
      console.log(JSON.stringify(handgunners?.missile), handgunners?.stats.health, handgunners?.modelCount);
      expect(handgunners?.missile?.range).toBeGreaterThan(100);

      const cannon = catalogue.units.find((u) => u.key === "wh_main_emp_art_great_cannon");
      expect(cannon?.modelCountField).toBe("num_engines");
      expect(cannon?.missile).not.toBeNull();

      const noIcon = catalogue.units.filter((u) => !u.icon || !imageMimeType(u.icon)).length;
      console.log(`vanilla units: ${catalogue.units.length}, without png icon: ${noIcon}, warnings: ${catalogue.warnings.length}`);
      expect(catalogue.units.length).toBeGreaterThan(1500);
    } finally {
      catalogue.close();
    }
  }, 120_000);

  const modPack = findModWithUnits();
  it.skipIf(!modPack)("a workshop mod lists its own units", () => {
    const schema = loadBundledSchema("wh3");
    const catalogue = buildUnitCatalogue({ schema, dataDir, language: "zh", focusPackPath: modPack! });
    try {
      console.log(path.basename(modPack!), catalogue.units.length, catalogue.warnings.slice(0, 5));
      expect(catalogue.units.length).toBeGreaterThan(0);
      console.log(JSON.stringify(catalogue.units.slice(0, 2), null, 1));
      expect(catalogue.units.every((u) => u.sourceChain.includes(path.basename(modPack!)))).toBe(true);
    } finally {
      catalogue.close();
    }
  }, 120_000);
});
