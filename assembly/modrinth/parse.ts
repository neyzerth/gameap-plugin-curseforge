// JSON -> Modrinth model conversion, tolerant of missing/extra fields.

import { JVal, parseJson, JKind } from "../json/parser";
import { ModrinthVersion, ModrinthFile, ModrinthDependency, ProjectSummary } from "./types";

function parseFile(v: JVal): ModrinthFile {
  const f = new ModrinthFile();
  f.url = v.getStr("url", "");
  f.filename = v.getStr("filename", "");
  f.primary = v.getBool("primary", false);
  f.size = v.getU64("size", 0);
  const hashes = v.get("hashes");
  if (hashes !== null && hashes.isObj()) {
    f.sha1 = hashes.getStr("sha1", "");
  }
  return f;
}

function parseDependency(v: JVal): ModrinthDependency {
  const d = new ModrinthDependency();
  d.versionId = v.getStr("version_id", "");
  d.projectId = v.getStr("project_id", "");
  d.fileName = v.getStr("file_name", "");
  d.dependencyType = v.getStr("dependency_type", "");
  return d;
}

export function parseVersion(v: JVal): ModrinthVersion | null {
  if (!v.isObj()) {
    return null;
  }
  const m = new ModrinthVersion();
  m.id = v.getStr("id", "");
  m.projectId = v.getStr("project_id", "");
  m.name = v.getStr("name", "");
  m.versionNumber = v.getStr("version_number", "");
  m.versionType = v.getStr("version_type", "");

  const gv = v.get("game_versions");
  if (gv !== null && gv.kind == JKind.Arr) {
    for (let i = 0; i < gv.length(); i++) {
      const e = gv.at(i);
      if (e !== null && e.isStr()) {
        m.gameVersions.push(e.str);
      }
    }
  }

  const ld = v.get("loaders");
  if (ld !== null && ld.kind == JKind.Arr) {
    for (let i = 0; i < ld.length(); i++) {
      const e = ld.at(i);
      if (e !== null && e.isStr()) {
        m.loaders.push(e.str);
      }
    }
  }

  const deps = v.get("dependencies");
  if (deps !== null && deps.kind == JKind.Arr) {
    for (let i = 0; i < deps.length(); i++) {
      const e = deps.at(i);
      if (e !== null && e.isObj()) {
        m.dependencies.push(parseDependency(e));
      }
    }
  }

  const files = v.get("files");
  if (files !== null && files.kind == JKind.Arr) {
    for (let i = 0; i < files.length(); i++) {
      const e = files.at(i);
      if (e !== null && e.isObj()) {
        m.files.push(parseFile(e));
      }
    }
  }

  if (m.id.length == 0) {
    return null;
  }
  return m;
}

export function parseVersionBytes(bytes: Uint8Array): ModrinthVersion | null {
  const v = parseJson(bytes);
  if (v === null) {
    return null;
  }
  return parseVersion(v);
}

export function parseVersionArrayBytes(bytes: Uint8Array): ModrinthVersion[] | null {
  const v = parseJson(bytes);
  if (v === null || !v.isArr()) {
    return null;
  }
  const out = new Array<ModrinthVersion>();
  for (let i = 0; i < v.length(); i++) {
    const e = v.at(i);
    if (e !== null) {
      const parsed = parseVersion(e);
      if (parsed !== null) {
        out.push(parsed);
      }
    }
  }
  return out;
}

// Parses the /projects bulk response (an array). Modrinth returns `id` and `title`.
export function parseProjectSummariesBytes(bytes: Uint8Array): ProjectSummary[] | null {
  const v = parseJson(bytes);
  if (v === null || !v.isArr()) {
    return null;
  }
  const out = new Array<ProjectSummary>();
  for (let i = 0; i < v.length(); i++) {
    const e = v.at(i);
    if (e === null || !e.isObj()) {
      continue;
    }
    const p = new ProjectSummary();
    p.id = e.getStr("id", "");
    p.slug = e.getStr("slug", "");
    p.title = e.getStr("title", "");
    p.iconUrl = e.getStr("icon_url", "");
    p.projectType = e.getStr("project_type", "");
    out.push(p);
  }
  return out;
}
