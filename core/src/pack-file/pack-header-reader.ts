/**
 * Pack File Header Reader
 *
 * Quick header-only read for .pack files.
 * Extracts movie flag and dependency packs without parsing the file index.
 *
 * Layout matches `parsePackLayout` / `readPackIndex` for PFH4/PFH5 (WH3):
 *   [4] magic
 *   [4] typeAndFlags (low nibble = pack type; Movie = 4)
 *   [4] dependencyCount
 *   [4] dependencySize
 *   [4] fileCount
 *   [4] fileIndexSize
 *   [4|8] timestamp (4 for PFH4+, 8 for PFH2/3)
 *   [optional] extended / PFH6 extra header
 *   [dependencySize] NUL-separated dependency pack names
 */

import { PackHeaderData } from "../types";

/** Minimal binary reader interface — platform-agnostic */
export interface BinaryReader {
  open(): Promise<void>;
  close(): void;
  seek(position: number): Promise<void>;
  readInt32(): Promise<number>;
  readBytes(length: number): Promise<Buffer>;
}

const FLAG_EXTENDED_HEADER = 0x100;
const MAX_DEPENDENCY_SIZE = 1024 * 1024;

/**
 * Read just the header of a pack file to get dependency info and movie flag.
 * Much faster than a full parse.
 */
export async function readPackHeader(
  filePath: string,
  readerFactory: (path: string) => BinaryReader,
): Promise<PackHeaderData> {
  let reader: BinaryReader | undefined;
  let isMovie = false;
  const dependencyPacks: string[] = [];

  try {
    reader = readerFactory(filePath);
    await reader.open();

    const magicBytes = await reader.readBytes(4);
    const magic = magicBytes.toString("utf8", 0, 4);

    const version = getPackVersion(magic);
    if (version === 0) {
      throw new Error(`Unknown pack magic: ${magic}`);
    }

    const typeAndFlags = await reader.readInt32();
    isMovie = (typeAndFlags & 0x0f) === 4;

    await reader.readInt32(); // dependencyCount
    const dependencySize = await reader.readInt32();
    await reader.readInt32(); // fileCount
    await reader.readInt32(); // fileIndexSize

    // Timestamp: PFH2/3 = 8 bytes, PFH4+ = 4 bytes
    if (version <= 3) {
      await reader.readInt32();
      await reader.readInt32();
    } else {
      await reader.readInt32();
    }

    // PFH6 has a 280-byte extra header; extended-header flag adds 20 bytes.
    if (version >= 6) {
      await reader.readBytes(280);
    } else if (typeAndFlags & FLAG_EXTENDED_HEADER) {
      await reader.readBytes(20);
    }

    if (dependencySize > 0 && dependencySize < MAX_DEPENDENCY_SIZE) {
      const depBuf = await reader.readBytes(dependencySize);
      let start = 0;
      for (let i = 0; i < dependencySize; i++) {
        if (depBuf[i] === 0) {
          const name = depBuf.toString("utf8", start, i).trim();
          if (name) dependencyPacks.push(name);
          start = i + 1;
        }
      }
      if (start < dependencySize) {
        const name = depBuf.toString("utf8", start, dependencySize).trim();
        if (name) dependencyPacks.push(name);
      }
    }
  } catch (e) {
    if (e instanceof Error && !e.message.includes("ENOENT")) {
      console.error(`Failed to read pack header: ${filePath}`, e);
    }
  } finally {
    reader?.close();
  }

  return { path: filePath, isMovie, dependencyPacks };
}

/**
 * Determine the pack header version from the magic bytes.
 * Returns 2–6, or 0 if unknown.
 */
export function getPackVersion(magic: string): number {
  const match = magic.match(/^PFH(\d)$/);
  return match ? parseInt(match[1], 10) : 0;
}
