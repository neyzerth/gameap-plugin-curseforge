// Shared helpers for the mutation/catalogue handlers.
//
// The handlers speak the plugin's existing JSON contract (unchanged since the
// Modrinth fork), so everything CurseForge-specific funnels through here:
//   - resolveSpec: the effective loader for THIS server's game (Minecraft
//     reads the `loader` the frontend sent; Hytale is implicit),
//   - fetchOneFile / fetchNewestFile: a file (CurseForge's "version") by id
//     or the newest compatible one for a mod,
//   - validateCompat: a file fits the request's game/loader/version,
//   - resolveDownloadUrl: the signed download URL (file.downloadUrl when the
//     API carries one, else the /download-url endpoint), with the author's
//     distribution switch honoured as DISTRIBUTION_FORBIDDEN.
//
// Every upstream failure lands in ErrBox (same shape as before) so handlers
// keep returning null on error.

import { JVal } from "../json/parser";
import { GameSpec, catalogueFiltersByVersion } from "../catalog/games";
import { CfFile } from "../curseforge/types";
import { CfLoaderSpec, resolveCfLoaderForGame, fileMatchesLoaderFile } from "../curseforge/loaders";
import { cfGet, getFile, listFiles, mapUpstream, downloadUrlEndpoint, TTL_FILES } from "../curseforge/client";
import { parseJson } from "../json/parser";
import { isValidProjectRef } from "../core/paths";
import { fileMatchesVersion } from "../core/version-check";
import { ErrBox } from "../http/response";
import { hasApiKey } from "../settings";

export class ModRequest {
  spec: CfLoaderSpec;
  gameVersion: string;
  projectId: string;
  versionId: string;

  constructor(spec: CfLoaderSpec, gameVersion: string, projectId: string, versionId: string) {
    this.spec = spec;
    this.gameVersion = gameVersion;
    this.projectId = projectId;
    this.versionId = versionId;
  }
}

// The effective loader spec for a server: Minecraft resolves the frontend's
// `loader` value (rejecting unknown/vanilla), Hytale ignores it entirely.
export function resolveSpec(game: GameSpec | null, rawLoader: string): CfLoaderSpec | null {
  if (game === null) {
    ErrBox.set(422, "UNSUPPORTED_GAME", "this plugin supports Minecraft and Hytale servers only");
    return null;
  }
  const spec = resolveCfLoaderForGame(game.code, rawLoader);
  if (game.loaderAware) {
    if (spec === null) {
      ErrBox.set(400, "INVALID_INPUT", "unknown loader");
      return null;
    }
    if (!spec.supported) {
      ErrBox.set(422, "LOADER_UNSUPPORTED", "vanilla servers have no mod loader");
      return null;
    }
  }
  return spec;
}

// Parse the loader/game_version/project_id/version_id fields common to
// install, update and preview. `game` comes from the already-resolved
// ServerCtx. Sets ErrBox and returns null on invalid input.
export function parseModRequest(game: GameSpec | null, body: JVal): ModRequest | null {
  const spec = resolveSpec(game, body.getStr("loader", ""));
  if (spec === null) {
    return null;
  }
  const projectId = body.getStr("project_id", "");
  if (!isValidProjectRef(projectId)) {
    ErrBox.set(400, "INVALID_INPUT", "invalid project_id");
    return null;
  }
  // Games whose version string is not a CurseForge gameVersion (Hytale's
  // version.txt, e.g. "0.8.3" vs the "Early Access" label) must not filter:
  // the value is dropped here so every handler below treats it as unset.
  const rawVersion = body.getStr("game_version", "");
  const gameVersion = catalogueFiltersByVersion(game) ? rawVersion : "";
  const versionId = body.getStr("version_id", "");
  return new ModRequest(spec, gameVersion, projectId, versionId);
}

function setErr(status: i32, code: string, message: string): void {
  ErrBox.set(status, code, message);
}

