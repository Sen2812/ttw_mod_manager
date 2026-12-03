/**
 * Decompression of compressed pack entries.
 *
 * Total War stores a compressed entry as `[u32 uncompressed size][frame]`, where the
 * frame is Zstandard (WH3 default) or LZ4 (frame format). Some entries have the
 * frame at offset 0, and a few packs carry a compression frame despite a wrong
 * index flag, so the decoder tolerates several layouts.
 *
 * - zstd  : Node's built-in `zlib.zstdDecompressSync` (Node >= 22.15, so also Electron 42).
 * - LZ4   : small self-contained frame decoder below (no native dependency).
 * - zlib/deflate: kept as a last-resort fallback for old packs.
 */

import * as zlib from "zlib";

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const LZ4_MAGIC = [0x04, 0x22, 0x4d, 0x18];
const MAX_OUTPUT = 512 * 1024 * 1024;

function matchesAt(data: Uint8Array, offset: number, magic: number[]): boolean {
  if (offset < 0 || offset + magic.length > data.length) return false;
  for (let i = 0; i < magic.length; i++) if (data[offset + i] !== magic[i]) return false;
  return true;
}

/** True when the payload starts with a zstd/LZ4 frame (directly or after a 4-byte size prefix). */
export function hasCompressionFrame(raw: Uint8Array): boolean {
  return [0, 4].some((offset) => matchesAt(raw, offset, ZSTD_MAGIC) || matchesAt(raw, offset, LZ4_MAGIC));
}

class OutputBuffer {
  buffer: Buffer;
  length = 0;

  constructor(initial: number) {
    this.buffer = Buffer.allocUnsafe(Math.max(initial, 64));
  }

  ensure(extra: number): void {
    const needed = this.length + extra;
    if (needed > MAX_OUTPUT) throw new Error("LZ4 output exceeds size limit");
    if (needed <= this.buffer.length) return;
    let capacity = this.buffer.length;
    while (capacity < needed) capacity *= 2;
    const grown = Buffer.allocUnsafe(Math.min(capacity, MAX_OUTPUT));
    this.buffer.copy(grown, 0, 0, this.length);
    this.buffer = grown;
  }

  result(): Buffer {
    return this.buffer.subarray(0, this.length);
  }
}

/** Decode one LZ4 block, appending to `out`. Back-references may reach earlier blocks. */
function decodeLz4Block(src: Uint8Array, start: number, end: number, out: OutputBuffer): void {
  let ip = start;
  while (ip < end) {
    const token = src[ip++];
    let literalLength = token >> 4;
    if (literalLength === 15) {
      let extra: number;
      do {
        if (ip >= end) throw new Error("LZ4 block truncated (literal length)");
        extra = src[ip++];
        literalLength += extra;
      } while (extra === 255);
    }
    if (ip + literalLength > end) throw new Error("LZ4 block truncated (literals)");
    out.ensure(literalLength);
    for (let i = 0; i < literalLength; i++) out.buffer[out.length++] = src[ip++];
    if (ip >= end) return; // the last sequence carries literals only

    if (ip + 2 > end) throw new Error("LZ4 block truncated (offset)");
    const offset = src[ip] | (src[ip + 1] << 8);
    ip += 2;
    if (offset === 0 || offset > out.length) throw new Error("LZ4 block has an invalid match offset");
    let matchLength = token & 15;
    if (matchLength === 15) {
      let extra: number;
      do {
        if (ip >= end) throw new Error("LZ4 block truncated (match length)");
        extra = src[ip++];
        matchLength += extra;
      } while (extra === 255);
    }
    matchLength += 4;
    out.ensure(matchLength);
    // Byte-wise copy on purpose: matches may overlap their own output (RLE-style).
    let from = out.length - offset;
    for (let i = 0; i < matchLength; i++) out.buffer[out.length++] = out.buffer[from++];
  }
}

