// Modrinth catalogue proxy: search, bulk projects, project versions and tags.
// Responses are passed through as raw Modrinth JSON bytes with an X-Cache marker;
// the backend only adds host-side caching and loader/argument validation.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { queryFirst, queryAll, pathParam } from "../http/request";
import { ErrBox } from "../http/response";
import { resolveLoader, LoaderSpec } from "../modrinth/loaders";
import { hasApiKey } from "../settings";
import {
  cachedGet,
  mapUpstream,
  searchUrl,
  projectsUrl,
  projectVersionsUrl,
  tagUrl,
  RawResult,
} from "../modrinth/client";
import { isValidProjectRef } from "../core/paths";

const TAG_TTL: i64 = 3600;
const CATALOGUE_TTL: i64 = 1800;
const ICON_TTL: i64 = 86400;

// Only Modrinth's CDN may be proxied, so the icon route can't be turned into an
// open proxy to arbitrary hosts.
const ICON_PREFIX: string = "https://cdn.modrinth.com/";

function contentTypeForUrl(url: string): string {
  let path = url;
  const q = path.indexOf("?");
  if (q >= 0) {
    path = path.substr(0, q);
  }
  const lower = path.toLowerCase();
  if (lower.endsWith(".webp")) {
    return "image/webp";
  }
  if (lower.endsWith(".png")) {
    return "image/png";
  }
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (lower.endsWith(".gif")) {
    return "image/gif";
  }
  if (lower.endsWith(".svg")) {
    return "image/svg+xml";
  }
  return "image/png";
}

function passthrough(r: RawResult): HTTPResponse {
  const headers = new Map<string, string>();
  headers.set("Content-Type", "application/json");
  headers.set("X-Cache", r.fromCache ? "HIT" : "MISS");
  return new HTTPResponse(200, headers, r.body);
}

// Resolve a required, supported loader from the query string. Sets ErrBox on failure.
function requireLoader(req: HTTPRequest): LoaderSpec | null {
  // Phase 1: until the CurseForge client lands (Fase 2), every catalogue route
  // answers 503 without an API key so the tab can show the setup notice instead
  // of silently calling Modrinth.
  if (!hasApiKey()) {
    ErrBox.set(503, "SETUP_REQUIRED", "CurseForge API key is not configured");
    return null;
  }
  const raw = queryFirst(req, "loader");
  const spec = resolveLoader(raw);
  if (spec === null) {
    ErrBox.set(400, "INVALID_INPUT", "unknown loader");
    return null;
  }
  if (!spec.supported) {
    ErrBox.set(422, "LOADER_UNSUPPORTED", "vanilla servers have no mod loader");
    return null;
  }
  return spec;
}

function clampInt(raw: string, def: i32, min: i32, max: i32): i32 {
  if (raw.length == 0) {
    return def;
  }
  let v = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c < 0x30 || c > 0x39) {
      return def;
    }
    v = v * 10 + (c - 0x30);
    if (v > 1_000_000) {
      v = 1_000_000;
      break;
    }
  }
  if (v < min) {
    v = min;
  }
  if (v > max) {
    v = max;
  }
  return v;
}

function normalizeIndex(raw: string): string {
  if (raw == "downloads" || raw == "follows" || raw == "newest" || raw == "updated") {
    return raw;
  }
  return "relevance";
}

export function handleSearch(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  const spec = requireLoader(req);
  if (spec === null) {
    return null;
  }
  const q = queryFirst(req, "q");
  const gameVersion = queryFirst(req, "game_version");
  const offset = clampInt(queryFirst(req, "offset"), 0, 0, 10000);
  const limit = clampInt(queryFirst(req, "limit"), 20, 1, 50);
  const index = normalizeIndex(queryFirst(req, "index"));

  const rawCats = queryAll(req, "categories");
  const categories = new Array<string>();
  for (let i = 0; i < rawCats.length && categories.length < 25; i++) {
    if (isValidProjectRef(rawCats[i])) {
      categories.push(rawCats[i]);
    }
  }

  const r = cachedGet(searchUrl(q, spec, gameVersion, offset, limit, index, categories), CATALOGUE_TTL);
  const err = mapUpstream(r, "PROJECT_NOT_FOUND");
  if (err !== null) {
    ErrBox.set(err.status, err.code, err.message);
    return null;
  }
  return passthrough(r);
}

export function handleProjects(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  const raw = queryAll(req, "ids");
  const ids = new Array<string>();
  for (let i = 0; i < raw.length && ids.length < 50; i++) {
    if (isValidProjectRef(raw[i])) {
      ids.push(raw[i]);
    }
  }
  if (ids.length == 0) {
    const headers = new Map<string, string>();
    headers.set("Content-Type", "application/json");
    return new HTTPResponse(200, headers, Uint8Array.wrap(String.UTF8.encode("[]")));
  }

  const r = cachedGet(projectsUrl(ids), CATALOGUE_TTL);
  const err = mapUpstream(r, "PROJECT_NOT_FOUND");
  if (err !== null) {
    ErrBox.set(err.status, err.code, err.message);
    return null;
  }
  return passthrough(r);
}

export function handleVersions(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  const project = pathParam(params, "project");
  if (!isValidProjectRef(project)) {
    ErrBox.set(400, "INVALID_INPUT", "invalid project id");
    return null;
  }
  const spec = requireLoader(req);
  if (spec === null) {
    return null;
  }
  const gameVersion = queryFirst(req, "game_version");

  const r = cachedGet(projectVersionsUrl(project, spec, gameVersion), CATALOGUE_TTL);
  const err = mapUpstream(r, "PROJECT_NOT_FOUND");
  if (err !== null) {
    ErrBox.set(err.status, err.code, err.message);
    return null;
  }
  return passthrough(r);
}

function tagResponse(req: HTTPRequest, params: Map<string, string>, tag: string): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  const r = cachedGet(tagUrl(tag), TAG_TTL);
  const err = mapUpstream(r, "NOT_FOUND");
  if (err !== null) {
    ErrBox.set(err.status, err.code, err.message);
    return null;
  }
  return passthrough(r);
}

export function handleTagGameVersions(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  return tagResponse(req, params, "game_version");
}

export function handleTagLoaders(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  return tagResponse(req, params, "loader");
}

export function handleTagCategories(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  return tagResponse(req, params, "category");
}

// Fetch a Modrinth icon through the panel, caching the bytes host-side (a day) and
// telling the browser to cache too. Serving from the plugin's own origin also keeps
// icons within the panel's img-src content policy.
export function handleIcon(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  // Public route: no server/auth lookup, only strict URL validation.
  const url = queryFirst(req, "url");
  if (url.length == 0 || !url.startsWith(ICON_PREFIX)) {
    ErrBox.set(400, "INVALID_INPUT", "icon url must be a cdn.modrinth.com URL");
    return null;
  }

  const r = cachedGet(url, ICON_TTL);
  const err = mapUpstream(r, "NOT_FOUND");
  if (err !== null) {
    ErrBox.set(err.status, err.code, err.message);
    return null;
  }

  const headers = new Map<string, string>();
  headers.set("Content-Type", contentTypeForUrl(url));
  headers.set("Cache-Control", "public, max-age=86400");
  headers.set("X-Cache", r.fromCache ? "HIT" : "MISS");
  return new HTTPResponse(200, headers, r.body);
}
