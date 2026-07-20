// Shared encode/call/decode sequence for host imports.
//
// as-proto's decode copies every string and bytes field out of the source buffer,
// so the host response buffer is safe to free the moment decode returns.

import { Protobuf, Writer, Reader } from "as-proto/assembly";
import { unpack } from "../abi/memory";

export function encodeReq<Q>(req: Q, encoder: (m: Q, w: Writer) => void): Uint8Array {
  return Protobuf.encode<Q>(req, encoder);
}

export function decodeResp<R>(packed: u64, decoder: (r: Reader, len: i32) => R): R | null {
  const buf = unpack(packed);
  if (buf === null) {
    return null;
  }
  if (buf.isError) {
    buf.release();
    return null;
  }
  const view = buf.view();
  const resp = Protobuf.decode<R>(view, decoder, view.length);
  buf.release();
  return resp;
}
