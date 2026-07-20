import { CacheGetRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/cache/CacheGetRequest";
import { CacheGetResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/cache/CacheGetResponse";
import { CacheSetRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/cache/CacheSetRequest";
import { CacheSetResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/cache/CacheSetResponse";
import { host_cache_get, host_cache_set } from "./imports";
import { encodeReq, decodeResp } from "./call";

// The host cache namespaces every key under a shared "plugin:" prefix, so callers
// must add their own plugin-specific prefix to avoid colliding with other plugins.
export function cacheGet(key: string): Uint8Array | null {
  const req = new CacheGetRequest(key);
  const bytes = encodeReq<CacheGetRequest>(req, CacheGetRequest.encode);
  const resp = decodeResp<CacheGetResponse>(
    host_cache_get(<u32>bytes.dataStart, <u32>bytes.length),
    CacheGetResponse.decode
  );
  if (resp === null || !resp.found) {
    return null;
  }
  return resp.value;
}

export function cacheSet(key: string, value: Uint8Array, ttlSeconds: i64): bool {
  const req = new CacheSetRequest(key, value, ttlSeconds);
  const bytes = encodeReq<CacheSetRequest>(req, CacheSetRequest.encode);
  const resp = decodeResp<CacheSetResponse>(
    host_cache_set(<u32>bytes.dataStart, <u32>bytes.length),
    CacheSetResponse.decode
  );
  return resp !== null && resp.success;
}
