import { ReadDirRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/ReadDirRequest";
import { ReadDirResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/ReadDirResponse";
import { MkDirRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/MkDirRequest";
import { MkDirResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/MkDirResponse";
import { MoveRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/MoveRequest";
import { MoveResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/MoveResponse";
import { UploadRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/UploadRequest";
import { UploadResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/UploadResponse";
import { RemoveRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/RemoveRequest";
import { RemoveResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/RemoveResponse";
import { GetFileInfoRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/GetFileInfoRequest";
import { GetFileInfoResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/GetFileInfoResponse";
import { DownloadRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/DownloadRequest";
import { DownloadResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/DownloadResponse";
import {
  host_nodefs_read_dir,
  host_nodefs_mk_dir,
  host_nodefs_move,
  host_nodefs_upload,
  host_nodefs_remove,
  host_nodefs_get_file_info,
  host_nodefs_download,
} from "./imports";
import { encodeReq, decodeResp } from "./call";

export function readDir(nodeId: u64, path: string): ReadDirResponse | null {
  const req = new ReadDirRequest(nodeId, path);
  const bytes = encodeReq<ReadDirRequest>(req, ReadDirRequest.encode);
  return decodeResp<ReadDirResponse>(
    host_nodefs_read_dir(<u32>bytes.dataStart, <u32>bytes.length),
    ReadDirResponse.decode
  );
}

export function mkDir(nodeId: u64, path: string): MkDirResponse | null {
  const req = new MkDirRequest(nodeId, path);
  const bytes = encodeReq<MkDirRequest>(req, MkDirRequest.encode);
  return decodeResp<MkDirResponse>(
    host_nodefs_mk_dir(<u32>bytes.dataStart, <u32>bytes.length),
    MkDirResponse.decode
  );
}

export function moveFile(nodeId: u64, source: string, destination: string): MoveResponse | null {
  const req = new MoveRequest(nodeId, source, destination);
  const bytes = encodeReq<MoveRequest>(req, MoveRequest.encode);
  return decodeResp<MoveResponse>(
    host_nodefs_move(<u32>bytes.dataStart, <u32>bytes.length),
    MoveResponse.decode
  );
}

export function upload(nodeId: u64, path: string, content: Uint8Array, permissions: u32): UploadResponse | null {
  const req = new UploadRequest(nodeId, path, content, permissions);
  const bytes = encodeReq<UploadRequest>(req, UploadRequest.encode);
  return decodeResp<UploadResponse>(
    host_nodefs_upload(<u32>bytes.dataStart, <u32>bytes.length),
    UploadResponse.decode
  );
}

export function remove(nodeId: u64, path: string, recursive: bool): RemoveResponse | null {
  const req = new RemoveRequest(nodeId, path, recursive);
  const bytes = encodeReq<RemoveRequest>(req, RemoveRequest.encode);
  return decodeResp<RemoveResponse>(
    host_nodefs_remove(<u32>bytes.dataStart, <u32>bytes.length),
    RemoveResponse.decode
  );
}

export function getFileInfo(nodeId: u64, path: string): GetFileInfoResponse | null {
  const req = new GetFileInfoRequest(nodeId, path);
  const bytes = encodeReq<GetFileInfoRequest>(req, GetFileInfoRequest.encode);
  return decodeResp<GetFileInfoResponse>(
    host_nodefs_get_file_info(<u32>bytes.dataStart, <u32>bytes.length),
    GetFileInfoResponse.decode
  );
}

// Read one window of a file: bytes [offset, offset+length) of the node's
// file. The host caps each window at the inline limit (32M by default), so
// callers page through large files instead of one whole-file read. An
// offset at/past EOF answers empty content with totalSize set.
export function downloadWindow(nodeId: u64, path: string, offset: u64, length: u64): DownloadResponse | null {
  const req = new DownloadRequest(nodeId, path, offset, length);
  const bytes = encodeReq<DownloadRequest>(req, DownloadRequest.encode);
  return decodeResp<DownloadResponse>(
    host_nodefs_download(<u32>bytes.dataStart, <u32>bytes.length),
    DownloadResponse.decode
  );
}

// Read a file's full contents from the node. The host caps any single
// inline payload (32M by default); for larger files use downloadWindow
// paging or the panel's streaming endpoints.
export function download(nodeId: u64, path: string): DownloadResponse | null {
  const req = new DownloadRequest(nodeId, path);
  const bytes = encodeReq<DownloadRequest>(req, DownloadRequest.encode);
  return decodeResp<DownloadResponse>(
    host_nodefs_download(<u32>bytes.dataStart, <u32>bytes.length),
    DownloadResponse.decode
  );
}
