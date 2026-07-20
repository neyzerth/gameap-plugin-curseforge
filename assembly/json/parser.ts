// Minimal recursive-descent JSON parser producing a small DOM. Parses only what
// the backend must act on (Modrinth version objects, request bodies, KV blobs);
// bulk catalogue responses are passed through as raw bytes elsewhere.
//
// Numbers are held as f64 — Modrinth ids are strings and sizes fit well within
// 2^53. Depth is capped to guard against pathological nesting.

export const enum JKind {
  Null,
  Bool,
  Num,
  Str,
  Arr,
  Obj,
}

const MAX_DEPTH: i32 = 64;

export class JVal {
  kind: JKind;
  bool: bool = false;
  num: f64 = 0;
  str: string = "";
  arr: JVal[] = [];
  keys: string[] = [];
  vals: JVal[] = [];

  constructor(kind: JKind) {
    this.kind = kind;
  }

  isObj(): bool {
    return this.kind == JKind.Obj;
  }
  isArr(): bool {
    return this.kind == JKind.Arr;
  }
  isStr(): bool {
    return this.kind == JKind.Str;
  }
  isNum(): bool {
    return this.kind == JKind.Num;
  }

  // Object member lookup (last-wins on duplicate keys, per the parser).
  get(key: string): JVal | null {
    if (this.kind != JKind.Obj) {
      return null;
    }
    for (let i = this.keys.length - 1; i >= 0; i--) {
      if (this.keys[i] == key) {
        return this.vals[i];
      }
    }
    return null;
  }

  at(i: i32): JVal | null {
    if (this.kind != JKind.Arr || i < 0 || i >= this.arr.length) {
      return null;
    }
    return this.arr[i];
  }

  length(): i32 {
    return this.kind == JKind.Arr ? this.arr.length : 0;
  }

  asStr(def: string): string {
    return this.kind == JKind.Str ? this.str : def;
  }

  asF64(def: f64): f64 {
    return this.kind == JKind.Num ? this.num : def;
  }

  asU64(def: u64): u64 {
    return this.kind == JKind.Num ? <u64>this.num : def;
  }

  asBool(def: bool): bool {
    return this.kind == JKind.Bool ? this.bool : def;
  }

  // Convenience: string field of an object, else default.
  getStr(key: string, def: string): string {
    const v = this.get(key);
    return v !== null ? v.asStr(def) : def;
  }

  getF64(key: string, def: f64): f64 {
    const v = this.get(key);
    return v !== null ? v.asF64(def) : def;
  }

  getU64(key: string, def: u64): u64 {
    const v = this.get(key);
    return v !== null ? v.asU64(def) : def;
  }

  getBool(key: string, def: bool): bool {
    const v = this.get(key);
    return v !== null ? v.asBool(def) : def;
  }
}

class Parser {
  buf: Uint8Array;
  pos: i32 = 0;
  ok: bool = true;

  constructor(buf: Uint8Array) {
    this.buf = buf;
  }

  private peek(): i32 {
    return this.pos < this.buf.length ? this.buf[this.pos] : -1;
  }

  private skipWs(): void {
    while (this.pos < this.buf.length) {
      const c = this.buf[this.pos];
      if (c == 0x20 || c == 0x09 || c == 0x0a || c == 0x0d) {
        this.pos++;
      } else {
        break;
      }
    }
  }

  private fail(): JVal {
    this.ok = false;
    return new JVal(JKind.Null);
  }

  parseValue(depth: i32): JVal {
    if (!this.ok) {
      return new JVal(JKind.Null);
    }
    if (depth > MAX_DEPTH) {
      return this.fail();
    }
    this.skipWs();
    const c = this.peek();
    if (c == 0x7b) {
      return this.parseObj(depth);
    }
    if (c == 0x5b) {
      return this.parseArr(depth);
    }
    if (c == 0x22) {
      const s = this.parseStr();
      const v = new JVal(JKind.Str);
      v.str = s;
      return v;
    }
    if (c == 0x74) {
      return this.parseLiteral("true", JKind.Bool, true);
    }
    if (c == 0x66) {
      return this.parseLiteral("false", JKind.Bool, false);
    }
    if (c == 0x6e) {
      return this.parseLiteral("null", JKind.Null, false);
    }
    if (c == 0x2d || (c >= 0x30 && c <= 0x39)) {
      return this.parseNum();
    }
    return this.fail();
  }

  private parseLiteral(word: string, kind: JKind, boolVal: bool): JVal {
    for (let i = 0; i < word.length; i++) {
      if (this.pos >= this.buf.length || this.buf[this.pos] != word.charCodeAt(i)) {
        return this.fail();
      }
      this.pos++;
    }
    const v = new JVal(kind);
    if (kind == JKind.Bool) {
      v.bool = boolVal;
    }
    return v;
  }

