import { LogRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/log/LogRequest";
import { host_log } from "./imports";
import { encodeReq } from "./call";
import { unpack } from "../abi/memory";

function emit(level: string, message: string): void {
  const req = new LogRequest(level, message, new Map<string, string>());
  const bytes = encodeReq<LogRequest>(req, LogRequest.encode);
  // The log response carries no data we act on, but its buffer is pinned and must
  // be released so repeated logging cannot leak memory.
  const buf = unpack(host_log(<u32>bytes.dataStart, <u32>bytes.length));
  if (buf !== null) {
    buf.release();
  }
}

export function logInfo(message: string): void {
  emit("info", message);
}

export function logError(message: string): void {
  emit("error", message);
}
