// SHA-1 over a byte buffer, returning lowercase hex. Used to verify downloaded mod
// files against the sha1 Modrinth publishes for each version file.

// @ts-ignore: decorator
@inline
function rotl(x: u32, n: u32): u32 {
  return (x << n) | (x >>> (32 - n));
}

export function sha1Hex(data: Uint8Array): string {
  let h0: u32 = 0x67452301;
  let h1: u32 = 0xefcdab89;
  let h2: u32 = 0x98badcfe;
  let h3: u32 = 0x10325476;
  let h4: u32 = 0xc3d2e1f0;

  const msgLen = data.length;
  const bitLen: u64 = (<u64>msgLen) * 8;

  // Padded length: message + 0x80 + zeros + 8-byte length, rounded to 64.
  const totalLen = ((msgLen + 8) & ~63) + 64;
  const buf = new Uint8Array(totalLen);
  buf.set(data, 0);
  buf[msgLen] = 0x80;
  for (let i = 0; i < 8; i++) {
    buf[totalLen - 1 - i] = <u8>((bitLen >> (<u64>(8 * i))) & 0xff);
  }

  const w = new StaticArray<u32>(80);
  const start = buf.dataStart;

  for (let off = 0; off < totalLen; off += 64) {
    const base = start + (<usize>off);
    for (let i = 0; i < 16; i++) {
      const p = base + (<usize>(i * 4));
      w[i] =
        ((<u32>load<u8>(p)) << 24) |
        ((<u32>load<u8>(p + 1)) << 16) |
        ((<u32>load<u8>(p + 2)) << 8) |
        (<u32>load<u8>(p + 3));
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f: u32;
      let k: u32;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const tmp = rotl(a, 5) + f + e + k + w[i];
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = tmp;
    }

    h0 += a;
    h1 += b;
    h2 += c;
    h3 += d;
    h4 += e;
  }

  return hex32(h0) + hex32(h1) + hex32(h2) + hex32(h3) + hex32(h4);
}

const HEX: string = "0123456789abcdef";

function hex32(v: u32): string {
  let out = "";
  for (let i = 28; i >= 0; i -= 4) {
    out += HEX.charAt(<i32>((v >> (<u32>i)) & 0xf));
  }
  return out;
}
