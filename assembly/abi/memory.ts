// Helpers for moving protobuf payloads across the ABI boundary.
//
// Packed return value: u64 = (ptr << 32) | size. A guest error sets bit 31 of the
// size word and returns a UTF-8 message buffer. Host calls return the same packed
// shape, or 0 for an empty payload.

import { malloc, free } from "./allocator";

export const ERR_BIT: u32 = 0x8000_0000;

// Zero-copy view over host-written request bytes. Valid only until the buffer is freed.
export function viewBytes(ptr: u32, size: u32): Uint8Array {
  return Uint8Array.wrap(changetype<ArrayBuffer>(<usize>ptr), 0, <i32>size);
}

// Copy `bytes` into a freshly pinned buffer and pack it for return to the host,
// which takes ownership and frees it with `free`.
export function packOwned(bytes: Uint8Array): u64 {
  const size = <u32>bytes.length;
  if (size == 0) {
    return 0;
  }
  const ptr = malloc(size);
  memory.copy(<usize>ptr, bytes.dataStart, <usize>size);
  return ((<u64>ptr) << 32) | (<u64>size);
}

// Pack a UTF-8 error string with the ABI error bit set. Reserved for catastrophic
// failures; domain errors travel as JSON inside a normal HTTPResponse.
export function packError(message: string): u64 {
  const buf = String.UTF8.encode(message);
  const bytes = Uint8Array.wrap(buf);
  const size = <u32>bytes.length;
  const ptr = malloc(size == 0 ? 1 : size);
  if (size != 0) {
    memory.copy(<usize>ptr, bytes.dataStart, <usize>size);
  }
  return ((<u64>ptr) << 32) | (<u64>(size | ERR_BIT));
}

// A response buffer owned by the guest after a host call. Callers decode, then release.
export class HostBuf {
  ptr: u32;
  size: u32;
  isError: bool;

  constructor(ptr: u32, size: u32, isError: bool) {
    this.ptr = ptr;
    this.size = size;
    this.isError = isError;
  }

  view(): Uint8Array {
    return viewBytes(this.ptr, this.size);
  }

  release(): void {
    free(this.ptr);
  }
}

// Unpack a host call's return value. Returns null for an empty (0) response.
export function unpack(packed: u64): HostBuf | null {
  if (packed == 0) {
    return null;
  }
  const ptr = <u32>(packed >> 32);
  const rawSize = <u32>(packed & 0xffff_ffff);
  const isError = (rawSize & ERR_BIT) != 0;
  const size = rawSize & ~ERR_BIT;
  return new HostBuf(ptr, size, isError);
}
