// JSON -> CurseForge model conversion, tolerant of missing/extra fields.
// Every CurseForge response wraps its payload in {"data": ...}.

import { JVal, parseJson, JKind } from "../json/parser";
import {
  CfAuthor,
  CfCategory,
  CfDependency,
  CfFile,
  CfGame,
  CfMod,
  CfPagination,
  CfScreenshot,
  CfSearchResult,
} from "./types";

function strArr(v: JVal | null): string[] {
  const out = new Array<string>();
  if (v !== null && v.kind == JKind.Arr) {
    for (let i = 0; i < v.length(); i++) {
      const e = v.at(i);
      if (e !== null && e.isStr()) {
        out.push(e.str);
      }
    }
  }
  return out;
}

function u64Of(v: JVal | null): u64 {
  if (v === null || !v.isNum()) {
    return 0;
  }
  return <u64>v.num;
}

function i32Of(v: JVal | null): i32 {
  if (v === null || !v.isNum()) {
    return 0;
  }
  return <i32>v.num;
}

function idStr(v: JVal | null): string {
  // CurseForge ids are numbers on the wire; our contract keeps them as strings.
  if (v === null) {
    return "";
  }
  if (v.isNum()) {
    return (<u64>v.num).toString();
  }
  if (v.isStr()) {
    return v.str;
  }
  return "";
}

export function parseAuthor(v: JVal): CfAuthor {
  const a = new CfAuthor();
  a.id = u64Of(v.get("id"));
  a.name = v.getStr("name", "");
  a.url = v.getStr("url", "");
  a.avatarUrl = v.getStr("avatarUrl", "");
  return a;
}

export function parseCategory(v: JVal): CfCategory {
  const c = new CfCategory();
  c.id = i32Of(v.get("id"));
  c.gameId = i32Of(v.get("gameId"));
  c.name = v.getStr("name", "");
  c.slug = v.getStr("slug", "");
  c.url = v.getStr("url", "");
  c.iconUrl = v.getStr("iconUrl", "");
  c.dateModified = v.getStr("dateModified", "");
  c.isClass = v.getBool("isClass", false);
  c.classId = i32Of(v.get("classId"));
  c.parentCategoryId = i32Of(v.get("parentCategoryId"));
  c.displayIndex = i32Of(v.get("displayIndex"));
  return c;
}

function parseScreenshot(v: JVal): CfScreenshot {
  const s = new CfScreenshot();
  s.id = u64Of(v.get("id"));
  s.title = v.getStr("title", "");
  s.description = v.getStr("description", "");
  s.thumbnailUrl = v.getStr("thumbnailUrl", "");
  s.url = v.getStr("url", "");
  return s;
}

function parseDependency(v: JVal): CfDependency {
  const d = new CfDependency();
  d.modId = idStr(v.get("modId"));
  d.relationType = i32Of(v.get("relationType"));
  return d;
}

export function parseFile(v: JVal): CfFile | null {
  if (!v.isObj()) {
    return null;
  }
  const f = new CfFile();
  f.id = idStr(v.get("id"));
  if (f.id.length == 0) {
    return null;
  }
  f.gameId = i32Of(v.get("gameId"));
  f.modId = idStr(v.get("modId"));
  f.isAvailable = v.getBool("isAvailable", false);
  f.displayName = v.getStr("displayName", "");
  f.fileName = v.getStr("fileName", "");
  f.releaseType = i32Of(v.get("releaseType"));
  f.fileStatus = i32Of(v.get("fileStatus"));
  f.fileLength = u64Of(v.get("fileLength"));
  f.downloadCount = u64Of(v.get("downloadCount"));
  f.fileDate = v.getStr("fileDate", "");
  const du = v.get("downloadUrl");
  f.downloadUrl = du !== null && du.isStr() ? du.str : "";
  f.gameVersions = strArr(v.get("gameVersions"));
  f.fileFingerprint = u64Of(v.get("fileFingerprint"));
  f.isServerPack = v.getBool("isServerPack", false);
  f.alternateFileId = idStr(v.get("alternateFileId"));

  const hashes = v.get("hashes");
  if (hashes !== null && hashes.kind == JKind.Arr) {
    for (let i = 0; i < hashes.length(); i++) {
      const h = hashes.at(i);
      if (h !== null && h.isObj()) {
        f.hashes.push(h.getStr("value", ""));
        f.hashAlgos.push(i32Of(h.get("algo")));
      }
    }
  }

  const deps = v.get("dependencies");
  if (deps !== null && deps.kind == JKind.Arr) {
    for (let i = 0; i < deps.length(); i++) {
      const e = deps.at(i);
      if (e !== null && e.isObj()) {
        f.dependencies.push(parseDependency(e));
      }
    }
  }
  return f;
}

