// Wall-clock access via WASI and a time budget for long-running handlers.
//
// The host aborts and DISABLES a plugin whose call exceeds ~30s. Handlers that do
// network IO check a Budget before each step and bail out with 504 well before that
// deadline, keeping the plugin alive.

@external("wasi_snapshot_preview1", "clock_time_get")
declare function clock_time_get(id: u32, precision: u64, resultPtr: usize): u32;

const CLOCK_REALTIME: u32 = 0;
const CLOCK_MONOTONIC: u32 = 1;

// One pinned 8-byte cell reused for every clock read; never moves under GC.
let timeCell: usize = 0;

function cell(): usize {
  if (timeCell == 0) {
    timeCell = <usize>__pin(__new(8, idof<ArrayBuffer>()));
  }
  return timeCell;
}

function readNanos(clockId: u32): u64 {
  const ptr = cell();
  const rc = clock_time_get(clockId, 0, ptr);
  if (rc != 0) {
    return 0;
  }
  return load<u64>(ptr);
}

export namespace Clock {
  export function monotonicMillis(): i64 {
    return <i64>(readNanos(CLOCK_MONOTONIC) / 1_000_000);
  }

  export function unixSeconds(): i64 {
    return <i64>(readNanos(CLOCK_REALTIME) / 1_000_000_000);
  }
}

export class Budget {
  private startMs: i64;
  private limitMs: i64;

  constructor(limitMs: i64 = 22_000) {
    this.startMs = Clock.monotonicMillis();
    this.limitMs = limitMs;
  }

  elapsedMs(): i64 {
    return Clock.monotonicMillis() - this.startMs;
  }

  // True if `reserveMs` more work still fits inside the budget.
  allow(reserveMs: i64): bool {
    return this.elapsedMs() + reserveMs <= this.limitMs;
  }
}
