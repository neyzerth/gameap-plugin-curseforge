// CurseForge catalogue proxy: search, project details, versions, tags and
// the icon image proxy. Responses keep the JSON contract the frontend was
// built against (hits/total_hits, project objects, version objects), so the
// Vue side does not change; only the upstream source does.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { resolveSpec } from "./resolve";
import { queryFirst, queryAll, pathParam } from "../http/request";
import { ErrBox, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { CfLoaderSpec, fileLoaderNames, relationTypeName } from "../curseforge/loaders";
import { CfFile, CfMod, CfCategory, CfSearchResult } from "../curseforge/types";
import {
  cfGet,
  getSearch,
  getMod,
  listFiles,
  mapUpstream,
  categoriesUrl,
  descriptionUrl,
  TTL_CATEGORIES,
  TTL_MOD,
} from "../curseforge/client";
import { parseJson } from "../json/parser";
import { fetch } from "../host/http";
import { cacheGet, cacheSet } from "../host/cache";
import { sha1Hex } from "../core/sha1";
import { parseCategoriesBytes } from "../curseforge/parse";
import { hasApiKey } from "../settings";
import { isValidProjectRef } from "../core/paths";
import { stripHtmlToText } from "../core/htmltext";
import { catalogueFiltersByVersion } from "../catalog/games";

const CATALOGUE_TTL: i64 = 1800;
const ICON_TTL: i64 = 86400;

function requireApiKey(): bool {
  if (!hasApiKey()) {
    ErrBox.set(503, "SETUP_REQUIRED", "CurseForge API key is not configured");
    return false;
  }
  return true;
}

// Long description as plain text (see core/htmltext.ts). Best-effort: any
// upstream failure yields "" and the modal falls back to the summary.
function fetchDescriptionText(modId: string): string {
  const r = cfGet(descriptionUrl(modId), TTL_MOD);
  if (!r.ok()) {
    return "";
  }
  const v = parseJson(r.body);
  if (v === null) {
    return "";
  }
  const data = v.get("data");
  if (data !== null && data.isStr()) {
    return stripHtmlToText(data.str);
  }
  return "";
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

// Frontend sort values -> CurseForge sortField (docs/CF-API-NOTAS.md:
// 1 Featured, 2 Popularity, 3 LastUpdated, 4 Name, 6 TotalDownloads).
function normalizeSort(raw: string): i32 {
  if (raw == "downloads") {
    return 6;
  }
  if (raw == "updated" || raw == "newest") {
    return 3;
  }
  if (raw == "name") {
    return 4;
  }
  return 2;
}

function sortDesc(raw: string): bool {
  return raw != "name";
}

// Parse a clamped non-negative integer without accepting junk ("12x" -> -1).
function parseNonNegativeInt(raw: string): i32 {
  if (raw.length == 0) {
    return -1;
  }
  let v: i32 = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c < 0x30 || c > 0x39) {
      return -1;
    }
    v = v * 10 + (c - 0x30);
    if (v > 100_000_000) {
      return -1;
    }
  }
  return v;
}

function projectTypeOf(classId: i32): string {
  // The frontend only distinguishes mod vs plugin for the details modal.
  return classId == 5 ? "plugin" : "mod";
}

// One search hit, in the shape CatalogList.vue renders.
function writeHit(w: JsonWriter, m: CfMod): void {
  w.beginObj();
  w.key("project_id");
  w.str(m.id);
  w.key("slug");
  w.str(m.slug);
  w.key("title");
  w.str(m.name);
  w.key("description");
  w.str(m.summary);
  w.key("author");
  w.str(m.authorName());
  w.key("downloads");
  w.uint(m.downloadCount);
  w.key("icon_url");
  w.str(m.logoThumbnailUrl);
  w.key("date_modified");
  w.str(m.dateModified);
  w.key("project_type");
  w.str(projectTypeOf(m.classId));
  w.key("categories");
  w.beginArr();
  const names = m.categoryNames();
  for (let i = 0; i < names.length; i++) {
    w.str(names[i]);
  }
  w.endArr();
  w.key("website_url");
  w.str(m.websiteUrl);
  w.endObj();
}

