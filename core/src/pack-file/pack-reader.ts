/**
 * Full-featured .pack reader (PFH2 – PFH6).
 *
 * Unlike `readPackIndex` (which only lists names + sizes for conflict
 * detection), this reader exposes every entry's absolute offset, stored size and
 * compression flag, so entry payloads can be read and decompressed on demand.
 *
 * Header layout (little endian):
 *   [MFH prefix: "MFH?" + 4 bytes]   optional wrapper, magic then sits at offset 8
 *   magic            4   "PFH2" … "PFH6"
 *   typeAndFlags     4   low nibble = pack type, higher bits = flags
 *   dependencyCount  4
 *   dependencySize   4
 *   fileCount        4
 *   fileIndexSize    4
 *   timestamp        8 (PFH2/PFH3) or 4 (PFH4+)
 *   extra header     280 (PFH6) | 20 (extended-header flag) | 0
 *   dependency block (NUL separated names)
 *   file index:  per entry  size(4) [timestamp(8|4) if flag 0x40] [compressed(1) for PFH5/6] name\0
 *   payloads
 */

import * as fs from "fs";
import { decompressEntryPayload, hasCompressionFrame } from "./pack-compression";

const PACK_MAGICS = new Set(["PFH2", "PFH3", "PFH4", "PFH5", "PFH6"]);
const FLAG_INDEX_TIMESTAMPS = 0x40;
const FLAG_ENCRYPTED_INDEX = 0x80;
const FLAG_EXTENDED_HEADER = 0x100;
const MAX_INDEX_SIZE = 128 * 1024 * 1024;

/** Pack type stored in the low nibble of `typeAndFlags`. */
export enum PackType {
  Boot = 0,
  Release = 1,
  Patch = 2,
  Mod = 3,
  Movie = 4,
}

export interface PackLayout {
  magic: string;
  typeAndFlags: number;
  packType: number;
  dependencyCount: number;
  dependencySize: number;
  fileCount: number;
  fileIndexSize: number;
  /** Absolute offset where the dependency block starts. */
  headerSize: number;
  hasIndexTimestamps: boolean;
  hasCompressionFlag: boolean;
  isEncryptedIndex: boolean;
  fileSize: number;
}

export interface PackEntry {
  /** Internal path exactly as stored (WH3 uses backslashes). */
  name: string;
  /** Absolute byte offset of the payload inside the pack file. */
  offset: number;
  /** Stored size in bytes (compressed size when `compressed`). */
  size: number;
  /** Compression flag from the index (PFH5/PFH6 only). */
  compressed: boolean;
}

/** Normalise an internal path for lookups: lowercase, forward slashes. */
export function normalizeEntryName(name: string): string {
  return name.replace(/\\/g, "/").toLowerCase();
}

function readExact(fd: number, length: number, position: number): Buffer {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, buffer, done, length - done, position + done);
    if (n === 0) break;
    done += n;
  }
  return done === length ? buffer : buffer.subarray(0, done);
}

/** Parse the header. Returns null when the file is not a recognised pack. */
export function parsePackLayout(fd: number, fileSize: number): PackLayout | null {
  const prefix = readExact(fd, 12, 0);
  if (prefix.length < 12) return null;
  const prefixMagic = prefix.toString("latin1", 0, 3);
  const magicOffset =
    prefixMagic === "MFH" && PACK_MAGICS.has(prefix.toString("latin1", 8, 12)) ? 8 : 0;
  const magic = prefix.toString("latin1", magicOffset, magicOffset + 4);
  if (!PACK_MAGICS.has(magic)) return null;

  const fixed = readExact(fd, 4 + 16, magicOffset + 4);
  if (fixed.length < 20) return null;
  const typeAndFlags = fixed.readUInt32LE(0);
  const dependencyCount = fixed.readUInt32LE(4);
  const dependencySize = fixed.readUInt32LE(8);
  const fileCount = fixed.readUInt32LE(12);
  const fileIndexSize = fixed.readUInt32LE(16);

  const timestampSize = magic === "PFH2" || magic === "PFH3" ? 8 : 4;
  const extraHeaderSize =
    magic === "PFH6" ? 280 : typeAndFlags & FLAG_EXTENDED_HEADER ? 20 : 0;
  const headerSize = magicOffset + 4 + 4 + 16 + timestampSize + extraHeaderSize;

  if (
    dependencySize > MAX_INDEX_SIZE ||
    fileIndexSize > MAX_INDEX_SIZE ||
    headerSize + dependencySize + fileIndexSize > fileSize
  ) {
    return null;
  }

  return {
    magic,
    typeAndFlags,
    packType: typeAndFlags & 0x0f,
    dependencyCount,
    dependencySize,
    fileCount,
    fileIndexSize,
    headerSize,
    hasIndexTimestamps: (typeAndFlags & FLAG_INDEX_TIMESTAMPS) !== 0,
    hasCompressionFlag: magic === "PFH5" || magic === "PFH6",
    isEncryptedIndex: (typeAndFlags & FLAG_ENCRYPTED_INDEX) !== 0,
    fileSize,
  };
}

