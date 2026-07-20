// Minimal streaming JSON writer. Emits UTF-8 bytes, escapes strings per RFC 8259,
// and tracks whether a comma is needed between items. No external dependency.

export class JsonWriter {
  private parts: string[] = [];
  private needComma: bool = false;

  private sep(): void {
    if (this.needComma) {
      this.parts.push(",");
    }
    this.needComma = false;
  }

  beginObj(): void {
    this.sep();
    this.parts.push("{");
  }

  endObj(): void {
    this.parts.push("}");
    this.needComma = true;
  }

  beginArr(): void {
    this.sep();
    this.parts.push("[");
  }

  endArr(): void {
    this.parts.push("]");
    this.needComma = true;
  }

  // Object key. The following value call must not emit a leading comma.
  key(k: string): void {
    this.sep();
    this.parts.push(escape(k));
    this.parts.push(":");
    this.needComma = false;
  }

  str(v: string): void {
    this.sep();
    this.parts.push(escape(v));
    this.needComma = true;
  }

  int(v: i64): void {
    this.sep();
    this.parts.push(v.toString());
    this.needComma = true;
  }

  uint(v: u64): void {
    this.sep();
    this.parts.push(v.toString());
    this.needComma = true;
  }

  num(v: f64): void {
    this.sep();
    if (isNaN(v) || !isFinite(v)) {
      this.parts.push("null");
    } else {
      this.parts.push(v.toString());
    }
    this.needComma = true;
  }

  bool(v: bool): void {
    this.sep();
    this.parts.push(v ? "true" : "false");
    this.needComma = true;
  }

  nul(): void {
    this.sep();
    this.parts.push("null");
    this.needComma = true;
  }

  // Embed already-encoded JSON bytes as a value (e.g. an upstream pass-through blob).
  raw(json: string): void {
    this.sep();
    this.parts.push(json);
    this.needComma = true;
  }

  toBytes(): Uint8Array {
    const s = this.parts.join("");
    return Uint8Array.wrap(String.UTF8.encode(s));
  }

  toString(): string {
    return this.parts.join("");
  }
}

const HEX: string = "0123456789abcdef";

function escape(s: string): string {
  let out = "\"";
  const n = s.length;
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i);
    if (c == 0x22) {
      out += "\\\"";
    } else if (c == 0x5c) {
      out += "\\\\";
    } else if (c == 0x08) {
      out += "\\b";
    } else if (c == 0x0c) {
      out += "\\f";
    } else if (c == 0x0a) {
      out += "\\n";
    } else if (c == 0x0d) {
      out += "\\r";
    } else if (c == 0x09) {
      out += "\\t";
    } else if (c < 0x20) {
      out += "\\u00";
      out += HEX.charAt((c >> 4) & 0xf);
      out += HEX.charAt(c & 0xf);
    } else {
      out += String.fromCharCode(c);
    }
  }
  out += "\"";
  return out;
}
