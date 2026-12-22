import { GetGrantsRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/host/GetGrantsRequest";
import { GetGrantsResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/host/GetGrantsResponse";
import { GetHostInfoRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/host/GetHostInfoRequest";
import { GetHostInfoResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/host/GetHostInfoResponse";
import { host_host_get_grants, host_host_get_host_info } from "./imports";
import { encodeReq, decodeResp } from "./call";

// Self-introspection through gameap-host: the grants the operator gave this
// plugin (live from the panel DB) and what the host provides. Open to every
// plugin — no grant, no rate limit.
export function getGrants(): string[] {
  const req = new GetGrantsRequest();
  const bytes = encodeReq<GetGrantsRequest>(req, GetGrantsRequest.encode);
  const resp = decodeResp<GetGrantsResponse>(
    host_host_get_grants(<u32>bytes.dataStart, <u32>bytes.length),
    GetGrantsResponse.decode
  );
  if (resp === null) {
    return [];
  }
  return resp.permissions;
}

export function getHostInfo(): GetHostInfoResponse | null {
  const req = new GetHostInfoRequest();
  const bytes = encodeReq<GetHostInfoRequest>(req, GetHostInfoRequest.encode);
  return decodeResp<GetHostInfoResponse>(
    host_host_get_host_info(<u32>bytes.dataStart, <u32>bytes.length),
    GetHostInfoResponse.decode
  );
}
