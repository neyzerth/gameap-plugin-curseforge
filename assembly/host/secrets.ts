import { SecretGetRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretGetRequest";
import { SecretGetResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretGetResponse";
import { SecretSetRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretSetRequest";
import { SecretSetResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretSetResponse";
import { SecretDeleteRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretDeleteRequest";
import { SecretDeleteResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretDeleteResponse";
import { SecretListKeysRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretListKeysRequest";
import { SecretListKeysResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/secrets/SecretListKeysResponse";
import {
  host_secrets_get,
  host_secrets_set,
  host_secrets_delete,
  host_secrets_list_keys,
} from "./imports";
import { encodeReq, decodeResp } from "./call";

// Encrypted-at-rest plugin secrets (gameap-secrets), as opposed to the plaintext
// gameap-storage payloads. Requires the "secrets" grant; without it (or without
// ENCRYPTION_KEY on the panel) get returns null/false and errors carry the
// reason, so callers can degrade gracefully instead of failing to load.
export function secretGet(key: string): string | null {
  const req = new SecretGetRequest(key);
  const bytes = encodeReq<SecretGetRequest>(req, SecretGetRequest.encode);
  const resp = decodeResp<SecretGetResponse>(
    host_secrets_get(<u32>bytes.dataStart, <u32>bytes.length),
    SecretGetResponse.decode
  );
  if (resp === null || !resp.found) {
    return null;
  }
  return resp.value;
}

export function secretSet(key: string, value: string): bool {
  const req = new SecretSetRequest(key, value);
  const bytes = encodeReq<SecretSetRequest>(req, SecretSetRequest.encode);
  const resp = decodeResp<SecretSetResponse>(
    host_secrets_set(<u32>bytes.dataStart, <u32>bytes.length),
    SecretSetResponse.decode
  );
  return resp !== null && resp.success;
}

export function secretDelete(key: string): bool {
  const req = new SecretDeleteRequest(key);
  const bytes = encodeReq<SecretDeleteRequest>(req, SecretDeleteRequest.encode);
  const resp = decodeResp<SecretDeleteResponse>(
    host_secrets_delete(<u32>bytes.dataStart, <u32>bytes.length),
    SecretDeleteResponse.decode
  );
  return resp !== null && resp.success;
}

export function secretListKeys(prefix: string): string[] {
  const req = new SecretListKeysRequest(prefix);
  const bytes = encodeReq<SecretListKeysRequest>(req, SecretListKeysRequest.encode);
  const resp = decodeResp<SecretListKeysResponse>(
    host_secrets_list_keys(<u32>bytes.dataStart, <u32>bytes.length),
    SecretListKeysResponse.decode
  );
  if (resp === null) {
    return [];
  }
  return resp.keys;
}
