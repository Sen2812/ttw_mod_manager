import * as zlib from "zlib";
import { describe, expect, it } from "vitest";
import { decompressEntryPayload, hasCompressionFrame, lz4FrameDecompress } from "./pack-compression";

const MAGIC = [0x04, 0x22, 0x4d, 0x18];
const END_MARK = [0, 0, 0, 0];

function frame(blocks: Array<{ data: number[]; raw?: boolean }>): Buffer {
  const body: number[] = [];
  for (const block of blocks) {
    const size = Buffer.alloc(4);
    size.writeUInt32LE((block.data.length | (block.raw ? 0x80000000 : 0)) >>> 0);
    body.push(...size, ...block.data);
  }
  // FLG 0x60: version 1, independent blocks. BD 0x40: 64 KiB. Header checksum is not verified.
  return Buffer.from([...MAGIC, 0x60, 0x40, 0x00, ...body, ...END_MARK]);
}

describe("lz4FrameDecompress", () => {
  it("decodes literals plus a back-reference", () => {
    // token 0x35: 3 literals, match length 5+4=9, offset 3
    const input = frame([{ data: [0x35, 0x61, 0x62, 0x63, 0x03, 0x00] }]);
    expect(lz4FrameDecompress(input).toString()).toBe("abcabcabcabc");
  });

  it("handles overlapping matches (run-length style)", () => {
    // 1 literal 'a', match length 6+4=10 at offset 1
    const input = frame([{ data: [0x16, 0x61, 0x01, 0x00] }]);
    expect(lz4FrameDecompress(input).toString()).toBe("a".repeat(11));
  });

  it("decodes extended literal lengths", () => {
    const text = "0123456789abcdefghij"; // 20 literals => 15 + 5
    const input = frame([{ data: [0xf0, 0x05, ...Buffer.from(text)] }]);
    expect(lz4FrameDecompress(input).toString()).toBe(text);
  });

  it("decodes stored (uncompressed) blocks and multiple blocks", () => {
    const input = frame([
      { data: [...Buffer.from("hello ")], raw: true },
      { data: [...Buffer.from("world")], raw: true },
    ]);
    expect(lz4FrameDecompress(input).toString()).toBe("hello world");
  });

  it("allows back-references into the previous block", () => {
    const input = frame([
      { data: [...Buffer.from("abc")], raw: true },
      // literal 'x', then copy 5 bytes from offset 4 — which points into block 1 ("abcx" + "abcxa")
      { data: [0x11, 0x78, 0x04, 0x00] },
    ]);
    expect(lz4FrameDecompress(input).toString()).toBe("abcxabcxa");
  });

  it("rejects bad frames and corrupt blocks", () => {
    expect(() => lz4FrameDecompress(Buffer.from("not lz4 data"))).toThrow(/Not an LZ4 frame/);
    expect(() => lz4FrameDecompress(frame([{ data: [0x10, 0x61, 0x05, 0x00] }]))).toThrow(/offset/);
    expect(() => lz4FrameDecompress(Buffer.from([...MAGIC, 0x60, 0x40, 0x00, 0xff, 0xff, 0, 0]))).toThrow(/truncated/);
  });
});

describe("decompressEntryPayload", () => {
  function withSizePrefix(size: number, payload: Buffer): Buffer {
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32LE(size);
    return Buffer.concat([prefix, payload]);
  }

  it("decodes the CA layout [u32 size][lz4 frame]", () => {
    const raw = withSizePrefix(12, frame([{ data: [0x35, 0x61, 0x62, 0x63, 0x03, 0x00] }]));
    expect(hasCompressionFrame(raw)).toBe(true);
    expect(decompressEntryPayload(raw, "x").toString()).toBe("abcabcabcabc");
  });

  it("decodes a frame at offset 0", () => {
    const raw = frame([{ data: [...Buffer.from("plain")], raw: true }]);
    expect(decompressEntryPayload(raw, "x").toString()).toBe("plain");
  });

  const zstd = (zlib as unknown as { zstdCompressSync?: (b: Buffer) => Buffer }).zstdCompressSync;
  it.skipIf(!zstd)("decodes the CA layout [u32 size][zstd frame]", () => {
    const text = Buffer.from("zstd payload ".repeat(200));
    const raw = withSizePrefix(text.length, zstd!(text));
    expect(hasCompressionFrame(raw)).toBe(true);
    expect(decompressEntryPayload(raw, "x").equals(text)).toBe(true);
  });

  it("falls back to zlib and reports undecodable data", () => {
    const text = Buffer.from("deflate me ".repeat(50));
    expect(decompressEntryPayload(zlib.deflateSync(text), "x").equals(text)).toBe(true);
    expect(() => decompressEntryPayload(Buffer.from("definitely not compressed"), "broken.bin")).toThrow(
      /Cannot decompress pack entry broken\.bin/,
    );
  });
});
