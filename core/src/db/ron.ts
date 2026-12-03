/**
 * Minimal reader for the data-only RON subset used by RPFM schema files.
 *
 * Supported: named structs `(a: 1)`, tuples `(1, 2)`, lists `[..]`, maps `{k: v}`,
 * `Some(..)` / `None`, bare enum variants `StringU8` / `SequenceU16((..))`, numbers,
 * booleans, strings with RON escapes (including `\u{..}`), and `//` / block comments.
 * Input is only ever parsed, never evaluated.
 */

/** A bare identifier, optionally with arguments, e.g. `StringU8` or `SequenceU16((..))`. */
export class RonEnum {
  constructor(
    readonly name: string,
    readonly args: RonValue[] = [],
  ) {}
}

export interface RonStruct {
  [key: string]: RonValue;
}

export type RonValue =
  | string
  | number
  | boolean
  | null
  | RonValue[]
  | RonStruct
  | Map<RonValue, RonValue>
  | RonEnum;

const OPENERS = "([{";

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

export class RonParser {
  pos: number;

  constructor(
    readonly source: string,
    start = 0,
  ) {
    this.pos = start;
  }

  fail(message: string): never {
    throw new Error(`Invalid RON at offset ${this.pos}: ${message}`);
  }

  /** Skip whitespace and comments. */
  skipTrivia(): void {
    const s = this.source;
    for (;;) {
      const ch = s[this.pos];
      if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") {
        this.pos++;
      } else if (ch === "/" && s[this.pos + 1] === "/") {
        const end = s.indexOf("\n", this.pos);
        this.pos = end === -1 ? s.length : end + 1;
      } else if (ch === "/" && s[this.pos + 1] === "*") {
        const end = s.indexOf("*/", this.pos + 2);
        if (end === -1) this.fail("unterminated block comment");
        this.pos = end + 2;
      } else {
        return;
      }
    }
  }

  peek(): string {
    this.skipTrivia();
    return this.source[this.pos] ?? "";
  }

  expect(ch: string): void {
    if (this.peek() !== ch) this.fail(`expected '${ch}' but found '${this.source[this.pos] ?? "end of input"}'`);
    this.pos++;
  }

  /** Consume `ch` if it is next. */
  accept(ch: string): boolean {
    if (this.peek() === ch) {
      this.pos++;
      return true;
    }
    return false;
  }

  readIdentifier(): string {
    this.skipTrivia();
    const start = this.pos;
    if (!isIdentStart(this.source[this.pos] ?? "")) this.fail("expected identifier");
    while (isIdentPart(this.source[this.pos] ?? "")) this.pos++;
    return this.source.slice(start, this.pos);
  }

  readString(): string {
    this.skipTrivia();
    if (this.source[this.pos] !== '"') this.fail("expected string");
    this.pos++;
    const s = this.source;
    let out = "";
    let chunk = this.pos;
    for (;;) {
      const ch = s[this.pos];
      if (ch === undefined) this.fail("unterminated string");
      if (ch === '"') {
        out += s.slice(chunk, this.pos);
        this.pos++;
        return out;
      }
      if (ch === "\\") {
        out += s.slice(chunk, this.pos);
        const next = s[this.pos + 1];
        this.pos += 2;
        switch (next) {
          case "n": out += "\n"; break;
          case "r": out += "\r"; break;
          case "t": out += "\t"; break;
          case "0": out += "\0"; break;
          case "\\": out += "\\"; break;
          case '"': out += '"'; break;
          case "'": out += "'"; break;
          case "u": {
            if (s[this.pos] !== "{") this.fail("bad unicode escape");
            const end = s.indexOf("}", this.pos);
            if (end === -1) this.fail("bad unicode escape");
            out += String.fromCodePoint(parseInt(s.slice(this.pos + 1, end), 16));
            this.pos = end + 1;
            break;
          }
          default: this.fail(`unknown escape \\${next ?? ""}`);
        }
        chunk = this.pos;
        continue;
      }
      this.pos++;
    }
  }

  private readNumber(): number {
    const match = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.source.slice(this.pos, this.pos + 40));
    if (!match) this.fail("expected number");
    this.pos += match[0].length;
    return Number(match[0]);
  }

  /** True when the next tokens are `identifier :` (a named struct field). */
  private atStructField(): boolean {
    const saved = this.pos;
    try {
      this.skipTrivia();
      if (!isIdentStart(this.source[this.pos] ?? "")) return false;
      while (isIdentPart(this.source[this.pos] ?? "")) this.pos++;
      this.skipTrivia();
      return this.source[this.pos] === ":";
    } finally {
      this.pos = saved;
    }
  }

  /** Parse `( ... )`: a named struct or a tuple. */
  private readParenthesized(): RonValue {
    this.expect("(");
    if (this.accept(")")) return [];
    if (this.atStructField()) {
      const struct: RonStruct = {};
      while (!this.accept(")")) {
        const key = this.readIdentifier();
        this.expect(":");
        struct[key] = this.readValue();
        if (this.peek() !== ")") this.expect(",");
      }
      return struct;
    }
    const items: RonValue[] = [];
    while (!this.accept(")")) {
      items.push(this.readValue());
      if (this.peek() !== ")") this.expect(",");
    }
    return items;
  }

  readValue(): RonValue {
    const ch = this.peek();
    if (ch === "(") return this.readParenthesized();
    if (ch === "[") {
      this.pos++;
      const items: RonValue[] = [];
      while (!this.accept("]")) {
        items.push(this.readValue());
        if (this.peek() !== "]") this.expect(",");
      }
      return items;
    }
    if (ch === "{") {
      this.pos++;
      const map = new Map<RonValue, RonValue>();
      while (!this.accept("}")) {
        const key = this.readValue();
        this.expect(":");
        map.set(key, this.readValue());
        if (this.peek() !== "}") this.expect(",");
      }
      return map;
    }
    if (ch === '"') return this.readString();
    if (ch === "-" || (ch >= "0" && ch <= "9")) return this.readNumber();
    if (isIdentStart(ch)) {
      const name = this.readIdentifier();
      if (name === "true") return true;
      if (name === "false") return false;
      if (name === "None") return null;
      if (this.source[this.pos] === "(") {
        const inner = this.readParenthesized();
        if (name === "Some") return Array.isArray(inner) && inner.length === 1 ? inner[0] : inner;
        return new RonEnum(name, Array.isArray(inner) ? inner : [inner]);
      }
      return new RonEnum(name);
    }
    return this.fail(`unexpected '${ch || "end of input"}'`);
  }

  /**
   * Skip one balanced `( [ {` group without building it. Strings and comments are
   * honoured, so brackets inside them are ignored. Leaves `pos` after the closer.
   */
  skipBalanced(): void {
    const s = this.source;
    this.skipTrivia();
    if (!OPENERS.includes(s[this.pos] ?? "#")) this.fail("expected a bracketed value");
    let depth = 0;
    while (this.pos < s.length) {
      const ch = s[this.pos];
      if (ch === '"') {
        this.pos++;
        while (this.pos < s.length && s[this.pos] !== '"') this.pos += s[this.pos] === "\\" ? 2 : 1;
        this.pos++;
        continue;
      }
      if (ch === "/" && s[this.pos + 1] === "/") {
        const end = s.indexOf("\n", this.pos);
        this.pos = end === -1 ? s.length : end + 1;
        continue;
      }
      if (ch === "/" && s[this.pos + 1] === "*") {
        const end = s.indexOf("*/", this.pos + 2);
        this.pos = end === -1 ? s.length : end + 2;
        continue;
      }
      this.pos++;
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        depth--;
        if (depth === 0) return;
      }
    }
    this.fail("unbalanced brackets");
  }
}

/** Parse a complete RON document. */
export function parseRon(source: string): RonValue {
  const parser = new RonParser(source);
  const value = parser.readValue();
  parser.skipTrivia();
  if (parser.pos < source.length) parser.fail("unexpected trailing content");
  return value;
}

/** Look up `key` in a struct (plain object) or a map with string keys. */
export function ronGet(value: RonValue | undefined, key: string): RonValue | undefined {
  if (value instanceof Map) return value.get(key);
  if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof RonEnum)) {
    return (value as RonStruct)[key];
  }
  return undefined;
}
