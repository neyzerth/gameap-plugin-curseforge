// Modrinth API v2 client: URL construction, a descriptive User-Agent, host-cache
// wrapping of GET responses, and typed fetches for the version data the backend
// must parse. Catalogue endpoints are fetched here and passed through as raw bytes.

import { USER_AGENT } from "../constants";
import { fetch } from "../host/http";
import { cacheGet, cacheSet } from "../host/cache";
import { sha1Hex } from "../core/sha1";
import { encodeComponent, jsonStringArray } from "../core/url";
import { ApiError } from "../http/response";
import { LoaderSpec } from "./loaders";
import { ModrinthVersion, ProjectSummary } from "./types";
import { parseVersionBytes, parseVersionArrayBytes, parseProjectSummariesBytes } from "./parse";

export const BASE: string = "https://api.modrinth.com/v2";

const API_TIMEOUT: i32 = 8;

export class RawResult {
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
  h.set("User-Agent", USER_AGENT);
  h.set("Accept", "application/json");
  return h;
}

function cacheKey(url: string): string {
  return "mcmod:v1:u:" + sha1Hex(Uint8Array.wrap(String.UTF8.encode(url)));
}

// GET with host-cache. Only 200 responses are cached. A cache hit skips the network.
export function cachedGet(url: string, ttlSeconds: i64): RawResult {
  const key = cacheKey(url);
  const cached = cacheGet(key);
  if (cached !== null) {
    return new RawResult(200, cached, true, "");
  }
  const resp = fetch("GET", url, apiHeaders(), API_TIMEOUT);
  if (resp === null) {
    return new RawResult(0, new Uint8Array(0), false, "host fetch failed");
  }
  if (resp.error.length != 0) {
    return new RawResult(resp.statusCode, resp.body, false, resp.error);
  }
  if (resp.statusCode == 200 && ttlSeconds > 0) {
    cacheSet(key, resp.body, ttlSeconds);
  }
  return new RawResult(resp.statusCode, resp.body, false, "");
}

// Map an upstream RawResult to an ApiError, or null when the response is usable.
export function mapUpstream(r: RawResult, notFoundCode: string): ApiError | null {
  if (r.hostError.length != 0) {
    return new ApiError(502, "UPSTREAM_UNAVAILABLE", "Modrinth request failed: " + r.hostError);
  }
  if (r.status == 200) {
    return null;
  }
  if (r.status == 404) {
    return new ApiError(404, notFoundCode, "not found on Modrinth");
  }
  if (r.status == 429) {
    return new ApiError(429, "RATE_LIMITED", "Modrinth rate limit reached, try again shortly");
  }
  return new ApiError(502, "UPSTREAM_ERROR", "Modrinth returned status " + r.status.toString());
}

export function versionUrl(versionId: string): string {
  return BASE + "/version/" + encodeComponent(versionId);
}

// Reverse lookup: the version that published a file with this sha1 hash. Used to
// identify jars sitting in the mods folder that have no local install record.
export function versionFileUrl(sha1: string): string {
  return BASE + "/version_file/" + encodeComponent(sha1) + "?algorithm=sha1";
}

export function projectVersionsUrl(project: string, spec: LoaderSpec, gameVersion: string): string {
  let url = BASE + "/project/" + encodeComponent(project) + "/version";
  url += "?loaders=" + encodeComponent(jsonStringArray(spec.facetLoaders));
  if (gameVersion.length != 0) {
    url += "&game_versions=" + encodeComponent(jsonStringArray([gameVersion]));
  }
  return url;
}

export function projectsUrl(ids: string[]): string {
  return BASE + "/projects?ids=" + encodeComponent(jsonStringArray(ids));
}

export function tagUrl(tag: string): string {
  return BASE + "/tag/" + tag;
}

// Search URL with facets: project_type AND loader-group(OR) AND version AND
// content-category-group(OR). The category group is kept separate from the loader
// group even though both use Modrinth's `categories:` facet namespace.
export function searchUrl(
  query: string,
  spec: LoaderSpec,
  gameVersion: string,
  offset: i32,
  limit: i32,
  index: string,
  categories: string[]
): string {
  let facets = "[[\"project_type:" + spec.projectType + "\"]";
  if (spec.facetLoaders.length > 0) {
    facets += ",[";
    for (let i = 0; i < spec.facetLoaders.length; i++) {
      if (i > 0) {
        facets += ",";
      }
      facets += "\"categories:" + spec.facetLoaders[i] + "\"";
    }
    facets += "]";
  }
  if (gameVersion.length != 0) {
    facets += ",[\"versions:" + gameVersion + "\"]";
  }
  if (categories.length > 0) {
    facets += ",[";
    for (let i = 0; i < categories.length; i++) {
      if (i > 0) {
        facets += ",";
      }
      facets += "\"categories:" + categories[i] + "\"";
    }
    facets += "]";
  }
  facets += "]";

  let url = BASE + "/search?limit=" + limit.toString() + "&offset=" + offset.toString();
  url += "&index=" + encodeComponent(index);
  url += "&facets=" + encodeComponent(facets);
  if (query.length != 0) {
    url += "&query=" + encodeComponent(query);
  }
  return url;
}

// Typed fetches used by install/update/dependency logic.

export function getVersion(versionId: string): ModrinthVersion | null {
  const r = cachedGet(versionUrl(versionId), 1800);
  if (!r.ok()) {
    return null;
  }
  return parseVersionBytes(r.body);
}

// Identify a jar by its sha1. Returns the owning version, or null when the hash is
// unknown to Modrinth (404) or the request fails.
export function getVersionByHash(sha1: string): ModrinthVersion | null {
  const r = cachedGet(versionFileUrl(sha1), 1800);
  if (!r.ok()) {
    return null;
  }
  return parseVersionBytes(r.body);
}

export function listVersions(project: string, spec: LoaderSpec, gameVersion: string): ModrinthVersion[] | null {
  const r = cachedGet(projectVersionsUrl(project, spec, gameVersion), 1800);
  if (!r.ok()) {
    return null;
  }
  return parseVersionArrayBytes(r.body);
}

export function getProjectSummaries(ids: string[]): ProjectSummary[] | null {
  if (ids.length == 0) {
    return new Array<ProjectSummary>();
  }
  const r = cachedGet(projectsUrl(ids), 1800);
  if (!r.ok()) {
    return null;
  }
  return parseProjectSummariesBytes(r.body);
}
