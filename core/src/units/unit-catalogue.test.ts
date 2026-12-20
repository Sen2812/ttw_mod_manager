import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CellValue, encodeTable } from "../db/db-table";
import { encodeLoc } from "../db/loc-file";
import { SchemaIndex, TableDefinition, loadBundledSchema } from "../db/schema";
import { buildPfh5Pack } from "../pack-file";
import { collectEffectiveRows } from "./effective-tables";
import { collectLoc, languagePackNames } from "./loc-collector";
import { buildUnitCatalogue } from "./unit-catalogue";

let schema: SchemaIndex;
let dir: string;

function defaultCell(type: unknown): CellValue {
  if (typeof type !== "string") return [];
  if (type === "Boolean") return false;
  if (type.includes("String")) return "";
  return 0;
}

/** Encode a table where every field has a neutral default except the given overrides. */
function table(name: string, rows: Record<string, CellValue>[]): { name: string; data: Buffer } {
  const definition: TableDefinition = schema.getLatest(name)!;
  const encoded = rows.map((overrides) => definition.fields.map((f) => (f.name in overrides ? overrides[f.name] : defaultCell(f.type))));
  return { name: `db/${name}/data__`, data: encodeTable(encoded, definition) };
}

// A 1x1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

function vanillaTables() {
  return [
    table("main_units_tables", [
      { unit: "v_sword", land_unit: "v_sword", num_men: 100, recruitment_cost: 300, caste: "melee_infantry", tier: 1 },
    ]),
    table("land_units_tables", [
      { key: "v_sword", man_entity: "ent_man", armour: "arm_30", morale: 55, melee_attack: 30, primary_melee_weapon: "wpn_sword", bonus_hit_points: 0 },
    ]),
    table("battle_entities_tables", [
      {
        key: "ent_man", hit_points: 70, run_speed: 5, charge_speed: 6, walk_speed: 1.5, mass: 120, size: "medium", height: 1.8,
        radius: 0.65, knock_interrupts_ignore_chance: 40, projectile_penetration_resistance: 2, type: "man",
      },
    ]),
    table("unit_armour_types_tables", [{ key: "arm_30", armour_value: 30 }]),
    table("melee_weapons_tables", [
      {
        key: "wpn_sword", damage: 20, ap_damage: 8, melee_weapon_type: "sword", melee_attack_interval: 4.3, splash_attack_target_size: "medium",
        splash_attack_max_attacks: 3, splash_attack_power_multiplier: 1.5, building_damage_multiplier: 0.75,
      },
    ]),
    table("unit_variants_tables", [{ faction: "", unit: "v_sword", unit_card: "card_sword" }]),
  ];
}

