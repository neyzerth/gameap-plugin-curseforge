// POST /servers/{id}/mods/install — install a mod, optionally with its required
// dependencies. Dependencies are installed deepest-first, the root last. Each
// successful upload is recorded in KV immediately so a failure never leaves an
// unrecorded file. A mid-chain dependency failure stops the chain and reports what
// was installed.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { JVal, JKind } from "../json/parser";
import { ServerCtx } from "./ctx";
import { pathParam, parseBodyObj } from "../http/request";
import { ApiError, errorResponse, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { parseModRequest, ModRequest } from "./common";
import { resolveTargetVersion, fetchOneVersion, validateCompat } from "./resolve";
import { ModrinthVersion } from "../modrinth/types";
import { LoaderSpec } from "../modrinth/loaders";
import { InstalledMod, loadInstalled, addOrReplace, findByProject } from "../store/installed_repo";
import { resolveRequired, ResolvedDep } from "../core/deps";
import { downloadVerified, MAX_FILE_SIZE } from "../core/download";
import { targetPaths, ensureFolder, placeFile, removeVariants, fileExists } from "../core/installer";
import { sanitizeFileName } from "../core/paths";
import { remove } from "../host/nodefs";
import { Budget, Clock } from "../core/budget";

class InstallItem {
  projectId: string = "";
  versionId: string = "";
  versionNumber: string = "";
  name: string = "";
  url: string = "";
  filename: string = "";
  size: u64 = 0;
  sha1: string = "";
  depth: i32 = 0;
  asDependency: bool = false;
  requiredBy: string = "";
}

class Skipped {
  projectId: string;
  reason: string;
  constructor(projectId: string, reason: string) {
    this.projectId = projectId;
    this.reason = reason;
  }
}

function itemFromVersion(v: ModrinthVersion, asDependency: bool, requiredBy: string): InstallItem | null {
  const file = v.pickPrimaryFile();
  if (file === null || file.url.length == 0) {
    return null;
  }
  const it = new InstallItem();
  it.projectId = v.projectId;
  it.versionId = v.id;
  it.versionNumber = v.versionNumber;
  it.name = v.name;
  it.url = file.url;
  it.filename = file.filename;
  it.size = file.size;
  it.sha1 = file.sha1;
  it.asDependency = asDependency;
  it.requiredBy = requiredBy;
  return it;
}

function itemFromDep(dep: ResolvedDep, rootProjectId: string): InstallItem {
  const it = new InstallItem();
  it.projectId = dep.projectId;
  it.versionId = dep.versionId;
  it.versionNumber = dep.versionNumber;
  it.url = dep.url;
  it.filename = dep.filename;
  it.size = dep.size;
  it.sha1 = dep.sha1;
  it.depth = dep.depth;
  it.asDependency = true;
  it.requiredBy = rootProjectId;
  return it;
}

// Install one item: validate name/size, ensure folder, guard collisions, download,
// verify, upload, then record in KV. Returns null on success or an ApiError.
function installItem(ctx: ServerCtx, spec: LoaderSpec, gameVersion: string, item: InstallItem, installed: InstalledMod[], added: InstalledMod[], force: bool, budget: Budget): ApiError | null {
  const filename = sanitizeFileName(item.filename);
  if (filename.length == 0) {
    return new ApiError(422, "UNSUPPORTED_FILE_TYPE", "mod file is not a valid .jar");
  }
  if (item.size > MAX_FILE_SIZE) {
    return new ApiError(413, "MOD_TOO_LARGE", "file exceeds the 64 MB limit");
  }

  const paths = targetPaths(ctx, spec.folder, filename);
  const folderErr = ensureFolder(ctx, paths.folderAbs);
  if (folderErr !== null) {
    return folderErr;
  }

  const exists = fileExists(ctx.nodeId, paths.enabledAbs) || fileExists(ctx.nodeId, paths.disabledAbs);
  if (exists) {
    if (!force) {
      return new ApiError(409, "FILE_EXISTS", "a file named " + filename + " already exists");
    }
    removeVariants(ctx, paths, filename);
  }

  const outcome = downloadVerified(item.url, item.size, item.sha1, budget);
  const dlErr = outcome.err;
  if (dlErr !== null) {
    return dlErr;
  }

  const placeErr = placeFile(ctx, paths.enabledAbs, outcome.bytes!);
  if (placeErr !== null) {
    return placeErr;
  }

  const entry = new InstalledMod();
  entry.projectId = item.projectId;
  entry.projectType = spec.projectType;
  entry.name = item.name;
  entry.versionId = item.versionId;
  entry.versionNumber = item.versionNumber;
  entry.filename = filename;
  entry.folder = spec.folder;
  entry.loader = spec.loader;
  entry.gameVersion = gameVersion;
  entry.size = item.size;
  entry.sha1 = item.sha1;
  entry.enabled = true;
  const now = Clock.unixSeconds();
  entry.installedAt = now;
  entry.updatedAt = now;
  entry.installedAsDependency = item.asDependency;
  if (item.asDependency && item.requiredBy.length != 0) {
    entry.dependencyOf.push(item.requiredBy);
  }

  installed.push(entry);
  // Reload-merge so a sibling install running concurrently is not overwritten.
  if (!addOrReplace(ctx.serverId, entry)) {
    // Compensate: drop the just-uploaded file and the unsaved entry.
    remove(ctx.nodeId, paths.enabledAbs, false);
    installed.pop();
    return new ApiError(500, "STORAGE_WRITE_FAILED", "failed to persist installed-mod record");
  }
  added.push(entry);
  return null;
}

function readBool(body: JVal, key: string): bool {
  return body.getBool(key, false);
}

function readVersionIds(body: JVal): string[] {
  const out = new Array<string>();
  const arr = body.get("dependency_version_ids");
  if (arr !== null && arr.kind == JKind.Arr) {
    for (let i = 0; i < arr.length(); i++) {
      const e = arr.at(i);
      if (e !== null && e.isStr() && e.str.length != 0) {
        out.push(e.str);
      }
    }
  }
  return out;
}

// Order dependency items deepest-first so leaves land before their dependents.
function sortDeepestFirst(items: InstallItem[]): void {
  for (let i = 1; i < items.length; i++) {
    const cur = items[i];
    let j = i - 1;
    while (j >= 0 && items[j].depth < cur.depth) {
      items[j + 1] = items[j];
      j--;
    }
    items[j + 1] = cur;
  }
}

function entryJson(w: JsonWriter, m: InstalledMod): void {
  w.beginObj();
  w.key("project_id");
  w.str(m.projectId);
  w.key("name");
  w.str(m.name);
  w.key("version_id");
  w.str(m.versionId);
  w.key("version_number");
  w.str(m.versionNumber);
  w.key("filename");
  w.str(m.filename);
  w.key("folder");
  w.str(m.folder);
  w.key("size");
  w.uint(m.size);
  w.key("installed_as_dependency");
  w.bool(m.installedAsDependency);
  w.endObj();
}

export function handleInstall(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const budget = new Budget();
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }
  const body = parseBodyObj(req);
  if (body === null) {
    return null;
  }
  const mr = parseModRequest(body);
  if (mr === null) {
    return null;
  }
  const force = readBool(body, "force");
  const withDeps = readBool(body, "install_dependencies");

  const version = resolveTargetVersion(mr.projectId, mr.versionId, mr.spec, mr.gameVersion);
  if (version === null) {
    return null;
  }

  const installed = loadInstalled(ctx.serverId);
  const existingIdx = findByProject(installed, version.projectId);
  if (existingIdx >= 0) {
    const status = installed[existingIdx].versionId == version.id ? "already installed" : "installed at a different version; use update";
    return errorResponse(new ApiError(409, "ALREADY_INSTALLED", status));
  }

  const rootItem = itemFromVersion(version, false, "");
  if (rootItem === null) {
    return errorResponse(new ApiError(422, "UNSUPPORTED_FILE_TYPE", "version has no downloadable file"));
  }

  const depItems = new Array<InstallItem>();
  const skipped = new Array<Skipped>();
  if (withDeps) {
    const clientIds = readVersionIds(body);
    if (clientIds.length > 0) {
      for (let i = 0; i < clientIds.length; i++) {
        const dv = fetchOneVersion(clientIds[i]);
        if (dv === null) {
          return null;
        }
        if (!validateCompat(dv, "", mr.spec, mr.gameVersion)) {
          return null;
        }
        if (findByProject(installed, dv.projectId) >= 0) {
          skipped.push(new Skipped(dv.projectId, "already installed"));
          continue;
        }
        const it = itemFromVersion(dv, true, version.projectId);
        if (it !== null) {
          depItems.push(it);
        }
      }
    } else {
      const resolved = resolveRequired(version, mr.spec, mr.gameVersion, installed, budget);
      for (let i = 0; i < resolved.deps.length; i++) {
        const d = resolved.deps[i];
        if (d.alreadyInstalled) {
          skipped.push(new Skipped(d.projectId, "already installed"));
          continue;
        }
        if (d.url.length != 0) {
          depItems.push(itemFromDep(d, version.projectId));
        }
      }
    }
    sortDeepestFirst(depItems);
  }

  const added = new Array<InstalledMod>();
  for (let i = 0; i < depItems.length; i++) {
    const err = installItem(ctx, mr.spec, mr.gameVersion, depItems[i], installed, added, force, budget);
    if (err !== null) {
      return dependencyFailure(added, depItems[i], err);
    }
  }

  const rootErr = installItem(ctx, mr.spec, mr.gameVersion, rootItem, installed, added, force, budget);
  if (rootErr !== null) {
    return errorResponse(rootErr);
  }

  const w = new JsonWriter();
  w.beginObj();
  w.key("root");
  entryJson(w, added[added.length - 1]);
  w.key("installed");
  w.beginArr();
  for (let i = 0; i < added.length; i++) {
    entryJson(w, added[i]);
  }
  w.endArr();
  w.key("skipped");
  w.beginArr();
  for (let i = 0; i < skipped.length; i++) {
    w.beginObj();
    w.key("project_id");
    w.str(skipped[i].projectId);
    w.key("reason");
    w.str(skipped[i].reason);
    w.endObj();
  }
  w.endArr();
  w.endObj();
  return jsonResponse(201, w.toBytes());
}

function dependencyFailure(added: InstalledMod[], failedItem: InstallItem, err: ApiError): HTTPResponse {
  const w = new JsonWriter();
  w.beginObj();
  w.key("code");
  w.str("DEPENDENCY_INSTALL_FAILED");
  w.key("message");
  w.str("a required dependency could not be installed");
  w.key("installed");
  w.beginArr();
  for (let i = 0; i < added.length; i++) {
    entryJson(w, added[i]);
  }
  w.endArr();
  w.key("failed");
  w.beginObj();
  w.key("project_id");
  w.str(failedItem.projectId);
  w.key("version_id");
  w.str(failedItem.versionId);
  w.key("code");
  w.str(err.code);
  w.key("message");
  w.str(err.message);
  w.endObj();
  w.endObj();
  return jsonResponse(502, w.toBytes());
}
