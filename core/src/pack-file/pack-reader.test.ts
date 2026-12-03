import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PackFile, PackType, normalizeEntryName, withPack } from "./pack-reader";
import { buildPfh5Pack, writePfh5Pack } from "./pack-writer";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ttw-pack-"));
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const entries = [
  { name: "db/main_units_tables/data__", data: Buffer.from("table bytes") },
  { name: "text\\db\\names.loc", data: Buffer.from("loc") },
  { name: "ui/units/icons/a.png", data: Buffer.alloc(0) },
];

describe("pack writer + reader", () => {
  it("round-trips entries, dependencies and pack type", () => {
    const file = path.join(dir, "a.pack");
    writePfh5Pack(file, entries, { dependencies: ["data.pack", "other.pack"], packType: PackType.Movie });
    const pack = PackFile.open(file);
    try {
      expect(pack.layout.magic).toBe("PFH5");
      expect(pack.layout.packType).toBe(PackType.Movie);
      expect(pack.dependencies).toEqual(["data.pack", "other.pack"]);
      expect(pack.entries.map((e) => e.name)).toEqual([
        "db\\main_units_tables\\data__", // forward slashes become backslashes
        "text\\db\\names.loc",
        "ui\\units\\icons\\a.png",
      ]);
      expect(pack.read(pack.entries[0]).toString()).toBe("table bytes");
      expect(pack.read(pack.entries[2]).length).toBe(0);
      expect(pack.entries.every((e) => !e.compressed)).toBe(true);
    } finally {
      pack.close();
    }
  });

  it("finds entries case- and slash-insensitively and lists by prefix", () => {
    const file = path.join(dir, "b.pack");
    writePfh5Pack(file, entries);
    withPack(file, (pack) => {
      expect(pack.find("DB/Main_Units_Tables/DATA__")?.size).toBe(11);
      expect(pack.find("missing")).toBeUndefined();
      expect(pack.list("text/db").map((e) => e.name)).toEqual(["text\\db\\names.loc"]);
    });
  });

  it("reads PFH5 packs that use index timestamps and the MFH wrapper", () => {
    const base = buildPfh5Pack([{ name: "a\\b", data: Buffer.from("xyz") }]);
    // Rebuild with the timestamp flag (0x40): each index entry gets 4 extra bytes.
    const headerSize = 28;
    const indexSize = base.readUInt32LE(20);
    const index = base.subarray(headerSize, headerSize + indexSize);
    const withStamp = Buffer.concat([index.subarray(0, 4), Buffer.alloc(4), index.subarray(4)]);
    const header = Buffer.from(base.subarray(0, headerSize));
    header.writeUInt32LE(PackType.Mod | 0x40, 4);
    header.writeUInt32LE(withStamp.length, 20);
    const stamped = Buffer.concat([header, withStamp, base.subarray(headerSize + indexSize)]);
    const stampedFile = path.join(dir, "stamped.pack");
    fs.writeFileSync(stampedFile, stamped);
    withPack(stampedFile, (pack) => {
      expect(pack.layout.hasIndexTimestamps).toBe(true);
      expect(pack.read(pack.entries[0]).toString()).toBe("xyz");
    });

    const wrapped = Buffer.concat([Buffer.from("MFH1"), Buffer.alloc(4), base]);
    const wrappedFile = path.join(dir, "wrapped.pack");
    fs.writeFileSync(wrappedFile, wrapped);
    withPack(wrappedFile, (pack) => {
      expect(pack.layout.headerSize).toBe(8 + 28);
      expect(pack.read(pack.entries[0]).toString()).toBe("xyz");
    });
  });

  it("rejects invalid packs", () => {
    const junk = path.join(dir, "junk.pack");
    fs.writeFileSync(junk, "this is not a pack file at all");
    expect(() => PackFile.open(junk)).toThrow(/Not a valid pack/);

    const truncated = path.join(dir, "truncated.pack");
    const good = buildPfh5Pack(entries);
    fs.writeFileSync(truncated, good.subarray(0, good.length - 5));
    expect(() => PackFile.open(truncated)).toThrow(/exceeds file size/);

    expect(() => PackFile.open(path.join(dir, "nope.pack"))).toThrow(/ENOENT/);
  });

  it("refuses to read after close", () => {
    const file = path.join(dir, "c.pack");
    writePfh5Pack(file, entries);
    const pack = PackFile.open(file);
    const entry = pack.entries[0];
    pack.close();
    expect(() => pack.read(entry)).toThrow(/closed/);
  });
});

describe("pack writer", () => {
  it("rejects empty and duplicate entry sets", () => {
    expect(() => buildPfh5Pack([])).toThrow(/at least one entry/);
    expect(() =>
      buildPfh5Pack([
        { name: "a/b", data: Buffer.alloc(1) },
        { name: "A\\B", data: Buffer.alloc(1) },
      ]),
    ).toThrow(/duplicate/i);
  });

  it("does not overwrite when asked not to, and leaves no temp files", () => {
    const file = path.join(dir, "d.pack");
    writePfh5Pack(file, entries);
    expect(() => writePfh5Pack(file, entries, { overwrite: false })).toThrow(/already exists/);
    writePfh5Pack(file, [{ name: "x", data: Buffer.from("1") }]); // overwrite allowed by default
    expect(fs.readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    withPack(file, (pack) => expect(pack.entries).toHaveLength(1));
  });
});

describe("normalizeEntryName", () => {
  it("lowercases and unifies separators", () => {
    expect(normalizeEntryName("DB\\Foo/Bar")).toBe("db/foo/bar");
  });
});