beforeAll(() => {
  schema = loadBundledSchema("wh3");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "units-"));
  fs.writeFileSync(path.join(dir, "db.pack"), buildPfh5Pack(vanillaTables()));
  fs.writeFileSync(
    path.join(dir, "local_en.pack"),
    buildPfh5Pack([
      {
        name: "text/db/land_units__.loc",
        data: encodeLoc([
          { key: "land_units_onscreen_name_v_sword", text: "Vanilla Sword", tooltip: false },
          { key: "land_units_onscreen_name_m_new", text: "Mod Unit EN", tooltip: false },
        ]),
      },
    ]),
  );
  fs.writeFileSync(
    path.join(dir, "ui.pack"),
    buildPfh5Pack([
      { name: "ui/units/icons/card_sword.png", data: PNG },
      { name: "ui/units/icons/card_new.png", data: PNG },
      { name: "ui/units/infopics/card_new.png", data: PNG },
      // Porthole art must not be used as an icon/infopic stand-in.
      { name: "ui/portraits/portholes/no_culture/m_new_0.png", data: PNG },
    ]),
  );

  // A pack that is NOT a dependency of mod.pack but is enabled before it: its text must still show.
  fs.writeFileSync(
    path.join(dir, "other.pack"),
    buildPfh5Pack([
      {
        name: "text/db/other__.loc",
        data: encodeLoc([{ key: "land_units_onscreen_name_v_sword", text: "Other Pack Sword", tooltip: false }]),
      },
    ]),
  );

  fs.writeFileSync(
    path.join(dir, "mod.pack"),
    buildPfh5Pack([
      ...[
        table("main_units_tables", [{ unit: "m_new", land_unit: "m_new", num_men: 40, recruitment_cost: 900, caste: "ranged_infantry", tier: 3 }]),
        table("land_units_tables", [
          { key: "m_new", man_entity: "ent_man", armour: "arm_30", morale: 70, primary_melee_weapon: "wpn_sword", primary_missile_weapon: "msl", primary_ammo: 24 },
          // Changes vanilla stats without touching main_units.
          { key: "v_sword", man_entity: "ent_man", armour: "arm_30", morale: 99, melee_attack: 30, primary_melee_weapon: "wpn_sword" },
        ]),
        table("missile_weapons_tables", [{ key: "msl", default_projectile: "prj" }]),
        table("projectiles_tables", [
          { key: "prj", damage: 12, ap_damage: 30, effective_range: 150, base_reload_time: 8, projectile_number: 1, minimum_range: 30, explosion_type: "expl", category: "arrow" },
        ]),
        table("projectiles_explosions_tables", [{ key: "expl", detonation_damage: 40, detonation_damage_ap: 10, detonation_radius: 5.5, detonation_type: "shockwave" }]),
        table("unit_variants_tables", [{ faction: "", unit: "m_new", unit_card: "card_new" }]),
        // Non-character unit may still declare a porthole; caste gate keeps characterArt empty.
        table("units_custom_battle_permissions_tables", [
          { faction: "wh_main_emp_empire", general_unit: true, unit: "m_new", general_portrait: "ui\\portraits\\portholes\\no_culture\\m_new_0.png" },
        ]),
      ],
      {
        name: "text/db/mod__.loc",
        data: encodeLoc([{ key: "land_units_onscreen_name_m_new", text: "Mod Unit", tooltip: false }]),
      },
    ]),
  );
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("effective rows", () => {
  it("later sources replace earlier rows and keep the chain", () => {
    const sources = [
      { name: "db.pack", path: path.join(dir, "db.pack"), role: "vanilla" as const },
      { name: "mod.pack", path: path.join(dir, "mod.pack"), role: "mod" as const },
    ];
    const effective = collectEffectiveRows(sources, schema, ["land_units_tables"]);
    const winner = effective.tables.get("land_units_tables")!.get("v_sword")!;
    expect(winner.values.morale).toBe(99);
    expect(winner.sourceName).toBe("mod.pack");
    expect(effective.chains.get("land_units_tables")!.get("v_sword")!.map((c) => c.sourceName)).toEqual(["db.pack", "mod.pack"]);
    expect(effective.warnings).toEqual([]);
  });

  it("reports unreadable packs instead of throwing", () => {
    const effective = collectEffectiveRows(
      [{ name: "missing.pack", path: path.join(dir, "missing.pack"), role: "mod" }],
      schema,
      ["land_units_tables"],
    );
    expect(effective.warnings).toHaveLength(1);
  });
});

describe("loc", () => {
  it("overlays mod text on the game language pack", () => {
    const loc = collectLoc({ dataDir: dir, language: "en", packPaths: [path.join(dir, "mod.pack")] });
    expect(loc.get("land_units_onscreen_name_v_sword")).toBe("Vanilla Sword");
    expect(loc.get("land_units_onscreen_name_m_new")).toBe("Mod Unit");
  });

  it("reads a single loc file with hundreds of thousands of entries", () => {
    // Real zh/cn language packs hold one ~210k-entry file; spreading it into push() overflows the stack.
    const big = fs.mkdtempSync(path.join(os.tmpdir(), "units-big-"));
    try {
      const entries = Array.from({ length: 250_000 }, (_, i) => ({ key: `k_${i}`, text: `t${i}`, tooltip: false }));
      fs.writeFileSync(path.join(big, "local_en.pack"), buildPfh5Pack([{ name: "text/localisation__.loc", data: encodeLoc(entries) }]));
      const loc = collectLoc({ dataDir: big, language: "en" });
      expect(loc.size).toBe(250_000);
      expect(loc.get("k_249999")).toBe("t249999");
    } finally {
      fs.rmSync(big, { recursive: true, force: true });
    }
  });

  it("maps languages to pack names", () => {
    expect(languagePackNames("zh-CN")).toEqual(["local_en.pack", "local_zh.pack", "local_cn.pack"]);
    expect(languagePackNames("xx")).toEqual(["local_en.pack"]);
  });
});

