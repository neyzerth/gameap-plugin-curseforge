// Debug build entry: the full ABI surface plus test-only exports the Node harness
// uses to exercise pure helpers directly. The release build (index.ts) never ships
// these.

export * from "./index";

import { packOwned, viewBytes } from "./abi/memory";
import { sha1Hex } from "./core/sha1";
import { base64Decode } from "./core/base64";

// __test_sha1(ptr,size) -> packed hex string of the sha1 of the input bytes.
export function __test_sha1(ptr: u32, size: u32): u64 {
  const hex = sha1Hex(viewBytes(ptr, size));
  return packOwned(Uint8Array.wrap(String.UTF8.encode(hex)));
}

// __test_base64(ptr,size) -> packed decoded bytes of the input base64 ASCII.
export function __test_base64(ptr: u32, size: u32): u64 {
  const input = String.UTF8.decode(viewBytes(ptr, size).slice().buffer);
  return packOwned(base64Decode(input));
}
