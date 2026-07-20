// Standard base64 (RFC 4648) decode. Used to unpack the embedded frontend bundle
// and available to the KV/JSON layers if needed. Encoding is not needed in-guest.

// Lookup table: byte value -> 6-bit sextet, or -1 for non-alphabet characters.
let DECODE_TABLE: StaticArray<i8> | null = null;

function table(): StaticArray<i8> {
  let t = DECODE_TABLE;
  if (t !== null) {
    return t;
  }
  t = new StaticArray<i8>(256);
  for (let i = 0; i < 256; i++) {
    t[i] = -1;
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < alphabet.length; i++) {
    t[alphabet.charCodeAt(i)] = <i8>i;
  }
  DECODE_TABLE = t;
  return t;
}

export function base64Decode(input: string): Uint8Array {
  const t = table();
  const n = input.length;

  // Count valid alphabet characters (skip whitespace and padding) to size output.
  let valid = 0;
  for (let i = 0; i < n; i++) {
    const c = input.charCodeAt(i);
    if (c < 256 && t[c] >= 0) {
      valid++;
    }
  }
  const outLen = (valid * 3) >> 2;
  const out = new Uint8Array(outLen);

  let acc: u32 = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < n; i++) {
    const c = input.charCodeAt(i);
    if (c >= 256) {
      continue;
    }
    const v = t[c];
    if (v < 0) {
      continue;
    }
    acc = (acc << 6) | (<u32>v);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = <u8>((acc >> bits) & 0xff);
    }
  }
  return out;
}
