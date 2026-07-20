// Shared version resolution for install, update and preview. Maps upstream failures
// to ErrBox and validates that a chosen version fits the server's loader and MC
// version.

import { LoaderSpec, loadersOverlap } from "../modrinth/loaders";
import { ModrinthVersion } from "../modrinth/types";
import {
  cachedGet,
  mapUpstream,
  versionUrl,
  projectVersionsUrl,
} from "../modrinth/client";
import { parseVersionBytes, parseVersionArrayBytes } from "../modrinth/parse";
import { ErrBox } from "../http/response";

function setErr(status: i32, code: string, message: string): void {
  ErrBox.set(status, code, message);
}

export function fetchOneVersion(versionId: string): ModrinthVersion | null {
  const r = cachedGet(versionUrl(versionId), 1800);
  const err = mapUpstream(r, "VERSION_NOT_FOUND");
  if (err !== null) {
    setErr(err.status, err.code, err.message);
    return null;
  }
  const v = parseVersionBytes(r.body);
  if (v === null) {
    setErr(502, "UPSTREAM_ERROR", "malformed version data from Modrinth");
    return null;
  }
  return v;
}

// Newest compatible version (Modrinth sorts the filtered list newest-first).
export function fetchNewestVersion(projectId: string, spec: LoaderSpec, gameVersion: string): ModrinthVersion | null {
  const r = cachedGet(projectVersionsUrl(projectId, spec, gameVersion), 1800);
  const err = mapUpstream(r, "PROJECT_NOT_FOUND");
  if (err !== null) {
    setErr(err.status, err.code, err.message);
    return null;
  }
  const list = parseVersionArrayBytes(r.body);
  if (list === null) {
    setErr(502, "UPSTREAM_ERROR", "malformed version list from Modrinth");
    return null;
  }
  if (list.length == 0) {
    setErr(404, "NO_COMPATIBLE_VERSION", "no version matches this loader and Minecraft version");
    return null;
  }
  return list[0];
}

// Validate a version against the request's project/loader/game version. Returns
// false and sets ErrBox on mismatch.
export function validateCompat(
  version: ModrinthVersion,
  projectId: string,
  spec: LoaderSpec,
  gameVersion: string
): bool {
  if (projectId.length != 0 && version.projectId.length != 0 && version.projectId != projectId) {
    setErr(422, "VERSION_MISMATCH", "version does not belong to the requested project");
    return false;
  }
  if (!loadersOverlap(spec, version.loaders)) {
    setErr(422, "VERSION_MISMATCH", "version is not compatible with this loader");
    return false;
  }
  if (gameVersion.length != 0) {
    let found = false;
    for (let i = 0; i < version.gameVersions.length; i++) {
      if (version.gameVersions[i] == gameVersion) {
        found = true;
        break;
      }
    }
    if (!found) {
      setErr(422, "VERSION_MISMATCH", "version does not support Minecraft " + gameVersion);
      return false;
    }
  }
  return true;
}

// Resolve the target version for a request: explicit id (validated) or newest.
export function resolveTargetVersion(
  projectId: string,
  versionId: string,
  spec: LoaderSpec,
  gameVersion: string
): ModrinthVersion | null {
  if (versionId.length != 0) {
    const v = fetchOneVersion(versionId);
    if (v === null) {
      return null;
    }
    if (!validateCompat(v, projectId, spec, gameVersion)) {
      return null;
    }
    return v;
  }
  return fetchNewestVersion(projectId, spec, gameVersion);
}
