import { describe, expect, it } from "vitest";
import { RonEnum, RonParser, parseRon, ronGet } from "./ron";

describe("parseRon", () => {
  it("parses named structs, lists, numbers and booleans", () => {
    const value = parseRon(`(
      version: 5, // comment
      /* block */ ratio: -1.5e1,
      enabled: true,
      items: [1, 2, 3,],
    )`);
    expect(ronGet(value, "version")).toBe(5);
    expect(ronGet(value, "ratio")).toBe(-15);
    expect(ronGet(value, "enabled")).toBe(true);
    expect(ronGet(value, "items")).toEqual([1, 2, 3]);
  });

  it("parses Some / None, bare variants and variants with arguments", () => {
    const value = parseRon(`(a: Some("x"), b: None, c: StringU8, d: SequenceU16((version: 1, fields: [])))`);
    expect(ronGet(value, "a")).toBe("x");
    expect(ronGet(value, "b")).toBeNull();
    expect(ronGet(value, "c")).toEqual(new RonEnum("StringU8"));
    const d = ronGet(value, "d") as RonEnum;
    expect(d.name).toBe("SequenceU16");
    expect(ronGet(d.args[0], "version")).toBe(1);
  });

  it("parses tuples and maps with non-string keys", () => {
    const value = parseRon(`(ref: Some(("building_levels", "level_name")), values: {0: "zero", 1: "one"}, empty: {})`);
    expect(ronGet(value, "ref")).toEqual(["building_levels", "level_name"]);
    const values = ronGet(value, "values") as Map<unknown, unknown>;
    expect(values.get(1)).toBe("one");
    expect((ronGet(value, "empty") as Map<unknown, unknown>).size).toBe(0);
  });

  it("decodes string escapes including \\u{...}", () => {
    expect(parseRon(String.raw`"a\"b\\c\n\u{1F600}\0"`)).toBe('a"b\\c\n\u{1F600}\0');
  });

  it("rejects malformed input", () => {
    expect(() => parseRon("(a: )")).toThrow(/Invalid RON/);
    expect(() => parseRon('"open')).toThrow(/unterminated/);
    expect(() => parseRon("(a: 1) trailing")).toThrow(/trailing/);
  });

  it("skipBalanced ignores brackets inside strings and comments", () => {
    const source = `[ "]", /* ] */ ( "}" ) ] tail`;
    const parser = new RonParser(source);
    parser.skipBalanced();
    expect(source.slice(parser.pos).trim()).toBe("tail");
  });
});
