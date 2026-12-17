import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WH3 } from "../game-definitions";
import { generateUsedModsContent } from "../launcher/used-mods";
import { buildPfh5Pack } from "../pack-file/pack-writer";
import { scanMods, workshopFolderHasValidPack, workshopItemsNeedRescan } from "./mod-discovery";
import { ModManager } from "./mod-manager";

describe("Workshop discovery", () => {
  let tmp: string;
  let folders: { gamePath: string; contentFolder: string; dataFolder: string };
  const itemId = "3000000001";
  const otherId = "3000000002";
  const pack = buildPfh5Pack([{ name: "test.txt", data: Buffer.from("fixture") }]);
  const options = { deferNetwork: true, skipSteamSubscriptionFetch: true };

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ttw-workshop-test-"));
    const gamePath = path.join(tmp, "game");
    folders = {
      gamePath,
      contentFolder: path.join(tmp, "workshop", "content", WH3.steamId),
      dataFolder: path.join(gamePath, "data"),
    };
    fs.mkdirSync(folders.contentFolder, { recursive: true });
    fs.mkdirSync(folders.dataFolder, { recursive: true });
  });

  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  function addPack(id: string, relativePath: string): string {
    const file = path.join(folders.contentFolder, id, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, pack);
    return file;
  }

  it("discovers every distinct pack, including nested and uppercase filenames", async () => {
    const main = addPack(itemId, "main.pack");
    const extra = addPack(itemId, "extra.pack");
    const nested = addPack(itemId, "extras/nested.PACK");
    addPack(itemId, "extras/main.pack");
    fs.mkdirSync(path.join(folders.contentFolder, itemId, "directory.pack"));
    fs.writeFileSync(path.join(folders.contentFolder, itemId, "partial.pack"), Buffer.alloc(8));
    fs.writeFileSync(path.join(folders.contentFolder, itemId, "workshop.json"), '{"title":"Multi-pack Mod"}');

    const result = await scanMods(WH3, folders, undefined, undefined, options);
    expect(result.mods.map(mod => mod.path).sort()).toEqual([extra, main, nested].sort());
    expect(result.mods.every(mod => mod.workshopId === itemId && mod.humanName === "Multi-pack Mod")).toBe(true);
    const nestedMod = result.mods.find(mod => mod.path === nested)!;
    expect(nestedMod.modDirectory).toBe(path.dirname(nested));
    expect(generateUsedModsContent([nestedMod], folders.dataFolder).text)
      .toContain('add_working_directory "' + path.dirname(nested).replace(/\\/g, "/") + '";');
  });

  it("uses a local copy of the same pack and keeps the other pack from the Workshop item", async () => {
    addPack(itemId, "main.pack");
    addPack(itemId, "extra.pack");
    const local = path.join(folders.dataFolder, "main.pack");
    fs.writeFileSync(local, pack);

    const { mods } = await scanMods(WH3, folders, undefined, undefined, options);
    expect(mods).toHaveLength(2);
    expect(mods.find(mod => mod.name === "main.pack")).toMatchObject({ path: local, isInData: true, workshopId: itemId });
    expect(mods.find(mod => mod.name === "extra.pack")).toMatchObject({ isInData: false, workshopId: itemId });
  });

  it("rescans for a new subscription and again when its nested pack becomes available", async () => {
    const subscribed = { ...options, cachedSubscribedWorkshopIds: [itemId] };
    fs.mkdirSync(path.join(folders.contentFolder, itemId, "directory.pack"), { recursive: true });
    fs.writeFileSync(path.join(folders.contentFolder, itemId, "partial.pack"), Buffer.alloc(8));
    fs.mkdirSync(path.join(folders.contentFolder, otherId));
    fs.writeFileSync(path.join(folders.contentFolder, otherId, "preview.jpg"), "");
    expect(workshopItemsNeedRescan([], [itemId], folders.contentFolder)).toBe(true);
    expect(workshopFolderHasValidPack(folders.contentFolder, itemId)).toBe(false);

    const pending = await scanMods(WH3, folders, undefined, undefined, subscribed);
    expect(pending.mods).toHaveLength(1);
    expect(pending.subscribedWorkshopIds).toEqual([itemId]);
    expect(pending.mods[0]).toMatchObject({ workshopId: itemId, pendingDownload: true, isEnabled: false });
    expect(workshopItemsNeedRescan(pending.mods, [itemId], folders.contentFolder)).toBe(false);

    const installed = addPack(itemId, "nested/downloaded.PACK");
    expect(workshopItemsNeedRescan(pending.mods, [itemId], folders.contentFolder)).toBe(true);
    const ready = await scanMods(WH3, folders, undefined, undefined, subscribed);
    expect(ready.mods).toHaveLength(1);
    expect(ready.mods[0].path).toBe(installed);
    expect(ready.mods[0].pendingDownload).toBeUndefined();
    expect(workshopItemsNeedRescan(ready.mods, [itemId], folders.contentFolder)).toBe(false);
  });

  it("keeps in-memory profile edits and does not enable newly discovered siblings", async () => {
    addPack(itemId, "main.pack");
    const mm = new ModManager({ configDir: tmp, log: () => {} });
    mm.currentGame = WH3;
    mm.folderPaths = folders;
    await mm.scanMods(options);
    mm.createPreset("Campaign", false);
    mm.applyPreset("Campaign");
    mm.enableMod("main.pack");
    mm.setModLoadOrder("main.pack", 12);
    addPack(itemId, "extras/extra.pack");
    addPack(otherId, "new.pack");

    await mm.scanMods({ ...options, preserveProfileState: true });
    expect(mm.getActivePresetName()).toBe("Campaign");
    expect(mm.getEnabledMods().map(mod => [mod.name, mod.loadOrder])).toEqual([["main.pack", 12]]);
    expect(mm.getMods().map(mod => mod.name).sort()).toEqual(["extra.pack", "main.pack", "new.pack"]);
    mm.saveCurrentPreset();
    mm.applyPreset("Campaign");
    expect(mm.getEnabledMods().map(mod => mod.name)).toEqual(["main.pack"]);
    await mm.flush();
  });

  it("does not apply a removed pack's preset state to a new sibling if the surviving pack also has an exact match", async () => {
    const old = addPack(itemId, "original.pack");
    addPack(itemId, "kept.pack");
    const mm = new ModManager({ configDir: tmp, log: () => {} });
    mm.currentGame = WH3;
    mm.folderPaths = folders;
    await mm.scanMods(options);
    mm.enableMod("original.pack");
    mm.saveCurrentPreset();
    fs.unlinkSync(old);
    addPack(itemId, "new-sibling.pack");

    await mm.scanMods({ ...options, preserveProfileState: true });
    expect(mm.getEnabledMods()).toHaveLength(0);
    await mm.flush();
  });
});
