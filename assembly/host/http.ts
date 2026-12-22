import { HTTPFetchRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/http/HTTPFetchRequest";
import { HTTPFetchResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/http/HTTPFetchResponse";
import { host_http_fetch } from "./imports";
import { encodeReq, decodeResp } from "./call";

// Outbound HTTP through the host. The host caps the response body at 10 MB and
// enforces its SSRF policy (https only by default). A null return means the host
// call itself failed catastrophically; a populated `error` field means the host
// reached the network layer but the request failed.
export function fetch(
  method: string,
  url: string,
  headers: Map<string, string>,
  timeoutSeconds: i32,
  body: Uint8Array = new Uint8Array(0)
): HTTPFetchResponse | null {
  const req = new HTTPFetchRequest(method, url, headers, body, timeoutSeconds);
  const bytes = encodeReq<HTTPFetchRequest>(req, HTTPFetchRequest.encode);
  return decodeResp<HTTPFetchResponse>(
    host_http_fetch(<u32>bytes.dataStart, <u32>bytes.length),
    HTTPFetchResponse.decode
  );
}