function writeSearch(w: JsonWriter, r: CfSearchResult, offset: i32, limit: i32): void {
  w.beginObj();
  w.key("hits");
  w.beginArr();
  for (let i = 0; i < r.data.length; i++) {
    writeHit(w, r.data[i]);
  }
  w.endArr();
  w.key("total_hits");
  w.int(r.pagination.totalCount);
  w.key("offset");
  w.int(offset);
  w.key("limit");
  w.int(limit);
  w.endObj();
}

// Full project object for the details modal. `followers`/`license` have no
// CurseForge source: 0 / null, which the modal hides. `body` is the long
// description fetched from /mods/{id}/description, already stripped to
// plain text server-side (author HTML never reaches the frontend as HTML).
function writeProject(w: JsonWriter, m: CfMod, body: string): void {
  w.beginObj();
  w.key("id");
  w.str(m.id);
  w.key("slug");
  w.str(m.slug);
  w.key("title");
  w.str(m.name);
  w.key("description");
  w.str(m.summary);
  w.key("body");
  w.str(body);
  w.key("icon_url");
  w.str(m.logoThumbnailUrl);
  w.key("project_type");
  w.str(projectTypeOf(m.classId));
  w.key("team");
  w.str(m.authorName());
  w.key("categories");
  w.beginArr();
  const names = m.categoryNames();
  for (let i = 0; i < names.length; i++) {
    w.str(names[i]);
  }
  w.endArr();
  w.key("downloads");
  w.uint(m.downloadCount);
  w.key("followers");
  w.uint(0);
  w.key("license");
  w.nul();
  w.key("gallery");
  w.beginArr();
  for (let i = 0; i < m.screenshots.length; i++) {
    const s = m.screenshots[i];
    w.beginObj();
    w.key("url");
    w.str(s.url);
    w.key("featured");
    w.bool(false);
    w.key("title");
    w.str(s.title);
    w.key("description");
    w.str(s.description);
    w.key("ordering");
    w.int(i);
    w.endObj();
  }
  w.endArr();
  w.key("source_url");
  w.str(m.sourceUrl);
  w.key("issues_url");
  w.str(m.issuesUrl);
  w.key("wiki_url");
  w.str(m.wikiUrl);
  w.key("website_url");
  w.str(m.websiteUrl);
  w.key("published");
  w.str(m.dateCreated);
  w.key("updated");
  w.str(m.dateModified);
  w.endObj();
}

function releaseTypeName(t: i32): string {
  if (t == 1) {
    return "release";
  }
  if (t == 2) {
    return "beta";
  }
  return "alpha";
}

// One file as a "version" object for VersionsModal.vue. `files[0].url` is
// left empty: the signed URL is resolved at install time (it can be absent
// on the file itself and is only minted by the /download-url endpoint).
function writeVersion(w: JsonWriter, f: CfFile): void {
  w.beginObj();
  w.key("id");
  w.str(f.id);
  w.key("project_id");
  w.str(f.modId);
  w.key("name");
  w.str(f.displayName);
  w.key("version_number");
  w.str(f.displayName);
  w.key("version_type");
  w.str(releaseTypeName(f.releaseType));
  w.key("game_versions");
  w.beginArr();
  for (let i = 0; i < f.gameVersions.length; i++) {
    w.str(f.gameVersions[i]);
  }
  w.endArr();
  w.key("loaders");
  w.beginArr();
  const ln = fileLoaderNames(f);
  for (let i = 0; i < ln.length; i++) {
    w.str(ln[i]);
  }
  w.endArr();
  w.key("featured");
  w.bool(false);
  w.key("downloads");
  w.uint(f.downloadCount);
  w.key("date_published");
  w.str(f.fileDate);
  w.key("changelog");
  w.nul();
  w.key("dependencies");
  w.beginArr();
  for (let i = 0; i < f.dependencies.length; i++) {
    const d = f.dependencies[i];
    w.beginObj();
    w.key("project_id");
    w.str(d.modId);
    w.key("version_id");
    w.nul();
    w.key("file_name");
    w.nul();
    w.key("dependency_type");
    w.str(relationTypeName(d.relationType));
    w.endObj();
  }
  w.endArr();
  w.key("files");
  w.beginArr();
  w.beginObj();
  w.key("url");
  w.str(f.downloadUrl);
  w.key("filename");
  w.str(f.fileName);
  w.key("primary");
  w.bool(true);
  w.key("size");
  w.uint(f.fileLength);
  w.key("hashes");
  w.beginObj();
  w.key("sha1");
  w.str(f.sha1());
  w.endObj();
  w.endObj();
  w.endArr();
  w.endObj();
}

