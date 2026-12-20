import { describe, expect, it } from "vitest";
import { groupTranslationEntries, inspectTranslationGroup } from "./translation-consistency";

const entry = (id: string, key: string, text = "Rejoice", tooltip = false) => ({ id, key, text, tooltip });
const choice = (id: string) => entry(id, `cdir_events_incident_option_junctions_localised_choice_label_example_accept_${id}FIRST`);

describe("translation consistency", () => {
  it("groups identical choice labels across keys and separates other uses and changes to the source", () => {
    const a = choice("a");
    const b = { ...choice("b"), key: choice("b").key.replace("localised", "localized") };
    const title = entry("title", "cdir_events_incident_option_junctions_localised_title_example");
    const tooltip = { ...choice("hint"), tooltip: true };
    const otherTable = entry("other", "other_table_localised_choice_label_example");
    const punctuation = { ...choice("punctuation"), text: "Rejoice!" };
    const unknown = entry("unknown", "custom_text");
    const result = groupTranslationEntries([a, b, title, tooltip, otherTable, punctuation, unknown]);
    expect(result.groups.map((group) => group.entries)).toEqual([[a, b]]);
    expect([...result.byEntry.keys()]).toEqual(["a", "b"]);
    expect(result.suspected[0].entries).toContain(unknown);
    expect(result.suspected[0].entries).not.toContain(punctuation);
  });

  it("counts distinct non-blank translations and respects excluded locations", () => {
    const [a, b, c, d] = ["1", "2", "3", "4"].map(choice);
    const [group] = groupTranslationEntries([a, b, c, d]).groups;
    const drafts = new Map([[a.id, "欢呼吧"], [b.id, "欣喜"], [c.id, "欣喜"], [d.id, "  "]]);
    const inspect = (excluded: string[] = []) =>
      inspectTranslationGroup(group, (item) => excluded.includes(item.id), (item) => drafts.get(item.id) ?? "");
    expect([...inspect().variants]).toEqual([["欢呼吧", [a]], ["欣喜", [b, c]]]);
    expect([...inspect([a.id]).variants.keys()]).toEqual(["欣喜"]);
    expect(inspect([a.id]).included).toEqual([b, c, d]);
  });
});
