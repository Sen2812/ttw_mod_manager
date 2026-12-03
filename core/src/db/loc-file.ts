/**
 * Reader / writer for Total War `.loc` localisation files (`text/db/*.loc`).
 *
 * Layout (little endian):
 *   FF FE "LOC" 00        BOM + signature
 *   u32 version (1)
 *   u32 entry count
 *   entry: u16 keyLength, UTF-16 key, u16 textLength, UTF-16 text, u8 tooltip flag
 */

export interface LocEntry {
  key: string;
  text: string;
  tooltip: boolean;
}

const SIGNATURE = Buffer.from([0xff, 0xfe, 0x4c, 0x4f, 0x43, 0x00]);

export class LocDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocDecodeError";
  }
}

/** Parse a `.loc` payload into its entries. */
export function parseLoc(data: Buffer): LocEntry[] {
  if (data.length < 14 || !data.subarray(0, SIGNATURE.length).equals(SIGNATURE)) {
    throw new LocDecodeError("Not a LOC file");
  }
  const version = data.readUInt32LE(6);
  if (version !== 1) throw new LocDecodeError(`Unsupported LOC version ${version}`);
  const count = data.readUInt32LE(10);
  // Each entry needs at least 5 bytes (two u16 lengths + the flag).
  if (count > (data.length - 14) / 5) throw new LocDecodeError("LOC entry count does not fit the file");

  const entries: LocEntry[] = new Array(count);
  let pos = 14;
  const readString = (): string => {
    if (pos + 2 > data.length) throw new LocDecodeError("LOC data is truncated");
    const length = data.readUInt16LE(pos) * 2;
    pos += 2;
    if (pos + length > data.length) throw new LocDecodeError("LOC data is truncated");
    const text = data.toString("utf16le", pos, pos + length);
    pos += length;
    return text;
  };
  for (let i = 0; i < count; i++) {
    const key = readString();
    const text = readString();
    if (pos >= data.length) throw new LocDecodeError("LOC data is truncated");
    entries[i] = { key, text, tooltip: data[pos++] !== 0 };
  }
  if (pos !== data.length) throw new LocDecodeError("LOC file has trailing bytes");
  return entries;
}

/** Serialise entries to the `.loc` format. */
export function encodeLoc(entries: LocEntry[]): Buffer {
  const parts: Buffer[] = [];
  const head = Buffer.alloc(8);
  head.writeUInt32LE(1, 0);
  head.writeUInt32LE(entries.length, 4);
  parts.push(SIGNATURE, head);
  const str = (value: string): Buffer => {
    const body = Buffer.from(value, "utf16le");
    if (body.length / 2 > 0xffff) throw new Error("LOC string is too long");
    const length = Buffer.alloc(2);
    length.writeUInt16LE(body.length / 2);
    return Buffer.concat([length, body]);
  };
  for (const entry of entries) parts.push(str(entry.key), str(entry.text), Buffer.from([entry.tooltip ? 1 : 0]));
  return Buffer.concat(parts);
}

/** Merge entries into `target`; later calls win (use in load order, lowest priority first). */
export function mergeLoc(target: Map<string, string>, entries: LocEntry[]): void {
  for (const entry of entries) target.set(entry.key, entry.text);
}
