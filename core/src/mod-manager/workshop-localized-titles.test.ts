import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getModDisplayName, getWorkshopTitleId, STEAM_WORKSHOP_TITLE_LANGUAGES } from "./mod-display";
import { WorkshopLocalizedTitles } from "./workshop-localized-titles";

const id = "3852424710";
const mod = { name: "example.pack", workshopId: id, humanName: "Original title" };
const zhTitle = "多模组攻击与盾牌近战格挡/Multi-Module Attacks & Melee Shield Blocking";
const enTitle = "!!!!zn_multirank.pack";
const dirs: string[] = [];

function cacheDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workshop-titles-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { force: true, recursive: true });
});

describe("localized Workshop display names", () => {
  it("gives the requested Steam title priority over existing metadata and keeps official .pack titles", () => {
    expect(STEAM_WORKSHOP_TITLE_LANGUAGES).toEqual({ zh: "schinese", en: "english" });
    expect(getModDisplayName(mod, { [id]: zhTitle })).toBe(zhTitle);
    expect(getModDisplayName(mod, { [id]: enTitle })).toBe(enTitle);
    expect(mod.humanName).toBe("Original title");
  });

  it("falls back to the existing title or pack stem and keeps local labels unchanged", () => {
    expect(getModDisplayName(mod, { [id]: "Steam 社区 :: 错误" })).toBe(mod.humanName);
    expect(getModDisplayName({ ...mod, humanName: id })).toBe("example");
    expect(getModDisplayName({ ...mod, isInData: true }, { [id]: zhTitle })).toBe(mod.humanName);
    expect(getWorkshopTitleId({ name: `${id}.pack`, workshopId: "unknown" })).toBe(id);
    expect(getWorkshopTitleId({ name: `${id}.pack`, workshopId: "unknown", isInData: true })).toBeUndefined();
  });
});

describe("localized Workshop title cache", () => {
  it("persists both languages independently and skips fresh lookups after reopening", async () => {
    const dir = cacheDir();
    const cache = new WorkshopLocalizedTitles(dir);
    const chinese = vi.fn(async () => ({ [id]: zhTitle }));
    const english = vi.fn(async () => ({ [id]: enTitle }));
    await expect(cache.lookup("zh", [id, id, "invalid"], chinese)).resolves.toEqual({ [id]: zhTitle });
    await expect(cache.lookup("en", [id], english)).resolves.toEqual({ [id]: enTitle });
    expect(chinese).toHaveBeenCalledExactlyOnceWith([id]);
    expect(english).toHaveBeenCalledExactlyOnceWith([id]);

    const reopened = new WorkshopLocalizedTitles(dir);
    const unexpected = vi.fn();
    expect(reopened.cachedTitles("zh")).toEqual({ [id]: zhTitle });
    expect(reopened.cachedTitles("en")).toEqual({ [id]: enTitle });
    await expect(reopened.lookup("en", [id], unexpected)).resolves.toEqual({ [id]: enTitle });
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("preserves stale titles through failures and leaves unanswered IDs eligible to retry", async () => {
    const dir = cacheDir();
    const missing = "2792731173";
    fs.writeFileSync(path.join(dir, "workshop-localized-titles.json"), JSON.stringify({
      zh: { [id]: { title: zhTitle, fetchedAt: 0 } },
    }));
    const cache = new WorkshopLocalizedTitles(dir);
    await expect(cache.lookup("zh", [id], async () => { throw new Error("Steam offline"); })).rejects.toThrow("Steam offline");
    expect(cache.cachedTitles("zh")).toEqual({ [id]: zhTitle });
    await expect(cache.lookup("zh", [id, missing], async () => ({ [id]: "Error", [missing]: missing })))
      .resolves.toEqual({ [id]: zhTitle });
    const recovery = vi.fn(async () => ({ [missing]: "Workshop title" }));
    await expect(cache.lookup("zh", [missing], recovery)).resolves.toEqual({ [missing]: "Workshop title" });
    expect(recovery).toHaveBeenCalledExactlyOnceWith([missing]);
  });
});
