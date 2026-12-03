import { describe, expect, it } from "vitest";
import { arcanumMonsterCore, baseUnitKeys, cardPortraitNames, prologuePortraitCandidates } from "./art-rules";

describe("portrait rules", () => {
  it("drops the CA prefix when a card is filed under the bare name", () => {
    expect(cardPortraitNames("wh3_main_pro_nor_cha_skollden_0")).toEqual(["wh3_main_pro_nor_cha_skollden_0", "nor_cha_skollden_0"]);
    expect(cardPortraitNames("chs_feral_manticore_0")).toEqual(["chs_feral_manticore_0"]);
  });

  it("maps the generic captain card to the Empire captain figure", () => {
    expect(cardPortraitNames("wh_main_emp_captain")).toContain("emp_captains_campaign_01_0");
  });

  it("finds the Kislev prologue portrait slots", () => {
    expect(prologuePortraitCandidates("wh3_main_pro_ksl_cha_yuri_0")).toEqual([
      "ui/portraits/units/no_culture/ksl_boyar_yuri_0.png",
      "ui/portraits/portholes/no_culture/ksl_boyar_yuri_0.png",
      "ui/skins/wh3_main_ksl_kislev_pro/yuri_001_porthole_portrait.png",
      "ui/skins/wh3_main_ksl_kislev_pro/yuri_porthole_portrait.png",
    ]);
    expect(prologuePortraitCandidates("wh3_main_pro_ksl_cha_yuri_2")[2]).toBe("ui/skins/wh3_main_ksl_kislev_pro/yuri_003_porthole_portrait.png");
    expect(prologuePortraitCandidates("wh_main_emp_cha_general")).toEqual([]);
  });

  it("reads the monster name out of Monster Arcanum keys", () => {
    expect(arcanumMonsterCore("wh3_dlc27_nor_mon_chimera_monst_arcanum")).toBe("chimera");
    expect(arcanumMonsterCore("wh3_dlc27_cth_mon_celestial_lion_monst_arcanum")).toBe("celestial_lion");
    expect(arcanumMonsterCore("wh3_dlc27_nur_mon_toad_dragon_monst_arcanum_reward")).toBe("toad_dragon");
    expect(arcanumMonsterCore("wh_main_emp_cha_general")).toBeNull();
  });

  it("strips Monster Arcanum suffixes when looking up base art keys", () => {
    expect(baseUnitKeys("wh3_dlc27_nur_mon_toad_dragon_monst_arcanum")).toEqual(["wh3_dlc27_nur_mon_toad_dragon"]);
    // `_monst_arcanum_reward` is one suffix, so it jumps straight to the shared base key.
    expect(baseUnitKeys("wh3_dlc27_nur_mon_toad_dragon_monst_arcanum_reward")).toEqual(["wh3_dlc27_nur_mon_toad_dragon"]);
  });
});