// Validate a file against the request's project/loader/game version. Returns
// false and sets ErrBox on mismatch.
export function validateCompat(
  file: CfFile,
  projectId: string,
  spec: CfLoaderSpec,
  gameVersion: string
): bool {
  if (projectId.length != 0 && file.modId.length != 0 && file.modId != projectId) {
    setErr(422, "VERSION_MISMATCH", "version does not belong to the requested project");
    return false;
  }
  if (!fileMatchesLoaderFile(spec, file)) {
    setErr(422, "VERSION_MISMATCH", "version is not compatible with this loader");
    return false;
  }
  if (!fileMatchesVersion(file, gameVersion)) {
    setErr(422, "VERSION_MISMATCH", "version does not support game version " + gameVersion);
    return false;
  }
  return true;
}

// Fetch one file by (modId, fileId). The modId comes from the request; the
// file must belong to it (checked in validateCompat by the caller).
export function fetchOneFile(modId: string, fileId: string): CfFile | null {
  if (!hasApiKey()) {
    setErr(503, "SETUP_REQUIRED", "CurseForge API key is not configured");
    return null;
  }
  const f = getFile(modId, fileId);
  if (f === null || f.id.length == 0) {
    setErr(404, "VERSION_NOT_FOUND", "version not found on CurseForge");
    return null;
  }
  return f;
}

// Newest compatible file for a mod. Files come back newest-first from the
// API; the game-version/loader filter is applied client-side as well so a
// file fetched without the query filter (Hytale) still validates.
export function fetchNewestFile(
  modId: string,
  spec: CfLoaderSpec,
  gameVersion: string
): CfFile | null {
  if (!hasApiKey()) {
    setErr(503, "SETUP_REQUIRED", "CurseForge API key is not configured");
    return null;
  }
  const list = listFiles(modId, gameVersion, spec.modLoaderType, 0, 50);
  if (list === null) {
    setErr(502, "UPSTREAM_ERROR", "could not list files from CurseForge");
    return null;
  }
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (fileMatchesLoaderFile(spec, f) && fileMatchesVersion(f, gameVersion)) {
      return f;
    }
  }
  setErr(404, "NO_COMPATIBLE_VERSION", "no version matches this loader and game version");
  return null;
}

// Resolve the target file for a request: explicit id (validated) or newest.
export function resolveTargetFile(
  projectId: string,
  versionId: string,
  spec: CfLoaderSpec,
  gameVersion: string
): CfFile | null {
  if (versionId.length != 0) {
    const f = fetchOneFile(projectId, versionId);
    if (f === null) {
      return null;
    }
    if (!validateCompat(f, projectId, spec, gameVersion)) {
      return null;
    }
    return f;
  }
  return fetchNewestFile(projectId, spec, gameVersion);
}

// The downloadable URL for a file: the URL the API already carries on the
// file, otherwise the /download-url endpoint. Returns "" and sets ErrBox
// (DISTRIBUTION_FORBIDDEN) when the author disabled external distribution —
// the mod record's allowModDistribution, or a 403 from the endpoint.
// `allowDistribution`/`websiteUrl` come from the mod record when the caller
// already fetched it; pass allowDistribution=true to skip that check.
export function resolveDownloadUrl(
  modId: string,
  file: CfFile,
  allowDistribution: bool,
  websiteUrl: string
): string {
  if (!allowDistribution) {
    setErr(422, "DISTRIBUTION_FORBIDDEN", "the author disabled third-party download; get it from the CurseForge page" + (websiteUrl.length != 0 ? ": " + websiteUrl : ""));
    return "";
  }
  if (file.downloadUrl.length != 0) {
    return file.downloadUrl;
  }
  const r = cfGet(downloadUrlEndpoint(modId, file.id), TTL_FILES);
  const err = mapUpstream(r, "VERSION_NOT_FOUND");
  if (err !== null) {
    if (err.code == "UPSTREAM_ERROR") {
      setErr(422, "DISTRIBUTION_FORBIDDEN", "the author disabled third-party download; get it from the CurseForge page" + (websiteUrl.length != 0 ? ": " + websiteUrl : ""));
      return "";
    }
    setErr(err.status, err.code, err.message);
    return "";
  }
  const v = parseJson(r.body);
  if (v !== null) {
    const d = v.get("data");
    if (d !== null && d.isStr() && d.str.length != 0) {
      return d.str;
    }
  }
  setErr(422, "DISTRIBUTION_FORBIDDEN", "the author disabled third-party download; get it from the CurseForge page" + (websiteUrl.length != 0 ? ": " + websiteUrl : ""));
  return "";
}
