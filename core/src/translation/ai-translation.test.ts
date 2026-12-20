import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTranslationPrompt, findTranslationReferences, translateLocEntries, type TranslationConfig } from "./ai-translation";

const config: TranslationConfig = {
  provider: "deepseek",
  apiKey: "test-key",
  model: "deepseek-chat",
  sourceLanguage: "English",
  targetLanguage: "简体中文",
};

describe("AI localization translation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("includes matching vanilla localization as terminology reference", () => {
    const prompt = buildTranslationPrompt(
      [{ key: "unit_name", text: "Iron Dragon\\\\nCharge %+10", tooltip: false }],
      [{ key: "unit_name", text: "镔龙" }],
      config,
    );
    expect(prompt).toContain('"references":[{"key":"unit_name","text":"镔龙"}]');
    expect(prompt).toContain("__TTW_TOKEN_0__");
  });

  it("uses exact keys first and suggests related key/source entries for new mod keys", () => {
    const entry = { key: "effects_description_iron_dragon_charge", text: "Iron Dragon Charge", tooltip: false };
    const index = [
      { key: "effects_description_iron_dragon_charge", text: "镔龙冲锋", sourceText: "Iron Dragon Charge" },
      { key: "effects_description_iron_dragon_armour", text: "镔龙护甲", sourceText: "Iron Dragon Armour" },
      { key: "factions_screen_name_cathay", text: "Grand Cathay", sourceText: "Grand Cathay" },
    ];
    expect(findTranslationReferences(entry, index, { sourceAndIndexLanguageMatch: true })[0].text).toBe("镔龙冲锋");
    const newEntry = { ...entry, key: "my_mod_iron_dragon_charge_upgrade" };
    expect(findTranslationReferences(newEntry, index, { sourceAndIndexLanguageMatch: true })[0].text).toBe("镔龙冲锋");
    expect(findTranslationReferences(newEntry, index, { sourceAndIndexLanguageMatch: false })).not.toContainEqual(index[2]);
  });

  it("prefers vanilla references from the same localization file when keys repeat", () => {
    const candidates = [
      { key: "shared_key", text: "来自另一个文件", locPath: "text/db/other.loc" },
      { key: "shared_key", text: "来自对应文件", locPath: "text/localisation.loc" },
    ];
    expect(findTranslationReferences(
      { key: "shared_key", text: "Shared text", tooltip: false }, candidates,
      { sourceAndIndexLanguageMatch: false, locPath: "text/localisation.loc" },
    )[0].text).toBe("来自对应文件");
  });

  it("translates English while preserving keys, game tokens and tooltip", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify([{ key: "unit_name", text: "镔龙__TTW_TOKEN_0__冲锋 __TTW_TOKEN_1__" }]) } }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await translateLocEntries(
      [{ key: "unit_name", text: "Iron Dragon\\\\nCharge %+10", tooltip: true }],
      [{ key: "unit_name", text: "镔龙" }],
      config,
    );
    expect(fetchMock).toHaveBeenCalledWith("https://api.deepseek.com/v1/chat/completions", expect.anything());
    expect(result).toEqual({ entries: [{ key: "unit_name", text: "镔龙\\\\n冲锋 %+10", tooltip: true }], translatedCount: 1 });
  });

  it("sends matching vanilla translation references in the LLM request", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify([{ key: "unit_name", text: "镔龙" }]) } }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await translateLocEntries(
      [{ key: "unit_name", text: "Iron Dragon", tooltip: false }],
      [{ key: "unit_name", text: "镔龙", sourceKey: "unit_name" }],
      config,
    );
    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(request.messages[1].content).toContain('"text":"镔龙"');
  });

  it("rejects responses that drop protected game tokens", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify([{ key: "unit_name", text: "镔龙冲锋" }]) } }],
    }), { status: 200 })));
    await expect(translateLocEntries(
      [{ key: "unit_name", text: "Iron Dragon\\\\nCharge", tooltip: false }], [], config,
    )).rejects.toThrow("required game token");
  });

  it("polishes an English-to-Chinese draft using the source, reference, and protected repeated tokens", async () => {
    const source = { key: "unit_hint", text: "Iron Dragon\\nAttack\\nRetreat", tooltip: true };
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const prompt = JSON.parse(String(init?.body)).messages[1].content;
      const [row] = JSON.parse(prompt.split("\n").at(-1));
      expect(prompt).toContain("Polish the supplied draft");
      expect(row.source).toBe("Iron Dragon__TTW_TOKEN_0__Attack__TTW_TOKEN_1__Retreat");
      expect(row.draft).toBe("铁龙__TTW_TOKEN_0__攻击__TTW_TOKEN_1__撤退");
      expect(row.references[0].text).toBe("镔龙");
      return Response.json({ choices: [{ message: { content: JSON.stringify([{ key: source.key, text: "镔龙__TTW_TOKEN_0__进攻__TTW_TOKEN_1__撤退" }]) } }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await translateLocEntries([source], [{ key: source.key, text: "镔龙" }], { ...config, draft: "铁龙\\n攻击\\n撤退" });
    expect(result).toEqual({ entries: [{ ...source, text: "镔龙\\n进攻\\n撤退" }], translatedCount: 1 });
  });
});
