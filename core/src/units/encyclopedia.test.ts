import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CellValue, encodeTable } from "../db/db-table";
import { encodeLoc } from "../db/loc-file";
import { SchemaIndex, TableDefinition, loadBundledSchema } from "../db/schema";
import { buildPfh5Pack } from "../pack-file";
import { buildEncyclopedia, buildModUnitPanel, UNASSIGNED_RACE } from "./encyclopedia";
import { baseUnitKeys } from "./art-rules";
import type { UnitInfo } from "./unit-catalogue";

let schema: SchemaIndex;
let dir: string;

function defaultCell(type: unknown): CellValue {
  if (typeof type !== "string") return [];
  if (type === "Boolean") return false;
  if (type.includes("String")) return "";
  return 0;
}

function table(name: string, rows: Record<string, CellValue>[]): { name: string; data: Buffer } {
  const definition: TableDefinition = schema.getLatest(name)!;
  const encoded = rows.map((overrides) => definition.fields.map((f) => (f.name in overrides ? overrides[f.name] : defaultCell(f.type))));
  return { name: `db/${name}/data__`, data: encodeTable(encoded, definition) };
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const land = (key: string, extra: Record<string, CellValue> = {}) => ({ key, man_entity: "ent_man", morale: 50, ...extra });

beforeAll(() => {
  schema = loadBundledSchema("wh3");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "encyclopedia-"));
  fs.writeFileSync(
    path.join(dir, "db.pack"),
    buildPfh5Pack([
      table("main_units_tables", [
        { unit: "wh_main_emp_inf_swordsmen", land_unit: "wh_main_emp_inf_swordsmen", num_men: 120, recruitment_cost: 400, caste: "melee_infantry", tier: 1, ui_unit_group_land: "infantry_sword", in_encyclopedia: true },
        { unit: "wh_main_emp_cha_general", land_unit: "wh_main_emp_cha_general", num_men: 1, recruitment_cost: 900, caste: "lord", in_encyclopedia: true },
        { unit: "wh_main_emp_boat", land_unit: "wh_main_emp_inf_swordsmen", num_men: 1, is_naval: true, in_encyclopedia: true },
        // Campaign helper: hidden from the encyclopedia and not recruitable anywhere.
        { unit: "wh_main_emp_helper", land_unit: "wh_main_emp_inf_swordsmen", num_men: 1, in_encyclopedia: false },
      ]),
      table("land_units_tables", [land("wh_main_emp_inf_swordsmen", { melee_attack: 30 }), land("wh_main_emp_cha_general")]),
      table("battle_entities_tables", [{ key: "ent_man", hit_points: 70, run_speed: 5, charge_speed: 6 }]),
      table("cultures_subcultures_tables", [
        { subculture: "wh_main_sc_emp_empire", culture: "wh_main_emp_empire" },
        { subculture: "mod_sc", culture: "mod_culture" },
      ]),
      table("factions_tables", [
        { key: "wh_main_emp_empire", subculture: "wh_main_sc_emp_empire", flags_path: "ui\\flags\\wh_main_emp_empire" },
        { key: "mod_faction", subculture: "mod_sc", flags_path: "ui\\flags\\placeholder" },
      ]),
      // Vanilla roster entries come from custom-battle permissions (not key-prefix heuristics).
      table("units_custom_battle_permissions_tables", [
        { unit: "wh_main_emp_inf_swordsmen", faction: "wh_main_emp_empire" },
        {
          unit: "wh_main_emp_cha_general",
          faction: "wh_main_emp_empire",
          general_unit: true,
          general_portrait: "ui\\portraits\\portholes\\wh_main_emp_empire\\emp_general_0.png",
        },
      ]),
      table("ui_unit_groupings_tables", [{ key: "infantry_sword", parent_group: "infantry", icon: "infantry_sword" }]),
      table("unit_variants_tables", [{ faction: "", unit: "wh_main_emp_cha_general", unit_card: "placeholder" }]),
    ]),
  );
  fs.writeFileSync(
    path.join(dir, "local_en.pack"),
    buildPfh5Pack([
      {
        name: "text/db/all__.loc",
        data: encodeLoc([
          { key: "land_units_onscreen_name_wh_main_emp_inf_swordsmen", text: "Swordsmen", tooltip: false },
          { key: "land_units_onscreen_name_wh_main_emp_cha_general", text: "{{tr:land_units_onscreen_name_wh_main_emp_inf_swordsmen}} Captain", tooltip: false },
          { key: "cultures_name_wh_main_emp_empire", text: "Empire", tooltip: false },
          { key: "cultures_name_mod_culture", text: "Mod Culture", tooltip: false },
          { key: "cultures_name_wh2_main_rogue", text: "Rogue", tooltip: false },
          { key: "ui_unit_groupings_onscreen_infantry", text: "Infantry", tooltip: false },
          { key: "ui_unit_groupings_onscreen_infantry_sword", text: "Sword Infantry", tooltip: false },
        ]),
      },
    ]),
  );
  fs.writeFileSync(
    path.join(dir, "ui.pack"),
    buildPfh5Pack([
      { name: "ui/frontend ui/race_select_images/large/wh_main_emp_empire.png", data: PNG },
      { name: "ui/flags/wh_main_emp_empire/mon_64.png", data: PNG },
      { name: "ui/common ui/unit_category_icons/infantry_sword.png", data: PNG },
      { name: "ui/skins/default/unit_tier_1.png", data: PNG },
      { name: "ui/skins/default/unit_card_frame_plain.png", data: PNG },
      { name: "ui/skins/default/icon_factions.png", data: PNG },
      { name: "ui/units/icons/placeholder.png", data: PNG },
      { name: "ui/portraits/portholes/wh_main_emp_empire/emp_general_0.png", data: PNG },
    ]),
  );
  fs.writeFileSync(
    path.join(dir, "mod.pack"),
    buildPfh5Pack([
      table("main_units_tables", [
        // Custom key: race comes only from custom-battle permissions.
        { unit: "my_knight", land_unit: "my_knight", num_men: 30, recruitment_cost: 1200, caste: "melee_infantry", ui_unit_group_land: "mod_group" },
        { unit: "my_mob", land_unit: "my_mob", num_men: 20, recruitment_cost: 300, caste: "melee_infantry", ui_unit_group_land: "mod_group" },
        // Campaign-only: military-group permission alone must not put it on a race roster.
        { unit: "my_sellsword", land_unit: "my_sellsword", num_men: 20, recruitment_cost: 300, caste: "melee_infantry", ui_unit_group_land: "mod_group" },
        { unit: "my_merc", land_unit: "my_merc", num_men: 20, recruitment_cost: 300, caste: "melee_infantry", ui_unit_group_land: "mod_group" },
      ]),
      table("land_units_tables", [land("my_knight"), land("my_mob"), land("my_sellsword"), land("my_merc"), land("wh_main_emp_inf_swordsmen", { melee_attack: 45 })]),
      table("cultures_subcultures_tables", [
        { subculture: "sc_emp", culture: "wh_main_emp_empire" },
        { subculture: "sc_rogue", culture: "wh2_main_rogue" },
      ]),
      table("factions_tables", [
        { key: "fac_emp", subculture: "sc_emp", military_group: "grp_emp" },
        { key: "fac_rogue", subculture: "sc_rogue", military_group: "grp_rogue" },
      ]),
      table("units_custom_battle_permissions_tables", [
        { unit: "my_knight", faction: "mod_faction" },
        { unit: "my_mob", faction: "fac_emp" },
        { unit: "my_merc", faction: "fac_rogue" },
      ]),
      // Points at a parent group that has no row: the unit falls back to its caste's section.
      table("ui_unit_groupings_tables", [{ key: "mod_group", parent_group: "mod_nowhere", icon: "" }]),
    ]),
  );
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("variant art keys", () => {
  it("walks variant suffixes back to the base unit, nearest first", () => {
    expect(baseUnitKeys("wh2_main_lzd_inf_saurus_spearmen_blessed_1")).toEqual(["wh2_main_lzd_inf_saurus_spearmen_blessed", "wh2_main_lzd_inf_saurus_spearmen"]);
    expect(baseUnitKeys("wh2_dlc09_tmb_cav_necropolis_knights_ror")).toEqual(["wh2_dlc09_tmb_cav_necropolis_knights"]);
    expect(baseUnitKeys("wh3_dlc29_skv_veh_doom_flayer_0_summoned")).toEqual(["wh3_dlc29_skv_veh_doom_flayer_0", "wh3_dlc29_skv_veh_doom_flayer"]);
    expect(baseUnitKeys("wh_main_emp_inf_swordsmen")).toEqual([]);
  });
});

describe("unit encyclopedia", () => {
  it("shows vanilla and mod units with the load order applied, grouped by race", () => {
    const encyclopedia = buildEncyclopedia({ schema, dataDir: dir, language: "en", loadOrder: [path.join(dir, "mod.pack")] });
    try {
      expect(encyclopedia.warnings).toEqual([]);
      const byKey = new Map(encyclopedia.units.map((u) => [u.key, u]));
      // Naval / encyclopedia-hidden / campaign-only (no CB row) units stay out.
      expect([...byKey.keys()].sort()).toEqual(["my_knight", "my_merc", "my_mob", "wh_main_emp_cha_general", "wh_main_emp_inf_swordsmen"]);

      const swordsmen = byKey.get("wh_main_emp_inf_swordsmen")!;
      expect(swordsmen.origin).toBe("override");
      expect(swordsmen.stats.meleeAttack).toBe(45);
      expect(swordsmen.vanillaBaseline?.meleeAttack).toBe(30);
      expect(swordsmen.races).toEqual(["wh_main_emp_empire"]);
      expect(swordsmen.section).toBe("infantry");
      expect(swordsmen.sectionName).toBe("Infantry");
      expect(swordsmen.categoryName).toBe("Sword Infantry");
      expect(swordsmen.categoryIcon).toBe("ui/common ui/unit_category_icons/infantry_sword.png");
      expect(swordsmen.tierIcon).toBe("ui/skins/default/unit_tier_1.png");

      // `{{tr:key}}` is expanded; placeholder card stays out of icon; lord face is characterArt.
      expect(byKey.get("wh_main_emp_cha_general")).toMatchObject({
        origin: "vanilla",
        section: "lord",
        name: "Swordsmen Captain",
        icon: "",
        portrait: "",
        characterArt: "ui/portraits/portholes/wh_main_emp_empire/emp_general_0.png",
      });
      // Regular infantry must not pick up a character porthole.
      expect(byKey.get("wh_main_emp_inf_swordsmen")!.characterArt).toBe("");

      const knight = byKey.get("my_knight")!;
      expect(knight.origin).toBe("new");
      expect(knight.races).toEqual(["mod_culture"]);
      expect(knight.section).toBe("infantry");

      expect(byKey.get("my_mob")!.races).toEqual(["wh_main_emp_empire"]);
      expect(byKey.get("my_merc")!.races).toEqual(["wh2_main_rogue"]);
      expect(byKey.has("my_sellsword")).toBe(false);

      const races = new Map(encyclopedia.races.map((r) => [r.key, r]));
      expect(races.get("wh_main_emp_empire")).toMatchObject({
        name: "Empire",
        count: 3,
        prologue: false,
        image: "ui/frontend ui/race_select_images/large/wh_main_emp_empire.png",
        crest: "ui/flags/wh_main_emp_empire/mon_64.png",
      });
      // Placeholder flags are skipped in favour of the generic faction icon.
      expect(races.get("mod_culture")).toMatchObject({ name: "Mod Culture", count: 1, image: "", crest: "ui/skins/default/icon_factions.png" });
      expect(races.get("wh2_main_rogue")).toMatchObject({ name: "Rogue", count: 1 });

      expect(encyclopedia.art.unit_card_frame_plain).toBe("ui/skins/default/unit_card_frame_plain.png");
      expect(encyclopedia.art.parchment_texture).toBe("");
      expect(encyclopedia.sources).toEqual(["db.pack", "mod.pack"]);
    } finally {
      encyclopedia.close();
    }
  });

  it("shows plain vanilla when no mod is enabled", () => {
    const encyclopedia = buildEncyclopedia({ schema, dataDir: dir, language: "en", loadOrder: [], skipImages: true });
    try {
      expect(encyclopedia.units.map((u) => u.key).sort()).toEqual(["wh_main_emp_cha_general", "wh_main_emp_inf_swordsmen"]);
      expect(encyclopedia.units.every((u) => u.origin === "vanilla")).toBe(true);
      expect(encyclopedia.units.find((u) => u.key === "wh_main_emp_inf_swordsmen")!.stats.meleeAttack).toBe(30);
      expect(encyclopedia.images).toBeNull();
    } finally {
      encyclopedia.close();
    }
  });

  it("panelizes mod units for the shared detail layout", () => {
    const encyclopedia = buildEncyclopedia({ schema, dataDir: dir, language: "en", loadOrder: [path.join(dir, "mod.pack")] });
    try {
      const sample = encyclopedia.units[0] as UnitInfo;
      const panel = buildModUnitPanel([sample], encyclopedia.images);
      expect(panel.units).toHaveLength(1);
      expect(panel.units[0].races).toEqual([UNASSIGNED_RACE]);
      expect(panel.units[0].iconCandidates).toEqual([]);
      expect(panel.units[0].portraitCandidates).toEqual([]);
      expect(panel.units[0].categoryName).toBeTruthy();
      // Fixture ui.pack only ships a few skin files; keys are still resolved ("" when missing).
      expect(Object.keys(panel.art).length).toBeGreaterThan(10);
      expect(panel.art).toHaveProperty("icon_stat_health");
      expect(panel.art).toHaveProperty("ability_icon_frame_small");
    } finally {
      encyclopedia.close();
    }
  });
});