  private parseNum(): JVal {
    const start = this.pos;
    if (this.peek() == 0x2d) {
      this.pos++;
    }
    while (this.pos < this.buf.length) {
      const c = this.buf[this.pos];
      const isDigit = c >= 0x30 && c <= 0x39;
      const isPart = c == 0x2e || c == 0x65 || c == 0x45 || c == 0x2b || c == 0x2d;
      if (isDigit || isPart) {
        this.pos++;
      } else {
        break;
      }
    }
    const slice = this.buf.subarray(start, this.pos);
    const s = String.UTF8.decode(slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength));
    const v = new JVal(JKind.Num);
    v.num = parseFloat(s);
    return v;
  }

  private parseStr(): string {
    // Assumes current char is the opening quote.
    this.pos++;
    let out = "";
    while (this.pos < this.buf.length) {
      const c = this.buf[this.pos++];
      if (c == 0x22) {
        return out;
      }
      if (c == 0x5c) {
        if (this.pos >= this.buf.length) {
          this.ok = false;
          return out;
        }
        const e = this.buf[this.pos++];
        if (e == 0x22) {
          out += "\"";
        } else if (e == 0x5c) {
          out += "\\";
        } else if (e == 0x2f) {
          out += "/";
        } else if (e == 0x62) {
          out += String.fromCharCode(0x08);
        } else if (e == 0x66) {
          out += String.fromCharCode(0x0c);
        } else if (e == 0x6e) {
          out += "\n";
        } else if (e == 0x72) {
          out += "\r";
        } else if (e == 0x74) {
          out += "\t";
        } else if (e == 0x75) {
          out += this.parseUnicodeEscape();
        } else {
          this.ok = false;
          return out;
        }
      } else if (c < 0x80) {
        out += String.fromCharCode(c);
      } else {
        // Multi-byte UTF-8: gather the full sequence and decode.
        out += this.decodeUtf8Continuation(c);
      }
    }
    this.ok = false;
    return out;
  }

  private parseUnicodeEscape(): string {
    if (this.pos + 4 > this.buf.length) {
      this.ok = false;
      return "";
    }
    const hi = this.hex4();
    if (hi >= 0xd800 && hi <= 0xdbff) {
      // High surrogate; expect a "\uXXXX" low surrogate.
      if (this.pos + 6 <= this.buf.length && this.buf[this.pos] == 0x5c && this.buf[this.pos + 1] == 0x75) {
        this.pos += 2;
        const lo = this.hex4();
        if (lo >= 0xdc00 && lo <= 0xdfff) {
          const cp = 0x10000 + ((hi - 0xd800) << 10) + (lo - 0xdc00);
          return String.fromCodePoint(cp);
        }
        return String.fromCharCode(hi) + String.fromCharCode(lo);
      }
    }
    return String.fromCharCode(hi);
  }

  private hex4(): i32 {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const c = this.buf[this.pos++];
      let d = 0;
      if (c >= 0x30 && c <= 0x39) {
        d = c - 0x30;
      } else if (c >= 0x61 && c <= 0x66) {
        d = c - 0x61 + 10;
      } else if (c >= 0x41 && c <= 0x46) {
        d = c - 0x41 + 10;
      } else {
        this.ok = false;
        return v;
      }
      v = (v << 4) | d;
    }
    return v;
  }

  private decodeUtf8Continuation(first: u8): string {
    let extra = 0;
    if ((first & 0xe0) == 0xc0) {
      extra = 1;
    } else if ((first & 0xf0) == 0xe0) {
      extra = 2;
    } else if ((first & 0xf8) == 0xf0) {
      extra = 3;
    }
    const startByte = this.pos - 1;
    for (let i = 0; i < extra && this.pos < this.buf.length; i++) {
      this.pos++;
    }
    const slice = this.buf.subarray(startByte, this.pos);
    return String.UTF8.decode(slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength));
  }

  private parseObj(depth: i32): JVal {
    this.pos++;
    const v = new JVal(JKind.Obj);
    this.skipWs();
    if (this.peek() == 0x7d) {
      this.pos++;
      return v;
    }
    while (this.ok) {
      this.skipWs();
      if (this.peek() != 0x22) {
        return this.fail();
      }
      const k = this.parseStr();
      this.skipWs();
      if (this.peek() != 0x3a) {
        return this.fail();
      }
      this.pos++;
      const child = this.parseValue(depth + 1);
      if (!this.ok) {
        return v;
      }
      v.keys.push(k);
      v.vals.push(child);
      this.skipWs();
      const c = this.peek();
      if (c == 0x2c) {
        this.pos++;
        continue;
      }
      if (c == 0x7d) {
        this.pos++;
        return v;
      }
      return this.fail();
    }
    return v;
  }

  private parseArr(depth: i32): JVal {
    this.pos++;
    const v = new JVal(JKind.Arr);
    this.skipWs();
    if (this.peek() == 0x5d) {
      this.pos++;
      return v;
    }
    while (this.ok) {
      const child = this.parseValue(depth + 1);
      if (!this.ok) {
        return v;
      }
      v.arr.push(child);
      this.skipWs();
      const c = this.peek();
      if (c == 0x2c) {
        this.pos++;
        continue;
      }
      if (c == 0x5d) {
        this.pos++;
        return v;
      }
      return this.fail();
    }
    return v;
  }
}

export function parseJson(buf: Uint8Array): JVal | null {
  const p = new Parser(buf);
  const v = p.parseValue(0);
  if (!p.ok) {
    return null;
  }
  return v;
}