export function handleSearch(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  if (!requireApiKey()) {
    return null;
  }
  const game = ctx.game;
  if (game === null) {
    return null;
  }
  const spec = resolveSpec(game, queryFirst(req, "loader"));
  if (spec === null) {
    return null;
  }
  const q = queryFirst(req, "q");
  // Only games whose version string matches CurseForge labels filter by it
  // (Minecraft); Hytale's version.txt never does — see catalog/games.ts.
  const rawGameVersion = queryFirst(req, "game_version");
  const gameVersion = catalogueFiltersByVersion(game) ? rawGameVersion : "";
  const offset = clampInt(queryFirst(req, "offset"), 0, 0, 10000);
  const limit = clampInt(queryFirst(req, "limit"), 20, 1, 50);
  const sort = queryFirst(req, "index");

  // Category filter: numeric CurseForge category ids (`category_id`, up to
  // 10 like the API allows). Anything else is ignored, never embedded.
  const rawCatIds = queryAll(req, "category_id");
  const categoryIds = new Array<i32>();
  for (let i = 0; i < rawCatIds.length && categoryIds.length < 10; i++) {
    const v = parseNonNegativeInt(rawCatIds[i]);
    if (v > 0) {
      categoryIds.push(v);
    }
  }

  const result = getSearch(
    game.cfGameId,
    spec.classId,
    gameVersion,
    spec.modLoaderType,
    q,
    normalizeSort(sort),
    sortDesc(sort),
    offset,
    limit,
    categoryIds
  );
  if (result === null) {
    ErrBox.set(502, "UPSTREAM_ERROR", "CurseForge search failed");
    return null;
  }
  const w = new JsonWriter();
  writeSearch(w, result, offset, limit);
  return jsonResponse(200, w.toBytes());
}

export function handleProjects(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  if (!requireApiKey()) {
    return null;
  }
  const raw = queryAll(req, "ids");
  const ids = new Array<string>();
  for (let i = 0; i < raw.length && ids.length < 50; i++) {
    if (isValidProjectRef(raw[i])) {
      ids.push(raw[i]);
    }
  }
  const w = new JsonWriter();
  w.beginArr();
  for (let i = 0; i < ids.length; i++) {
    const m = getMod(ids[i]);
    if (m !== null) {
      writeProject(w, m, fetchDescriptionText(ids[i]));
    }
  }
  w.endArr();
  return jsonResponse(200, w.toBytes());
}

export function handleVersions(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  if (!requireApiKey()) {
    return null;
  }
  const project = pathParam(params, "project");
  if (!isValidProjectRef(project)) {
    ErrBox.set(400, "INVALID_INPUT", "invalid project id");
    return null;
  }
  const game = ctx.game;
  if (game === null) {
    return null;
  }
  const spec = resolveSpec(game, queryFirst(req, "loader"));
  if (spec === null) {
    return null;
  }
  const rawGameVersion = queryFirst(req, "game_version");
  const gameVersion = catalogueFiltersByVersion(game) ? rawGameVersion : "";

  const list = listFiles(project, gameVersion, spec.modLoaderType, 0, 50);
  if (list === null) {
    ErrBox.set(502, "UPSTREAM_ERROR", "could not list files from CurseForge");
    return null;
  }
  const w = new JsonWriter();
  w.beginArr();
  for (let i = 0; i < list.length; i++) {
    writeVersion(w, list[i]);
  }
  w.endArr();
  return jsonResponse(200, w.toBytes());
}

