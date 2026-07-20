// Guest allocator exported to the host.
//
// The host writes request bytes into memory it obtains from `malloc`, and frees
// both its request buffers and the guest's response buffers with `free`. Because
// the host may hold a pointer across a later guest call that triggers a GC cycle,
// every allocation is pinned so the collector cannot move or reclaim it while the
// host still owns it. `free` unpins, returning the object to normal GC management.
//
// The server-logger example allocated with a bare `__new` and made `free` a no-op,
// which lets the collector reclaim a live host-owned buffer — this closes that hole.

export function malloc(size: u32): u32 {
  return <u32>__pin(__new(<usize>size, idof<ArrayBuffer>()));
}

export function free(ptr: u32): void {
  if (ptr != 0) {
    __unpin(<usize>ptr);
  }
}
