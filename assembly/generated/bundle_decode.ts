// Lazily decodes and caches the embedded frontend bundle. The base64 chunk arrays
// are produced by scripts/embed-frontend.mjs; decoding happens once per process.

import { JS_CHUNKS, CSS_CHUNKS } from "./frontend_bundle";
import { base64Decode } from "../core/base64";

let jsCache: Uint8Array | null = null;
let cssCache: Uint8Array | null = null;

function decodeChunks(chunks: string[]): Uint8Array {
  let total = 0;
  const parts = new Array<Uint8Array>(chunks.length);
  for (let i = 0; i < chunks.length; i++) {
    const p = base64Decode(chunks[i]);
    parts[i] = p;
    total += p.length;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], off);
    off += parts[i].length;
  }
  return out;
}

export function frontendBundle(): Uint8Array {
  let c = jsCache;
  if (c === null) {
    c = decodeChunks(JS_CHUNKS);
    jsCache = c;
  }
  return c;
}

export function frontendStyles(): Uint8Array {
  let c = cssCache;
  if (c === null) {
    c = decodeChunks(CSS_CHUNKS);
    cssCache = c;
  }
  return c;
}
