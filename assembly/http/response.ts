// HTTP response construction and the error-signalling convention.
//
// AssemblyScript has no exceptions, so handlers report failure by calling
// `ErrBox.set(...)` and returning early. The dispatcher turns a pending error into
// a JSON body. Domain failures never use the ABI error bit — they are ordinary
// HTTPResponses with a 4xx/5xx status and a `{code, message}` body.

import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { JsonWriter } from "../json/writer";

export class ApiError {
  status: i32;
  code: string;
  message: string;

  constructor(status: i32, code: string, message: string) {
    this.status = status;
    this.code = code;
    this.message = message;
  }
}

// Single pending error per guest call. Safe because the host serializes all calls.
let pendingError: ApiError | null = null;

export namespace ErrBox {
  export function set(status: i32, code: string, message: string): void {
    pendingError = new ApiError(status, code, message);
  }

  export function take(): ApiError | null {
    const e = pendingError;
    pendingError = null;
    return e;
  }

  export function clear(): void {
    pendingError = null;
  }
}

function jsonHeaders(): Map<string, string> {
  const h = new Map<string, string>();
  h.set("Content-Type", "application/json");
  return h;
}

export function jsonResponse(status: i32, body: Uint8Array): HTTPResponse {
  return new HTTPResponse(status, jsonHeaders(), body);
}

export function errorResponse(e: ApiError): HTTPResponse {
  const w = new JsonWriter();
  w.beginObj();
  w.key("code");
  w.str(e.code);
  w.key("message");
  w.str(e.message);
  w.endObj();
  return jsonResponse(e.status, w.toBytes());
}
