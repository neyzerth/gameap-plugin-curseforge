// CurseForge Core API client: URL construction, the x-api-key header, host-cache
// wrapping of GET responses, and typed fetches for the mod/file data the backend
// must parse. The handlers
// are swapped in Fase 3 and the shape stays familiar.
//
// Verified quirks (docs/CF-API-NOTAS.md):
// - Categories live at /categories?gameId=…&classId=… (NOT /games/{id}/categories).
// - Search intermittently returns 403 "API Key missing or invalid" under burst
//   load even with a valid key. Only 200s are cached, and cfGet retries a 403
//   once after a short pause before reporting it.

import { USER_AGENT } from "../constants";
import { fetch } from "../host/http";
import { cacheGet, cacheSet } from "../host/cache";
import { sha1Hex } from "../core/sha1";
import { encodeComponent } from "../core/url";
import { ApiError } from "../http/response";
import { getApiKey } from "../settings";
import { CfFile, CfMod, CfSearchResult } from "./types";
import { parseFile, parseFileBytes, parseFilesBytes, parseModBytes, parseSearchBytes } from "./parse";
import { parseJson, JKind } from "../json/parser";

export const CF_BASE: string = "https://api.curseforge.com/v1";

const API_TIMEOUT: i32 = 20;
// Fingerprint lookups get a short fuse: they run inside /mods adoption,
// whose guest call is hard-killed at 30s by the host. A slow CurseForge
// must fail the lookup (file stays unmanaged, retried next load), never
// consume the whole deadline (0.5.x: API_TIMEOUT=20 here let one POST
// plus hashing blow the guest deadline and disable the plugin).
const FINGERPRINT_TIMEOUT: i32 = 5;

// Cache TTLs (seconds): search is bursty, details/files are stable.
export const TTL_SEARCH: i64 = 120;
export const TTL_MOD: i64 = 600;
export const TTL_FILES: i64 = 300;
export const TTL_CATEGORIES: i64 = 86400;
export const TTL_GAMES: i64 = 86400;

export class CfResult {
  status: i32;
  body: Uint8Array;
  fromCache: bool;
  hostError: string;

  constructor(status: i32, body: Uint8Array, fromCache: bool, hostError: string) {
    this.status = status;
    this.body = body;
    this.fromCache = fromCache;
    this.hostError = hostError;
  }

  ok(): bool {
    return this.hostError.length == 0 && this.status == 200;
  }
}

function apiHeaders(): Map<string, string> {
  const h = new Map<string, string>();
  h.set("x-api-key", getApiKey());
  h.set("User-Agent", USER_AGENT);
  h.set("Accept", "application/json");
  return h;
}

function cacheKey(url: string): string {
  return "cf:v1:u:" + sha1Hex(Uint8Array.wrap(String.UTF8.encode(url)));
}

function fetchOnce(url: string): CfResult {
  const resp = fetch("GET", url, apiHeaders(), API_TIMEOUT);
  if (resp === null) {
    return new CfResult(0, new Uint8Array(0), false, "host fetch failed");
  }
  if (resp.error.length != 0) {
    return new CfResult(resp.statusCode, resp.body, false, resp.error);
  }
  return new CfResult(resp.statusCode, resp.body, false, "");
}

function bumpCounter(sec: i32): void {
  // The host has no sleep; a burst of cache probes is the cheapest backoff and
  // also warms the cache path. Bounded so we never spin long.
  let acc: i32 = 0;
  for (let i = 0; i < sec * 1000; i++) {
    acc += i & 7;
  }
  if (acc == -1) {
    return;
  }
}

// GET with host-cache. Only 200 responses are cached. A 403 is retried once
// (intermittent rate-limit quirk, see header comment); errors are never cached.
export function cfGet(url: string, ttlSeconds: i64): CfResult {
  const key = cacheKey(url);
  if (ttlSeconds > 0) {
    const cached = cacheGet(key);
    if (cached !== null) {
      return new CfResult(200, cached, true, "");
    }
  }
  let r = fetchOnce(url);
  if (r.status == 403 && r.hostError.length == 0) {
    bumpCounter(1);
    r = fetchOnce(url);
  }
  if (r.status == 200 && ttlSeconds > 0) {
    cacheSet(key, r.body, ttlSeconds);
  }
  return r;
}

