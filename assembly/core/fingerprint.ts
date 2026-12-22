// CurseForge file fingerprint: MurmurHash2 over the file bytes with the
// whitespace bytes (0x09, 0x0a, 0x0d, 0x20) removed, seed 1. The published
// algorithm (PrismLauncher/packwiz): multiplex 1540483477, finalizer
// h ^= h >> 13; h *= m; h ^= h >> 15, with the length mixed into the seed
// (h = seed ^ len over the *filtered* length). Verified against real
// Hytale jars whose fingerprints CurseForge confirms via
// POST /fingerprints/{gameId} (see tests/fingerprint.test.mjs).
//
// One-shot over a single buffer: the length must be known before the first
// round, so there is no streaming variant. Callers fingerprint the one
// host-capped read they already hold (handlers/installed.ts).

const MULTIPLEX: u32 = 1540483477; // 0x5bd1e995
const SHIFT: u32 = 24;

function isWhitespace(b: u8): bool {
  return b == 0x09 || b == 0x0a || b == 0x0d || b == 0x20;
}

export function fingerprintOf(data: Uint8Array): u32 {
  let len: u32 = 0;
  for (let i = 0; i < data.length; i++) {
    if (!isWhitespace(data[i])) {
      len++;
    }
  }
  let h: u32 = 1 ^ len;

  // Full 4-byte rounds over the filtered stream.
  let chunk = new Uint8Array(4);
  let chunkLen: i32 = 0;
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    if (isWhitespace(b)) {
      continue;
    }
    chunk[chunkLen] = b;
    chunkLen++;
    if (chunkLen == 4) {
      // NOTE: cast each byte to u32 BEFORE shifting. In AssemblyScript the
      // shift result takes the left operand's type, so `chunk[1] << 8` on a
      // u8 truncates to 8 bits (always 0) and the block degenerates to a sum.
      let k: u32 = <u32>chunk[0] | (<u32>chunk[1] << 8) | (<u32>chunk[2] << 16) | (<u32>chunk[3] << 24);
      k = k * MULTIPLEX;
      k ^= k >> SHIFT;
      k = k * MULTIPLEX;
      h = h * MULTIPLEX;
      h ^= k;
      chunkLen = 0;
    }
  }

  // Tail (1-3 bytes), little-endian, as in the MurmurHash2 reference.
  if (chunkLen > 0) {
    let tail: u32 = 0;
    for (let i = chunkLen - 1; i >= 0; i--) {
      tail = (tail << 8) | <u32>chunk[i];
    }
    h ^= tail;
    h = h * MULTIPLEX;
  }

  h ^= h >> 13;
  h = h * MULTIPLEX;
  h ^= h >> 15;
  return h;
}
