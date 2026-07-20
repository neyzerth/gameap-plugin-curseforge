// URL encoding helpers for building Modrinth API requests.

const UNRESERVED: string = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~";
const HEX: string = "0123456789ABCDEF";

let unreservedSet: StaticArray<bool> | null = null;

function unreserved(): StaticArray<bool> {
  let s = unreservedSet;
  if (s !== null) {
    return s;
  }
  s = new StaticArray<bool>(128);
  for (let i = 0; i < UNRESERVED.length; i++) {
    s[UNRESERVED.charCodeAt(i)] = true;
  }
  unreservedSet = s;
  return s;
}

// Percent-encode a component (RFC 3986 unreserved set kept literal). Operates on
// the UTF-8 encoding of the string.
export function encodeComponent(s: string): string {
  const set = unreserved();
  const buf = Uint8Array.wrap(String.UTF8.encode(s));
  let out = "";
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c < 128 && set[c]) {
      out += String.fromCharCode(c);
    } else {
      out += "%";
      out += HEX.charAt((c >> 4) & 0xf);
      out += HEX.charAt(c & 0xf);
    }
  }
  return out;
}

// Build a JSON array literal of quoted strings, e.g. ["fabric","forge"].
export function jsonStringArray(items: string[]): string {
  let out = "[";
  for (let i = 0; i < items.length; i++) {
    if (i > 0) {
      out += ",";
    }
    out += "\"" + items[i] + "\"";
  }
  out += "]";
  return out;
}