// POST JSON (never cached). Used for fingerprints in Fase 6. `timeoutSeconds`
// defaults to API_TIMEOUT; the fingerprint path passes a short fuse.
export function cfPostJson(path: string, bodyJson: string, timeoutSeconds: i32 = API_TIMEOUT): CfResult {
  const headers = apiHeaders();
  headers.set("Content-Type", "application/json");
  const body = Uint8Array.wrap(String.UTF8.encode(bodyJson));
  const resp = fetch("POST", CF_BASE + path, headers, timeoutSeconds, body);
  if (resp === null) {
    return new CfResult(0, new Uint8Array(0), false, "host fetch failed");
  }
  if (resp.error.length != 0) {
    return new CfResult(resp.statusCode, resp.body, false, resp.error);
  }
  return new CfResult(resp.statusCode, resp.body, false, "");
}

// Map an upstream CfResult to an ApiError, or null when the response is usable.
// notFoundCode lets callers surface PROJECT_NOT_FOUND / FILE_NOT_FOUND.
export function mapUpstream(r: CfResult, notFoundCode: string): ApiError | null {
  if (r.hostError.length != 0) {
    return new ApiError(502, "UPSTREAM_UNAVAILABLE", "CurseForge request failed: " + r.hostError);
  }
  if (r.status == 200) {
    return null;
  }
  if (r.status == 404) {
    return new ApiError(404, notFoundCode, "not found on CurseForge");
  }
  if (r.status == 401 || r.status == 403) {
    return new ApiError(502, "UPSTREAM_ERROR", "CurseForge rejected the API key (status " + r.status.toString() + ")");
  }
  if (r.status == 429) {
    return new ApiError(429, "RATE_LIMITED", "CurseForge rate limit reached, try again shortly");
  }
  return new ApiError(502, "UPSTREAM_ERROR", "CurseForge returned status " + r.status.toString());
}

// --- URL builders -----------------------------------------------------------

export function modsSearchUrl(
  gameId: i32,
  classId: i32,
  gameVersion: string,
  modLoaderType: i32,
  query: string,
  sortField: i32,
  sortOrderDesc: bool,
  index: i32,
  pageSize: i32
): string {
  let url = CF_BASE + "/mods/search?gameId=" + gameId.toString();
  url += "&classId=" + classId.toString();
  if (gameVersion.length != 0) {
    url += "&gameVersion=" + encodeComponent(gameVersion);
  }
  if (modLoaderType > 0 && gameVersion.length != 0) {
    url += "&modLoaderType=" + modLoaderType.toString();
  }
  if (query.length != 0) {
    url += "&searchFilter=" + encodeComponent(query);
  }
  url += "&sortField=" + sortField.toString();
  url += "&sortOrder=" + (sortOrderDesc ? "desc" : "asc");
  url += "&index=" + index.toString();
  url += "&pageSize=" + pageSize.toString();
  return url;
}

export function modsSearchUrlWithCategories(
  gameId: i32,
  classId: i32,
  gameVersion: string,
  modLoaderType: i32,
  query: string,
  sortField: i32,
  sortOrderDesc: bool,
  index: i32,
  pageSize: i32,
  categoryIds: i32[]
): string {
  let url = modsSearchUrl(gameId, classId, gameVersion, modLoaderType, query, sortField, sortOrderDesc, index, pageSize);
  for (let i = 0; i < categoryIds.length; i++) {
    url += "&categoryId=" + categoryIds[i].toString();
  }
  return url;
}

export function modUrl(modId: string): string {
  return CF_BASE + "/mods/" + encodeComponent(modId);
}

export function modFilesUrl(
  modId: string,
  gameVersion: string,
  modLoaderType: i32,
  index: i32,
  pageSize: i32
): string {
  let url = CF_BASE + "/mods/" + encodeComponent(modId) + "/files?";
  url += "index=" + index.toString();
  url += "&pageSize=" + pageSize.toString();
  if (gameVersion.length != 0) {
    url += "&gameVersion=" + encodeComponent(gameVersion);
  }
  if (modLoaderType > 0 && gameVersion.length != 0) {
    url += "&modLoaderType=" + modLoaderType.toString();
  }
  return url;
}

