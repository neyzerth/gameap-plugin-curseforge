// Filesystem primitives shared by install, update, uninstall and toggle. All paths
// are derived from the server's resolved root plus the loader-chosen folder, never
// from client input.

import { ServerCtx } from "../handlers/ctx";
import { getFileInfo, mkDir, upload, remove } from "../host/nodefs";
import { joinPath, DISABLED_SUFFIX } from "./paths";
import { ApiError } from "../http/response";

const FILE_PERMS: u32 = 0o644;

export class TargetPaths {
  folderAbs: string;
  enabledAbs: string;
  disabledAbs: string;

  constructor(folderAbs: string, enabledAbs: string, disabledAbs: string) {
    this.folderAbs = folderAbs;
    this.enabledAbs = enabledAbs;
    this.disabledAbs = disabledAbs;
  }
}

export function targetPaths(ctx: ServerCtx, folder: string, filename: string): TargetPaths {
  const folderAbs = joinPath(ctx.rootAbs, folder);
  const enabledAbs = joinPath(folderAbs, filename);
  return new TargetPaths(folderAbs, enabledAbs, enabledAbs + DISABLED_SUFFIX);
}

export function fileExists(nodeId: u64, path: string): bool {
  const info = getFileInfo(nodeId, path);
  return info !== null && info.found;
}

// Create the target folder if it does not already exist.
export function ensureFolder(ctx: ServerCtx, folderAbs: string): ApiError | null {
  if (fileExists(ctx.nodeId, folderAbs)) {
    return null;
  }
  const res = mkDir(ctx.nodeId, folderAbs);
  if (res === null || !res.success) {
    return new ApiError(502, "NODE_OPERATION_FAILED", "failed to create the mods folder");
  }
  return null;
}

export function placeFile(ctx: ServerCtx, absPath: string, bytes: Uint8Array): ApiError | null {
  const res = upload(ctx.nodeId, absPath, bytes, FILE_PERMS);
  if (res === null || !res.success) {
    return new ApiError(502, "NODE_OPERATION_FAILED", "failed to upload the mod file");
  }
  return null;
}

// Remove both the enabled and disabled variants that exist; returns removed names.
export function removeVariants(ctx: ServerCtx, paths: TargetPaths, filename: string): string[] {
  const removed = new Array<string>();
  if (fileExists(ctx.nodeId, paths.enabledAbs)) {
    const r = remove(ctx.nodeId, paths.enabledAbs, false);
    if (r !== null && r.success) {
      removed.push(filename);
    }
  }
  if (fileExists(ctx.nodeId, paths.disabledAbs)) {
    const r = remove(ctx.nodeId, paths.disabledAbs, false);
    if (r !== null && r.success) {
      removed.push(filename + DISABLED_SUFFIX);
    }
  }
  return removed;
}
