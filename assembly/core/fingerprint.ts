// CurseForge file fingerprint: MurmurHash2 over the file bytes with the
// whitespace bytes (0x09, 0x0a, 0x0d, 0x20) removed, seed 1. The published
// algorithm (PrismLauncher/packwiz): multiplex 1540483477, finalizer
// h ^= h >> 13; h *= m; h ^= h >> 15, with the length mixed into the seed
// (h = seed ^ len over the *filtered* length). Verified against real
// Hytale jars whose fingerprints CurseForge confirms via
// POST /fingerprints/{gameId} (see tests/fingerprint.test.mjs).
//
// The length mixes into the seed, rounds multiply it through, and integer
// multiplication does not distribute over the rounds' XORs — so there is
// no single-pass streaming form with an unknown length. fingerprintOf()
// is the one-shot version over a held buffer; Fingerprinter is the
// two-pass streaming form (count the filtered length first, then hash
// with the seed known) used for files read window-by-window from the node.

const MULTIPLEX: u32 = 1540483477; // 0x5bd1e995
const SHIFT: u32 = 24;

export function isFingerprintWhitespace(b: u8): bool {
  return b == 0x09 || b == 0x0a || b == 0x0d || b == 0x20;
}

@inline
function mixBlock(kIn: u32): u32 {
  let k = kIn * MULTIPLEX;
  k ^= k >> SHIFT;
  return k * MULTIPLEX;
}

export function fingerprintOf(data: Uint8Array): u32 {
  let len: u32 = 0;
  for (let i = 0; i < data.length; i++) {
    if (!isFingerprintWhitespace(data[i])) {
      len++;
    }
  }
  let h: u32 = 1 ^ len;

  // Full 4-byte rounds over the filtered stream.
  let chunk = new Uint8Array(4);
  let chunkLen: i32 = 0;
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    if (isFingerprintWhitespace(b)) {
      continue;
    }
    chunk[chunkLen] = b;
    chunkLen++;
    if (chunkLen == 4) {
      // NOTE: cast each byte to u32 BEFORE shifting. In AssemblyScript the
      // shift result takes the left operand's type, so `chunk[1] << 8` on a
      // u8 truncates to 8 bits (always 0) and the block degenerates to a sum.
      let k: u32 = <u32>chunk[0] | (<u32>chunk[1] << 8) | (<u32>chunk[2] << 16) | (<u32>chunk[3] << 24);
      k = mixBlock(k);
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

// Incremental fingerprinter fed window-by-window. The caller counts the
// filtered length in a first pass (countFiltered), then feeds the same
// bytes here with the seed known; finish() must equal fingerprintOf over
// the concatenation (tested). finish() with a wrong length yields a wrong
// fingerprint — CurseForge simply finds no match.
export class Fingerprinter {
  private h: u32;
  private chunk: Uint8Array;
  private chunkLen: i32;

  constructor(filteredLength: u32) {
    this.h = 1 ^ filteredLength;
    this.chunk = new Uint8Array(4);
    this.chunkLen = 0;
  }

  update(data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      const b = data[i];
      if (isFingerprintWhitespace(b)) {
        continue;
      }
      this.chunk[this.chunkLen] = b;
      this.chunkLen++;
      if (this.chunkLen == 4) {
        let k: u32 = <u32>this.chunk[0] | (<u32>this.chunk[1] << 8) | (<u32>this.chunk[2] << 16) | (<u32>this.chunk[3] << 24);
        k = mixBlock(k);
        this.h = this.h * MULTIPLEX;
        this.h ^= k;
        this.chunkLen = 0;
      }
    }
  }

  finish(): u32 {
    let h = this.h;
    if (this.chunkLen > 0) {
      let tail: u32 = 0;
      for (let i = this.chunkLen - 1; i >= 0; i--) {
        tail = (tail << 8) | <u32>this.chunk[i];
      }
      h ^= tail;
      h = h * MULTIPLEX;
    }
    h ^= h >> 13;
    h = h * MULTIPLEX;
    h ^= h >> 15;
    return h;
  }
}

// Count of non-whitespace bytes — the filtered length the seed needs.
export function countFiltered(data: Uint8Array): u32 {
  let n: u32 = 0;
  for (let i = 0; i < data.length; i++) {
    if (!isFingerprintWhitespace(data[i])) {
      n++;
    }
  }
  return n;
}