function parseDependencies(block: Buffer): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  let start = 0;
  for (let i = 0; i <= block.length; i++) {
    if (i === block.length || block[i] === 0) {
      const raw = block.toString("utf8", start, i).trim();
      start = i + 1;
      if (!raw) continue;
      const name = raw.replace(/\\/g, "/").split("/").pop() ?? "";
      const key = name.toLowerCase();
      if (name && !seen.has(key)) {
        seen.add(key);
        result.push(name);
      }
    }
  }
  return result;
}

function parseEntries(layout: PackLayout, index: Buffer, indexStart: number): PackEntry[] {
  const timestampSize = layout.hasIndexTimestamps ? (layout.magic === "PFH2" || layout.magic === "PFH3" ? 8 : 4) : 0;
  const flagSize = layout.hasCompressionFlag ? 1 : 0;
  const fixed = 4 + timestampSize + flagSize;
  const entries: PackEntry[] = [];
  let dataOffset = indexStart + index.length;
  let cursor = 0;

  for (let i = 0; i < layout.fileCount; i++) {
    if (cursor + fixed > index.length) throw new Error("Pack file index is truncated");
    const size = index.readUInt32LE(cursor);
    const compressed = flagSize === 1 && index[cursor + 4 + timestampSize] !== 0;
    cursor += fixed;
    const end = index.indexOf(0, cursor);
    if (end <= cursor) throw new Error("Pack file index is corrupt (bad entry name)");
    if (dataOffset + size > layout.fileSize) throw new Error("Pack entry exceeds file size");
    entries.push({
      name: index.toString("utf8", cursor, end),
      offset: dataOffset,
      size,
      compressed,
    });
    dataOffset += size;
    cursor = end + 1;
  }
  if (cursor !== index.length) throw new Error("Pack file index has trailing bytes");
  return entries;
}

/**
 * An opened pack file. Reads the header and index eagerly (cheap even for
 * ~1 GB packs such as ui.pack) and payloads lazily.
 */
export class PackFile {
  readonly path: string;
  readonly layout: PackLayout;
  readonly dependencies: string[];
  readonly entries: PackEntry[];
  private fd: number | null;
  private lookup: Map<string, PackEntry> | null = null;

  private constructor(
    path: string,
    fd: number,
    layout: PackLayout,
    dependencies: string[],
    entries: PackEntry[],
  ) {
    this.path = path;
    this.fd = fd;
    this.layout = layout;
    this.dependencies = dependencies;
    this.entries = entries;
  }

  /** Open a pack and read its index. Throws when the file is not a valid pack. */
  static open(path: string): PackFile {
    const fd = fs.openSync(path, "r");
    try {
      const layout = parsePackLayout(fd, fs.fstatSync(fd).size);
      if (!layout) throw new Error(`Not a valid pack file: ${path}`);
      if (layout.isEncryptedIndex) throw new Error(`Encrypted pack index is not supported: ${path}`);
      const dependencies = parseDependencies(readExact(fd, layout.dependencySize, layout.headerSize));
      const indexStart = layout.headerSize + layout.dependencySize;
      const index = readExact(fd, layout.fileIndexSize, indexStart);
      if (index.length !== layout.fileIndexSize) throw new Error("Pack file index is truncated");
      return new PackFile(path, fd, layout, dependencies, parseEntries(layout, index, indexStart));
    } catch (error) {
      fs.closeSync(fd);
      throw error;
    }
  }

  /** Find an entry by internal path (case and slash insensitive). */
  find(name: string): PackEntry | undefined {
    if (!this.lookup) {
      this.lookup = new Map();
      for (const entry of this.entries) {
        const key = normalizeEntryName(entry.name);
        if (!this.lookup.has(key)) this.lookup.set(key, entry);
      }
    }
    return this.lookup.get(normalizeEntryName(name));
  }

  /** All entries whose normalised path starts with `prefix` (normalised the same way). */
  list(prefix: string): PackEntry[] {
    const wanted = normalizeEntryName(prefix);
    return this.entries.filter((entry) => normalizeEntryName(entry.name).startsWith(wanted));
  }

  /** Raw stored bytes of an entry (still compressed when the entry is). */
  readRaw(entry: PackEntry): Buffer {
    if (this.fd === null) throw new Error("Pack file is closed");
    const buffer = readExact(this.fd, entry.size, entry.offset);
    if (buffer.length !== entry.size) throw new Error(`Pack changed while reading: ${entry.name}`);
    return buffer;
  }

  /** Entry payload, decompressed when the index flag or a compression frame says so. */
  read(entry: PackEntry): Buffer {
    const raw = this.readRaw(entry);
    if (entry.compressed || hasCompressionFrame(raw)) return decompressEntryPayload(raw, entry.name);
    return raw;
  }

  close(): void {
    if (this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
    }
  }
}

/** Open, run `fn`, always close. */
export function withPack<T>(path: string, fn: (pack: PackFile) => T): T {
  const pack = PackFile.open(path);
  try {
    return fn(pack);
  } finally {
    pack.close();
  }
}
