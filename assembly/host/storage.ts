import { StorageGetRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/storage/StorageGetRequest";
import { StorageGetResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/storage/StorageGetResponse";
import { StorageSetRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/storage/StorageSetRequest";
import { StorageSetResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/storage/StorageSetResponse";
import { StorageDeleteRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/storage/StorageDeleteRequest";
import { StorageDeleteResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/storage/StorageDeleteResponse";
import { EntityType } from "@gameap/proto-as/assembly/proto/gameap/EntityType";
import { host_storage_get, host_storage_set, host_storage_delete } from "./imports";
import { encodeReq, decodeResp } from "./call";

// Per-plugin persistent key/value store (host-isolated by plugin id). Keys are
// plain strings; values are raw bytes. Entity scoping is left unspecified.
export function storageGet(key: string): Uint8Array | null {
  const req = new StorageGetRequest(key, EntityType.ENTITY_TYPE_UNSPECIFIED, 0);
  const bytes = encodeReq<StorageGetRequest>(req, StorageGetRequest.encode);
  const resp = decodeResp<StorageGetResponse>(
    host_storage_get(<u32>bytes.dataStart, <u32>bytes.length),
    StorageGetResponse.decode
  );
  if (resp === null || !resp.found) {
    return null;
  }
  return resp.payload;
}

export function storageSet(key: string, payload: Uint8Array): bool {
  const req = new StorageSetRequest(key, EntityType.ENTITY_TYPE_UNSPECIFIED, 0, payload);
  const bytes = encodeReq<StorageSetRequest>(req, StorageSetRequest.encode);
  const resp = decodeResp<StorageSetResponse>(
    host_storage_set(<u32>bytes.dataStart, <u32>bytes.length),
    StorageSetResponse.decode
  );
  return resp !== null && resp.success;
}

export function storageDelete(key: string): bool {
  const req = new StorageDeleteRequest(key, EntityType.ENTITY_TYPE_UNSPECIFIED, 0);
  const bytes = encodeReq<StorageDeleteRequest>(req, StorageDeleteRequest.encode);
  const resp = decodeResp<StorageDeleteResponse>(
    host_storage_delete(<u32>bytes.dataStart, <u32>bytes.length),
    StorageDeleteResponse.decode
  );
  return resp !== null && resp.success;
}
