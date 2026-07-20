// Downloads a mod file and verifies it against the size and sha1 Modrinth publishes.
//
// The host caps each fetch body at 10 MB and silently truncates beyond it, so files
// larger than one chunk are pulled with HTTP Range requests. Because the host strips
// Content-Range/Accept-Ranges from responses, a server that ignores Range is detected
// by a 200 (instead of 206) carrying more than the requested slice.

import { USER_AGENT } from "../constants";
import { fetch } from "../host/http";
import { sha1Hex } from "./sha1";
import { Budget } from "./budget";
import { ApiError } from "../http/response";

export const CHUNK_SIZE: u32 = 8 << 20; // 8 MB, comfortably under the host 10 MB cap
export const MAX_FILE_SIZE: u64 = 64 << 20; // 64 MB ceiling (8 range chunks)

const CHUNK_TIMEOUT: i32 = 15;
const CHUNK_RESERVE_MS: i64 = 16_000;

export class DownloadOutcome {
  ok: bool;
  err: ApiError | null;
  bytes: Uint8Array | null;

  constructor(ok: bool, err: ApiError | null, bytes: Uint8Array | null) {
    this.ok = ok;
    this.err = err;
    this.bytes = bytes;
  }

  static fail(err: ApiError): DownloadOutcome {
    return new DownloadOutcome(false, err, null);
  }

  static success(bytes: Uint8Array): DownloadOutcome {
    return new DownloadOutcome(true, null, bytes);
  }
}

function baseHeaders(): Map<string, string> {
  const h = new Map<string, string>();
  h.set("User-Agent", USER_AGENT);
  return h;
}

export function downloadVerified(
  url: string,
  expectedSize: u64,
  expectedSha1: string,
  budget: Budget
): DownloadOutcome {
  if (expectedSize == 0) {
    return DownloadOutcome.fail(new ApiError(422, "UNSUPPORTED_FILE_TYPE", "file has no size"));
  }
  if (expectedSize > MAX_FILE_SIZE) {
    return DownloadOutcome.fail(
      new ApiError(413, "MOD_TOO_LARGE", "file exceeds the 64 MB limit; upload it via the file manager")
    );
  }

  let dest: Uint8Array;
  if (expectedSize <= <u64>CHUNK_SIZE) {
    const single = fetchWhole(url, expectedSize, budget);
    if (single.err !== null) {
      return single;
    }
    dest = single.bytes!;
  } else {
    const ranged = fetchRanged(url, expectedSize, budget);
    if (ranged.err !== null) {
      return ranged;
    }
    dest = ranged.bytes!;
  }

  if (expectedSha1.length != 0) {
    const actual = sha1Hex(dest);
    if (actual != expectedSha1.toLowerCase()) {
      return DownloadOutcome.fail(new ApiError(502, "CHECKSUM_MISMATCH", "downloaded file failed sha1 verification"));
    }
  }
  return DownloadOutcome.success(dest);
}

function fetchWhole(url: string, expectedSize: u64, budget: Budget): DownloadOutcome {
  if (!budget.allow(CHUNK_RESERVE_MS)) {
    return DownloadOutcome.fail(new ApiError(504, "TIME_BUDGET_EXCEEDED", "ran out of time before download"));
  }
  const resp = fetch("GET", url, baseHeaders(), CHUNK_TIMEOUT);
  if (resp === null) {
    return DownloadOutcome.fail(new ApiError(502, "DOWNLOAD_FAILED", "host fetch failed"));
  }
  if (resp.error.length != 0) {
    return DownloadOutcome.fail(new ApiError(502, "DOWNLOAD_FAILED", "download error: " + resp.error));
  }
  if (resp.statusCode != 200) {
    return DownloadOutcome.fail(new ApiError(502, "DOWNLOAD_FAILED", "download status " + resp.statusCode.toString()));
  }
  if (<u64>resp.body.length != expectedSize) {
    return DownloadOutcome.fail(
      new ApiError(502, "DOWNLOAD_FAILED", "size mismatch: expected " + expectedSize.toString())
    );
  }
  return DownloadOutcome.success(resp.body);
}

function fetchRanged(url: string, expectedSize: u64, budget: Budget): DownloadOutcome {
  const total = <i32>expectedSize;
  const dest = new Uint8Array(total);
  let start = 0;
  let first = true;

  while (<u64>start < expectedSize) {
    if (!budget.allow(CHUNK_RESERVE_MS)) {
      return DownloadOutcome.fail(new ApiError(504, "TIME_BUDGET_EXCEEDED", "ran out of time during download"));
    }
    let end = start + <i32>CHUNK_SIZE - 1;
    if (<u64>end >= expectedSize) {
      end = total - 1;
    }
    const headers = baseHeaders();
    headers.set("Range", "bytes=" + start.toString() + "-" + end.toString());
    const resp = fetch("GET", url, headers, CHUNK_TIMEOUT);
    if (resp === null) {
      return DownloadOutcome.fail(new ApiError(502, "DOWNLOAD_FAILED", "host fetch failed"));
    }
    if (resp.error.length != 0) {
      return DownloadOutcome.fail(new ApiError(502, "DOWNLOAD_FAILED", "download error: " + resp.error));
    }

    if (resp.statusCode == 206) {
      const want = end - start + 1;
      if (resp.body.length != want) {
        return DownloadOutcome.fail(new ApiError(502, "DOWNLOAD_FAILED", "short range chunk"));
      }
      memory.copy(dest.dataStart + (<usize>start), resp.body.dataStart, <usize>want);
      start = end + 1;
      first = false;
      continue;
    }

    if (resp.statusCode == 200 && first) {
      // The CDN ignored Range and returned the full body in one response.
      if (<u64>resp.body.length == expectedSize) {
        return DownloadOutcome.success(resp.body);
      }
      return DownloadOutcome.fail(
        new ApiError(502, "RANGE_NOT_SUPPORTED", "file exceeds the 10 MB fetch limit and the source ignored Range")
      );
    }

    return DownloadOutcome.fail(new ApiError(502, "DOWNLOAD_FAILED", "unexpected status " + resp.statusCode.toString()));
  }

  return DownloadOutcome.success(dest);
}