describe("unit catalogue", () => {
  it("lists new units and units whose stats the mod changes", () => {
    const catalogue = buildUnitCatalogue({ schema, dataDir: dir, language: "en", focusPackPath: path.join(dir, "mod.pack") });
    try {
      expect(catalogue.warnings).toEqual([]);
      expect(catalogue.units.map((u) => [u.key, u.origin])).toEqual([
        ["m_new", "new"],
        ["v_sword", "stats"],
      ]);

      const created = catalogue.units[0];
      expect(created.name).toBe("Mod Unit");
      expect(created.modelCount).toBe(40);
      expect(created.stats.health).toBe(70 * 40);
      expect(created.stats.speed).toBe(50);
      expect(created.stats.runSpeed).toBe(50);
      expect(created.stats.chargeSpeed).toBe(60);
      expect(created.stats.armour).toBe(30);
      expect(created.missile).toMatchObject({ damage: 12, apDamage: 30, range: 150, ammo: 24 });
      expect(created.melee).toMatchObject({ damage: 20, apDamage: 8 });
      // Data the unit card does not show: body, weapon details, splash, explosion.
      expect(created.body).toMatchObject({
        entityType: "man", size: "medium", mass: 120, height: 1.8, radius: 0.65, walkSpeed: 15,
        healthPerModel: 70, knockImmunity: 40, penetrationResistance: 2,
      });
      expect(created.melee).toMatchObject({
        weaponType: "sword", attackInterval: 4.3, buildingDamage: 0.75,
        splash: { targetSize: "medium", maxTargets: 3, powerMultiplier: 1.5 }, collision: null, contactEffect: "",
      });
      expect(created.missile).toMatchObject({
        category: "arrow", minRange: 30, explosion: { damage: 40, apDamage: 10, radius: 5.5, kind: "shockwave" },
      });
      expect(created.icon).toBe("ui/units/icons/card_new.png");
      expect(created.portrait).toBe("ui/units/infopics/card_new.png");
      // Non-character: permissions porthole must not fill characterArt or icon.
      expect(created.characterArt).toBe("");
      expect(catalogue.images!.read(created.icon)!.equals(PNG)).toBe(true);
      expect(catalogue.images!.read(created.portrait)!.equals(PNG)).toBe(true);

      const changed = catalogue.units[1];
      expect(changed.name).toBe("Vanilla Sword");
      expect(changed.stats.morale).toBe(99);
      expect(changed.sourceChain).toEqual(["db.pack", "mod.pack"]);
      expect(changed.vanillaBaseline).toMatchObject({
        morale: 55,
        armour: 30,
        meleeAttack: 30,
        health: 70 * 100,
        healthPerModel: 70,
        modelCount: 100,
        recruitmentCost: 300,
        meleeDamage: 20,
        meleeApDamage: 8,
      });
      expect(created.vanillaBaseline).toBeNull();
      expect(changed.icon).toBe("ui/units/icons/card_sword.png");
      // No infopic for this card → portrait stays empty (no porthole degradation).
      expect(changed.portrait).toBe("");
      expect(changed.characterArt).toBe("");
    } finally {
      catalogue.close();
    }
  });

  it("uses every enabled pack in load order, not only the focus pack's dependencies", () => {
    const withOther = buildUnitCatalogue({
      schema,
      dataDir: dir,
      language: "en",
      focusPackPath: path.join(dir, "mod.pack"),
      loadOrder: [path.join(dir, "other.pack")],
      skipImages: true,
    });
    const alone = buildUnitCatalogue({ schema, dataDir: dir, language: "en", focusPackPath: path.join(dir, "mod.pack"), skipImages: true });
    try {
      expect(withOther.units.find((u) => u.key === "v_sword")?.name).toBe("Other Pack Sword");
      expect(alone.units.find((u) => u.key === "v_sword")?.name).toBe("Vanilla Sword");
    } finally {
      withOther.close();
      alone.close();
    }
  });

  it("can list everything and skip images", () => {
    const catalogue = buildUnitCatalogue({
      schema,
      dataDir: dir,
      language: "en",
      focusPackPath: path.join(dir, "mod.pack"),
      includeAll: true,
      skipImages: true,
    });
    expect(catalogue.units).toHaveLength(2);
    expect(catalogue.images).toBeNull();
    expect(catalogue.units.every((u) => u.icon === "")).toBe(true);
  });
});