export function parseMod(v: JVal): CfMod | null {
  if (!v.isObj()) {
    return null;
  }
  const m = new CfMod();
  m.id = idStr(v.get("id"));
  if (m.id.length == 0) {
    return null;
  }
  m.gameId = i32Of(v.get("gameId"));
  m.name = v.getStr("name", "");
  m.slug = v.getStr("slug", "");
  m.summary = v.getStr("summary", "");
  m.downloadCount = u64Of(v.get("downloadCount"));
  m.classId = i32Of(v.get("classId"));
  m.primaryCategoryId = i32Of(v.get("primaryCategoryId"));
  m.status = i32Of(v.get("status"));
  m.isAvailable = v.getBool("isAvailable", false);
  m.allowModDistribution = v.getBool("allowModDistribution", true);
  m.licenseType = i32Of(v.get("licenseType"));
  m.dateCreated = v.getStr("dateCreated", "");
  m.dateModified = v.getStr("dateModified", "");
  m.dateReleased = v.getStr("dateReleased", "");

  const links = v.get("links");
  if (links !== null && links.isObj()) {
    m.websiteUrl = links.getStr("websiteUrl", "");
    m.wikiUrl = links.getStr("wikiUrl", "");
    m.issuesUrl = links.getStr("issuesUrl", "");
    m.sourceUrl = links.getStr("sourceUrl", "");
  }

  const logo = v.get("logo");
  if (logo !== null && logo.isObj()) {
    m.logoUrl = logo.getStr("url", "");
    m.logoThumbnailUrl = logo.getStr("thumbnailUrl", "");
  }

  const authors = v.get("authors");
  if (authors !== null && authors.kind == JKind.Arr) {
    for (let i = 0; i < authors.length(); i++) {
      const e = authors.at(i);
      if (e !== null && e.isObj()) {
        m.authors.push(parseAuthor(e));
      }
    }
  }

  const cats = v.get("categories");
  if (cats !== null && cats.kind == JKind.Arr) {
    for (let i = 0; i < cats.length(); i++) {
      const e = cats.at(i);
      if (e !== null && e.isObj()) {
        m.categories.push(parseCategory(e));
      }
    }
  }

  const shots = v.get("screenshots");
  if (shots !== null && shots.kind == JKind.Arr) {
    for (let i = 0; i < shots.length(); i++) {
      const e = shots.at(i);
      if (e !== null && e.isObj()) {
        m.screenshots.push(parseScreenshot(e));
      }
    }
  }

  const files = v.get("latestFiles");
  if (files !== null && files.kind == JKind.Arr) {
    for (let i = 0; i < files.length(); i++) {
      const e = files.at(i);
      if (e !== null && e.isObj()) {
        const f = parseFile(e);
        if (f !== null) {
          m.latestFiles.push(f);
        }
      }
    }
  }
  return m;
}

export function parsePagination(v: JVal | null): CfPagination {
  const p = new CfPagination();
  if (v !== null && v.isObj()) {
    p.index = i32Of(v.get("index"));
    p.pageSize = i32Of(v.get("pageSize"));
    p.resultCount = i32Of(v.get("resultCount"));
    p.totalCount = i32Of(v.get("totalCount"));
  }
  return p;
}

// {"data":[...],"pagination":{...}} — the search envelope.
export function parseSearchBytes(bytes: Uint8Array): CfSearchResult | null {
  const root = parseJson(bytes);
  if (root === null || !root.isObj()) {
    return null;
  }
  const out = new CfSearchResult();
  out.pagination = parsePagination(root.get("pagination"));
  const data = root.get("data");
  if (data !== null && data.kind == JKind.Arr) {
    for (let i = 0; i < data.length(); i++) {
      const e = data.at(i);
      if (e !== null && e.isObj()) {
        const m = parseMod(e);
        if (m !== null) {
          out.data.push(m);
        }
      }
    }
  }
  return out;
}

// {"data": {...mod...}} — single mod envelope.
export function parseModBytes(bytes: Uint8Array): CfMod | null {
  const root = parseJson(bytes);
  if (root === null || !root.isObj()) {
    return null;
  }
  const data = root.get("data");
  return data !== null ? parseMod(data) : null;
}

// {"data": {...file...}} — single file envelope.
export function parseFileBytes(bytes: Uint8Array): CfFile | null {
  const root = parseJson(bytes);
  if (root === null || !root.isObj()) {
    return null;
  }
  const data = root.get("data");
  return data !== null ? parseFile(data) : null;
}

// {"data": [...files...], "pagination": {...}} — files list envelope.
export function parseFilesBytes(bytes: Uint8Array): CfFile[] | null {
  const root = parseJson(bytes);
  if (root === null || !root.isObj()) {
    return null;
  }
  const data = root.get("data");
  if (data === null || data.kind != JKind.Arr) {
    return null;
  }
  const out = new Array<CfFile>();
  for (let i = 0; i < data.length(); i++) {
    const e = data.at(i);
    if (e !== null && e.isObj()) {
      const f = parseFile(e);
      if (f !== null) {
        out.push(f);
      }
    }
  }
  return out;
}

// {"data": [...categories...]} — plain array envelope (no pagination).
export function parseCategoriesBytes(bytes: Uint8Array): CfCategory[] | null {
  const root = parseJson(bytes);
  if (root === null || !root.isObj()) {
    return null;
  }
  const data = root.get("data");
  if (data === null || data.kind != JKind.Arr) {
    return null;
  }
  const out = new Array<CfCategory>();
  for (let i = 0; i < data.length(); i++) {
    const e = data.at(i);
    if (e !== null && e.isObj()) {
      out.push(parseCategory(e));
    }
  }
  return out;
}

// {"data": {...game...}} — single game envelope.
export function parseGameBytes(bytes: Uint8Array): CfGame | null {
  const root = parseJson(bytes);
  if (root === null || !root.isObj()) {
    return null;
  }
  const data = root.get("data");
  if (data === null || !data.isObj()) {
    return null;
  }
  const g = new CfGame();
  g.id = i32Of(data.get("id"));
  g.name = data.getStr("name", "");
  g.slug = data.getStr("slug", "");
  g.dateModified = data.getStr("dateModified", "");
  g.status = i32Of(data.get("status"));
  g.apiStatus = i32Of(data.get("apiStatus"));
  const assets = data.get("assets");
  if (assets !== null && assets.isObj()) {
    g.iconUrl = assets.getStr("iconUrl", "");
    g.tileUrl = assets.getStr("tileUrl", "");
    g.coverUrl = assets.getStr("coverUrl", "");
  }
  return g;
}
