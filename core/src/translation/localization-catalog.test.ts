import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { writePfh5Pack } from "../pack-file/pack-writer";
import { LocalizationCatalog } from "./localization-catalog";

it("checks pack indexes, skips unreadable packs, and detects replaced files", () => {
  const dir = mkdtempSync(join(tmpdir(), "ttw-loc-catalog-"));
  try {
    const translated = join(dir, "translated.pack");
    const graphics = join(dir, "graphics.pack");
    const broken = join(dir, "broken.pack");
    // Invalid loc payload deliberately: the gallery only reads the index.
    writePfh5Pack(translated, [{ name: "text/db/sample.LOC", data: Buffer.from("index probe") }]);
    writePfh5Pack(graphics, [{ name: "ui/sample.png", data: Buffer.from("png") }]);
    writeFileSync(broken, "broken");
    const catalog = new LocalizationCatalog();
    const paths = [translated, graphics, broken, translated];
    expect(catalog.scan(paths)).toEqual({ paths: [translated], unreadable: 1 });
    expect(catalog.scan(paths)).toEqual({ paths: [translated], unreadable: 1 });
    writePfh5Pack(graphics, [{ name: "text/db/new.loc", data: Buffer.from("new entry") }]);
    expect(catalog.scan(paths)).toEqual({ paths: [translated, graphics], unreadable: 1 });
    expect(catalog.scan([graphics])).toEqual({ paths: [graphics], unreadable: 0 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
