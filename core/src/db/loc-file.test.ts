import { describe, expect, it } from "vitest";
import { LocDecodeError, encodeLoc, mergeLoc, parseLoc } from "./loc-file";

describe("loc file", () => {
  it("round-trips entries including non-ASCII text", () => {
    const entries = [
      { key: "a_key", text: "Hello", tooltip: false },
      { key: "b_key", text: "剑士||提示\n第二行", tooltip: true },
      { key: "c_key", text: "", tooltip: false },
    ];
    const encoded = encodeLoc(entries);
    expect(parseLoc(encoded)).toEqual(entries);
    expect(encodeLoc(parseLoc(encoded)).equals(encoded)).toBe(true);
  });

  it("rejects data that is not a loc file", () => {
    expect(() => parseLoc(Buffer.from("not a loc file at all"))).toThrow(LocDecodeError);
  });

  it("merge lets later entries win", () => {
    const map = new Map<string, string>();
    mergeLoc(map, [{ key: "k", text: "old", tooltip: false }]);
    mergeLoc(map, [{ key: "k", text: "new", tooltip: false }]);
    expect(map.get("k")).toBe("new");
  });
});