function tagResponse(req: HTTPRequest, params: Map<string, string>, tag: string): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  if (!requireApiKey()) {
    return null;
  }
  const game = ctx.game;
  if (game === null) {
    return null;
  }

  const w = new JsonWriter();
  if (tag == "category") {
    // The categories tag is fetched before any loader is chosen (the tab
    // loads it on mount): fall back to the game's mods class when the
    // request carries no loader instead of rejecting the whole call.
    const rawLoader = queryFirst(req, "loader");
    let spec = resolveSpec(game, rawLoader);
    if (spec === null && !game.loaderAware) {
      spec = resolveSpec(game, "");
    }
    if (spec === null) {
      spec = resolveSpec(game, "fabric");
    }
    if (spec === null) {
      return null;
    }
    const r = cfGet(categoriesUrl(game.cfGameId, spec.classId), TTL_CATEGORIES);
    const err = mapUpstream(r, "NOT_FOUND");
    if (err !== null) {
      ErrBox.set(err.status, err.code, err.message);
      return null;
    }
    const cats = parseCategoriesBytes(r.body);
    w.beginArr();
    if (cats !== null) {
      for (let i = 0; i < cats.length; i++) {
        const c: CfCategory = cats[i];
        if (c.isClass) {
          continue;
        }
        w.beginObj();
        w.key("id");
        w.str(c.id.toString());
        w.key("icon");
        w.str(c.iconUrl);
        w.key("name");
        w.str(c.slug);
        w.key("project_type");
        w.str(projectTypeOf(c.classId));
        w.key("header");
        w.str("categories");
        w.endObj();
      }
    }
    w.endArr();
  } else if (tag == "game_version") {
    w.beginArr();
    if (game.code == "hytale") {
      w.str("Early Access");
    }
    w.endArr();
  } else {
    // Loaders: the frontend detects the loader from /state, so this tag list
    // carries no information beyond the known Minecraft loaders.
    w.beginArr();
    if (game.loaderAware) {
      w.str("forge");
      w.str("neoforge");
      w.str("fabric");
      w.str("quilt");
      w.str("paper");
      w.str("purpur");
      w.str("spigot");
      w.str("craftbukkit");
      w.str("folia");
    }
    w.endArr();
  }
  return jsonResponse(200, w.toBytes());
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

// ForgeCDN hosts both mod logos and screenshots. Only that CDN (and its
// media subdomain) may be proxied, so the icon route can't be turned into an
// open proxy to arbitrary hosts.
function isAllowedIconUrl(url: string): bool {
  return (
    url.startsWith("https://media.forgecdn.net/") ||
    url.startsWith("https://www.forgecdn.net/")
  );
}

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

// Fetch a ForgeCDN image through the panel, caching the bytes host-side (a
// day) and telling the browser to cache too. Serving from the plugin's own
// origin also keeps icons within the panel's img-src content policy.
//
// The image CDN is public: the request carries no x-api-key header, only a
// UA, and the bytes are cached under a URL-derived key.
export function handleIcon(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  // Public route: no server/auth lookup, only strict URL validation.
  const url = queryFirst(req, "url");
  if (url.length == 0 || !isAllowedIconUrl(url)) {
    ErrBox.set(400, "INVALID_INPUT", "icon url must be a forgecdn.net URL");
    return null;
  }

  const key = "cf:icon:v1:" + sha1Hex(Uint8Array.wrap(String.UTF8.encode(url)));
  const cached = cacheGet(key);
  let body: Uint8Array;
  let fromCache = false;
  if (cached !== null) {
    body = cached;
    fromCache = true;
  } else {
    const headers = new Map<string, string>();
    const resp = fetch("GET", url, headers, 20);
    if (resp === null || resp.error.length != 0 || resp.statusCode != 200) {
      const status = resp === null ? 502 : resp.statusCode;
      ErrBox.set(status == 404 ? 404 : 502, status == 404 ? "NOT_FOUND" : "UPSTREAM_ERROR", "icon fetch failed from forgecdn.net");
      return null;
    }
    body = resp.body;
    cacheSet(key, body, ICON_TTL);
  }

  const headers = new Map<string, string>();
  headers.set("Content-Type", contentTypeForUrl(url));
  headers.set("Cache-Control", "public, max-age=86400");
  headers.set("X-Cache", fromCache ? "HIT" : "MISS");
  return new HTTPResponse(200, headers, body);
}