/** Decode one or more concatenated LZ4 frames (https://github.com/lz4/lz4/blob/dev/doc/lz4_Frame_format.md). */
export function lz4FrameDecompress(src: Uint8Array): Buffer {
  const out = new OutputBuffer(src.length * 4);
  let ip = 0;
  let frames = 0;

  while (ip < src.length) {
    const magic = ip + 4 <= src.length ? Buffer.from(src.buffer, src.byteOffset + ip, 4).readUInt32LE(0) : 0;
    // Skippable frames: 0x184D2A50 – 0x184D2A5F.
    if ((magic & 0xfffffff0) >>> 0 === 0x184d2a50) {
      const size = Buffer.from(src.buffer, src.byteOffset + ip + 4, 4).readUInt32LE(0);
      ip += 8 + size;
      continue;
    }
    if (magic !== 0x184d2204) {
      if (frames > 0) break; // trailing padding after a valid frame
      throw new Error("Not an LZ4 frame");
    }
    ip += 4;
    const flg = src[ip++];
    const bd = src[ip++];
    if (((flg >> 6) & 3) !== 1) throw new Error("Unsupported LZ4 frame version");
    const blockChecksum = (flg & 0x10) !== 0;
    const hasContentSize = (flg & 0x08) !== 0;
    const contentChecksum = (flg & 0x04) !== 0;
    const hasDictId = (flg & 0x01) !== 0;
    if (((bd >> 4) & 7) < 4) throw new Error("Invalid LZ4 block size");
    if (hasContentSize) {
      const declared = Number(Buffer.from(src.buffer, src.byteOffset + ip, 8).readBigUInt64LE(0));
      ip += 8;
      if (declared > MAX_OUTPUT) throw new Error("LZ4 content size exceeds limit");
      out.ensure(declared);
    }
    if (hasDictId) ip += 4;
    ip += 1; // header checksum

    for (;;) {
      if (ip + 4 > src.length) throw new Error("LZ4 frame truncated (block header)");
      const header = Buffer.from(src.buffer, src.byteOffset + ip, 4).readUInt32LE(0);
      ip += 4;
      if (header === 0) break; // end mark
      const uncompressed = (header & 0x80000000) !== 0;
      const size = header & 0x7fffffff;
      if (ip + size > src.length) throw new Error("LZ4 frame truncated (block)");
      if (uncompressed) {
        out.ensure(size);
        for (let i = 0; i < size; i++) out.buffer[out.length++] = src[ip + i];
      } else {
        decodeLz4Block(src, ip, ip + size, out);
      }
      ip += size + (blockChecksum ? 4 : 0);
    }
    if (contentChecksum) ip += 4;
    frames++;
  }
  if (frames === 0) throw new Error("Empty LZ4 payload");
  return Buffer.from(out.result());
}

function zstdDecompress(data: Uint8Array): Buffer {
  const decompress = (zlib as unknown as { zstdDecompressSync?: (b: Uint8Array) => Buffer }).zstdDecompressSync;
  if (typeof decompress !== "function") {
    throw new Error("This Node.js runtime has no built-in zstd support (need Node >= 22.15)");
  }
  return decompress(data);
}

/**
 * Decompress a pack entry payload. Throws when no supported layout matches.
 * @param name Entry path, used only for error messages.
 */
export function decompressEntryPayload(raw: Buffer, name: string): Buffer {
  const offsets: number[] = [];
  const add = (value: number): void => {
    if (value >= 0 && value < raw.length && !offsets.includes(value)) offsets.push(value);
  };
  add(4);
  add(0);
  for (let i = 0; i <= Math.min(32, Math.max(0, raw.length - 4)); i++) {
    if (matchesAt(raw, i, ZSTD_MAGIC) || matchesAt(raw, i, LZ4_MAGIC)) add(i);
  }
  [8, 12, 16].forEach(add);

  let lastError: unknown;
  for (const offset of offsets) {
    try {
      if (matchesAt(raw, offset, ZSTD_MAGIC)) return zstdDecompress(raw.subarray(offset));
      if (matchesAt(raw, offset, LZ4_MAGIC)) return lz4FrameDecompress(raw.subarray(offset));
    } catch (error) {
      lastError = error;
    }
  }
  for (const offset of offsets) {
    for (const inflate of [zlib.inflateRawSync, zlib.inflateSync]) {
      try {
        return inflate(raw.subarray(offset));
      } catch (error) {
        lastError = error;
      }
    }
  }
  const reason = lastError instanceof Error ? lastError.message : "unsupported compression";
  throw new Error(`Cannot decompress pack entry ${name}: ${reason}`);
}
