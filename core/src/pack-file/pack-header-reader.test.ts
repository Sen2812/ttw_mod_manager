import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PackType } from "./pack-reader";
import { writePfh5Pack } from "./pack-writer";
import { NodeBinaryReader } from "./node-binary-reader";
import { readPackHeader } from "./pack-header-reader";
import { readPackIndex } from "./pack-index-reader";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ttw-pack-header-"));
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("readPackHeader", () => {
  it("matches readPackIndex for dependencies and movie flag", async () => {
    const file = path.join(dir, "deps.pack");
    writePfh5Pack(
      file,
      [{ name: "db\\dummy", data: Buffer.from("x") }],
      { dependencies: ["data.pack", "other.pack"], packType: PackType.Movie },
    );

    const header = await readPackHeader(file, (p) => new NodeBinaryReader(p));
    const index = await readPackIndex(file);

    expect(header.isMovie).toBe(true);
    expect(header.dependencyPacks).toEqual(["data.pack", "other.pack"]);
    expect(header.dependencyPacks).toEqual(index.dependencyPacks);
    expect(header.isMovie).toBe(index.isMovie);
  });

  it("returns empty dependencies when none are declared", async () => {
    const file = path.join(dir, "plain.pack");
    writePfh5Pack(file, [{ name: "a\\b", data: Buffer.from("y") }]);

    const header = await readPackHeader(file, (p) => new NodeBinaryReader(p));
    expect(header.isMovie).toBe(false);
    expect(header.dependencyPacks).toEqual([]);
  });
});
