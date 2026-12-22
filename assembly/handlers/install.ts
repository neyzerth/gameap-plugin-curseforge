// POST /servers/{id}/mods/install — install a mod, optionally with its
// required dependencies. Dependencies are installed deepest-first, the root
// last. Each successful upload is recorded in KV immediately so a failure
// never leaves an unrecorded file. A mid-chain dependency failure stops the
// chain and reports what was installed.
//
// The client's previewed dependency file ids are honoured when present
// (dependency_version_ids, as file ids here); otherwise the chain is
// resolved server-side, exactly like preview.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { JVal, JKind } from "../json/parser";
import { ServerCtx } from "./ctx";
import { pathParam, parseBodyObj } from "../http/request";
import { ApiError, errorResponse, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { parseModRequest, ModRequest, resolveTargetFile, resolveDownloadUrl } from "./resolve";
import { CfFile, CfMod } from "../curseforge/types";
import { CfLoaderSpec } from "../curseforge/loaders";
import { getMod } from "../curseforge/client";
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

function itemFromFile(f: CfFile, url: string, mod: CfMod | null, asDependency: bool, requiredBy: string): InstallItem {
  const it = new InstallItem();
  it.projectId = f.modId;
  it.versionId = f.id;
  it.versionNumber = f.displayName;
  it.name = mod !== null && mod.name.length != 0 ? mod.name : f.displayName;
  it.url = url;
  it.filename = f.fileName;
  it.size = f.fileLength;
  it.sha1 = f.sha1();
  it.asDependency = asDependency;
  it.requiredBy = requiredBy;
  return it;
}

function itemFromDep(dep: ResolvedDep, rootProjectId: string): InstallItem | null {
  if (dep.url.length == 0) {
    return null;
  }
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

// Install one item: validate name/size, ensure folder, guard collisions,
// download, verify, upload, then record in KV. Returns null on success or an
// ApiError.
function installItem(ctx: ServerCtx, spec: CfLoaderSpec, gameVersion: string, item: InstallItem, installed: InstalledMod[], added: InstalledMod[], force: bool, budget: Budget): ApiError | null {
  const filename = sanitizeFileName(item.filename);
  if (filename.length == 0) {
    return new ApiError(422, "UNSUPPORTED_FILE_TYPE", "mod file is not a valid file for this game");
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
  entry.projectType = spec.classId == 5 ? "plugin" : "mod";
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

// The root mod record (display name, distribution switch, website) — cached,
// one GET. Null when CurseForge cannot provide it.
function rootModRecord(modId: string): CfMod | null {
  return getMod(modId);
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
  const mr: ModRequest | null = parseModRequest(ctx.game, body);
  if (mr === null) {
    return null;
  }
  const force = body.getBool("force", false);
  const withDeps = body.getBool("install_dependencies", false);

  const file = resolveTargetFile(mr.projectId, mr.versionId, mr.spec, mr.gameVersion);
  if (file === null) {
    return null;
  }

  const installed = loadInstalled(ctx.serverId);
  const existingIdx = findByProject(installed, file.modId);
  if (existingIdx >= 0) {
    const status = installed[existingIdx].versionId == file.id ? "already installed" : "installed at a different version; use update";
    return errorResponse(new ApiError(409, "ALREADY_INSTALLED", status));
  }

  const mod = rootModRecord(file.modId);
  const allowDistribution = mod === null ? true : mod.allowModDistribution;
  const websiteUrl = mod === null ? "" : mod.websiteUrl;
  const url = resolveDownloadUrl(file.modId, file, allowDistribution, websiteUrl);
  if (url.length == 0) {
    return null; // ErrBox carries DISTRIBUTION_FORBIDDEN / upstream detail
  }
  const rootItem = itemFromFile(file, url, mod, false, "");

  const depItems = new Array<InstallItem>();
  const skipped = new Array<Skipped>();
  if (withDeps) {
    const clientIds = readVersionIds(body);
    // The client sends bare file ids (what preview resolved). CurseForge
    // files are addressed by (modId, fileId), and only the server knows the
    // resolved graph, so always re-resolve here: preview already warmed the
    // caches, the resolution is identical, and the client's ids only narrow
    // the set when they match it exactly. A stale preview falls back to the
    // full resolved set rather than installing a partial chain.
    const resolved = resolveRequired(file, mr.spec, mr.gameVersion, installed, budget);
    const wanted = new Set<string>();
    for (let i = 0; i < clientIds.length; i++) {
      wanted.add(clientIds[i]);
    }
    let matchedAll = clientIds.length > 0;
    for (let i = 0; i < resolved.deps.length; i++) {
      const d = resolved.deps[i];
      if (d.alreadyInstalled) {
        skipped.push(new Skipped(d.projectId, "already installed"));
        continue;
      }
      if (clientIds.length > 0 && !wanted.has(d.versionId)) {
        continue;
      }
      if (clientIds.length > 0) {
        wanted.delete(d.versionId);
      }
      const it = itemFromDep(d, file.modId);
      if (it !== null) {
        depItems.push(it);
      }
    }
    if (clientIds.length > 0 && wanted.size > 0) {
      matchedAll = false;
    }
    if (!matchedAll) {
      // Client asked for files this resolution did not produce (stale
      // preview): discard the narrowed set and install the full chain.
      depItems.length = 0;
      skipped.length = 0;
      for (let i = 0; i < resolved.deps.length; i++) {
        const d = resolved.deps[i];
        if (d.alreadyInstalled) {
          skipped.push(new Skipped(d.projectId, "already installed"));
          continue;
        }
        const it = itemFromDep(d, file.modId);
        if (it !== null) {
          depItems.push(it);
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
