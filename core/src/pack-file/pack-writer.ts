/**
 * PFH5 pack writer (Warhammer III format).
 *
 * Builds a complete, uncompressed pack in memory and writes it atomically
 * (temp file in the target directory, then rename), so a crash can never leave a
 * half-written pack for the game to load.
 */

import * as fs from "fs";
import * as path from "path";
import { PackType } from "./pack-reader";

export interface NewPackEntry {
  /** Internal path. Forward slashes are converted to the backslashes the game uses. */
  name: string;
  data: Buffer;
}

export interface BuildPackOptions {
  /** Dependency pack names stored in the header. */
  dependencies?: string[];
  /** Pack type, defaults to {@link PackType.Mod}. */
  packType?: PackType;
}

/** Marker the game accepts in the (otherwise unused) timestamp field of a PFH5 header. */
const HEADER_TIMESTAMP_MARKER = 0x7fffffff;

function internalName(name: string): string {
  return name.replace(/\//g, "\\");
}

/** Serialise a PFH5 pack. Entries are written in the given order. */
export function buildPfh5Pack(entries: NewPackEntry[], options: BuildPackOptions = {}): Buffer {
  if (entries.length === 0) throw new Error("A pack needs at least one entry");
  const seen = new Set<string>();
  const indexParts: Buffer[] = [];
  for (const entry of entries) {
    const name = internalName(entry.name);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) throw new Error(`Invalid or duplicate pack entry name: ${entry.name}`);
    seen.add(key);
    const head = Buffer.alloc(5);
    head.writeUInt32LE(entry.data.length, 0);
    head[4] = 0; // not compressed
    indexParts.push(head, Buffer.from(name, "utf8"), Buffer.from([0]));
  }
  const index = Buffer.concat(indexParts);

  const dependencies = options.dependencies ?? [];
  const dependencyBlock = Buffer.concat(dependencies.flatMap((name) => [Buffer.from(name, "utf8"), Buffer.from([0])]));

  const header = Buffer.alloc(28);
  header.write("PFH5", 0, "latin1");
  header.writeUInt32LE(options.packType ?? PackType.Mod, 4);
  header.writeUInt32LE(dependencies.length, 8);
  header.writeUInt32LE(dependencyBlock.length, 12);
  header.writeUInt32LE(entries.length, 16);
  header.writeUInt32LE(index.length, 20);
  header.writeUInt32LE(HEADER_TIMESTAMP_MARKER, 24);

  return Buffer.concat([header, dependencyBlock, index, ...entries.map((entry) => entry.data)]);
}

/** Write bytes to `target` via a temp file in the same directory. */
export function writeFileAtomic(target: string, content: Buffer, overwrite = true): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (!overwrite && fs.existsSync(target)) throw new Error(`File already exists: ${target}`);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    const fd = fs.openSync(temporary, "w");
    try {
      fs.writeSync(fd, content);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, target);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

/** Build and atomically write a PFH5 pack. */
export function writePfh5Pack(target: string, entries: NewPackEntry[], options: BuildPackOptions & { overwrite?: boolean } = {}): void {
  writeFileAtomic(target, buildPfh5Pack(entries, options), options.overwrite ?? true);
}