export function fileUrl(modId: string, fileId: string): string {
  return CF_BASE + "/mods/" + encodeComponent(modId) + "/files/" + encodeComponent(fileId);
}

export function downloadUrlEndpoint(modId: string, fileId: string): string {
  return fileUrl(modId, fileId) + "/download-url";
}

export function descriptionUrl(modId: string): string {
  return modUrl(modId) + "/description";
}

export function changelogUrl(modId: string, fileId: string): string {
  return fileUrl(modId, fileId) + "/changelog";
}

export function categoriesUrl(gameId: i32, classId: i32): string {
  let url = CF_BASE + "/categories?gameId=" + gameId.toString();
  if (classId > 0) {
    url += "&classId=" + classId.toString();
  }
  url += "&pageSize=50";
  return url;
}

export function gamesUrl(index: i32, pageSize: i32): string {
  return CF_BASE + "/games?index=" + index.toString() + "&pageSize=" + pageSize.toString();
}

export function gameUrl(gameId: i32): string {
  return CF_BASE + "/games/" + gameId.toString();
}

export function fingerprintsUrl(gameId: i32): string {
  return "/fingerprints/" + gameId.toString();
}

// --- typed fetches ----------------------------------------------------------

// Typed search. `categoryIds` are CurseForge numeric category ids; an empty
// array leaves the search unfiltered.
export function getSearch(
  gameId: i32,
  classId: i32,
  gameVersion: string,
  modLoaderType: i32,
  query: string,
  sortField: i32,
  sortOrderDesc: bool,
  index: i32,
  pageSize: i32,
  categoryIds: i32[] = []
): CfSearchResult | null {
  const url = modsSearchUrlWithCategories(gameId, classId, gameVersion, modLoaderType, query, sortField, sortOrderDesc, index, pageSize, categoryIds);
  const r = cfGet(url, TTL_SEARCH);
  if (!r.ok()) {
    return null;
  }
  return parseSearchBytes(r.body);
}

export function getMod(modId: string): CfMod | null {
  const r = cfGet(modUrl(modId), TTL_MOD);
  if (!r.ok()) {
    return null;
  }
  return parseModBytes(r.body);
}

export function getFile(modId: string, fileId: string): CfFile | null {
  const r = cfGet(fileUrl(modId, fileId), TTL_FILES);
  if (!r.ok()) {
    return null;
  }
  return parseFileBytes(r.body);
}

// --- fingerprint lookup (unmanaged-file adoption, Fase 6) -------------------

export class CfFingerprintMatch {
  file: CfFile | null = null;
  exact: bool = false;
}

// POST /fingerprints/{gameId} {"fingerprints":[...]} -> exactMatches[] of
// {file, latestFile}. Returns the first exact match as (file, latestFile),
// or null when nothing matches / the call fails. The caller picks `file`
// (the installed bytes) and may fall back to `latestFile`.
export function matchByFingerprint(gameId: i32, fingerprint: u32): CfFingerprintMatch | null {
  const body = "{\"fingerprints\":[" + fingerprint.toString() + "]}";
  const r = cfPostJson(fingerprintsUrl(gameId), body, FINGERPRINT_TIMEOUT);
  if (!r.ok()) {
    return null;
  }
  const root = parseJson(r.body);
  if (root === null) {
    return null;
  }
  const data = root.get("data");
  if (data === null || !data.isObj()) {
    return null;
  }
  const exact = data.get("exactMatches");
  if (exact === null || exact.kind != JKind.Arr || exact.length() == 0) {
    return null;
  }
  const first = exact.at(0);
  if (first === null || !first.isObj()) {
    return null;
  }
  const out = new CfFingerprintMatch();
  out.exact = true;
  const f = first.get("file");
  if (f !== null && f.isObj()) {
    out.file = parseFile(f);
  }
  return out.file !== null ? out : null;
}

export function listFiles(
  modId: string,
  gameVersion: string,
  modLoaderType: i32,
  index: i32,
  pageSize: i32
): CfFile[] | null {
  const r = cfGet(modFilesUrl(modId, gameVersion, modLoaderType, index, pageSize), TTL_FILES);
  if (!r.ok()) {
    return null;
  }
  return parseFilesBytes(r.body);
}
