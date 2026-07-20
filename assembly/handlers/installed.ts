// GET /servers/{id}/mods — the recorded mods for this loader's folder, reconciled
// with what is actually on disk: each entry reports whether its file is present and
// whether it is enabled (derived from the filename), plus any unmanaged jars found.
//
// Jars that have no local record are identified against Modrinth by content hash and,
// when recognised, adopted into the installed list so they show up as normal managed
// mods. This self-heals records lost to out-of-band installs or concurrent writes.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { FileType } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/FileType";
import { ServerCtx } from "./ctx";
import { pathParam, queryFirst } from "../http/request";
import { ErrBox, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { LoaderSpec, resolveLoader } from "../modrinth/loaders";
import { InstalledMod, loadInstalled, addOrReplace, findByProject } from "../store/installed_repo";
import { readDir, download } from "../host/nodefs";
import { cacheGet, cacheSet } from "../host/cache";
import { sha1Hex } from "../core/sha1";
import { getVersionByHash, getProjectSummaries } from "../modrinth/client";
import { ModrinthVersion, ProjectSummary } from "../modrinth/types";
import { Budget, Clock } from "../core/budget";
import { joinPath, DISABLED_SUFFIX } from "../core/paths";

// Only jars small enough to be pulled back in one host read are hashed (the node
// download has no ranged variant and the host caps the body like an HTTP fetch).
const MAX_IDENTIFY_SIZE: u64 = 10 << 20;
// Cap the identification work per request so the list stays responsive; anything
// left over is identified on a later load (adopted files drop out of the set).
const MAX_ADOPT_PER_CALL: i32 = 16;
const IDENTIFY_RESERVE_MS: i64 = 2500;
// A jar Modrinth does not recognise is remembered so we do not re-download and
// re-hash it on every load. Keyed by filename+size so a replaced file is re-checked.
const NEG_TTL_SECONDS: i64 = 6 * 3600;

class UnmanagedFile {
  name: string;
  enabled: bool;
  constructor(name: string, enabled: bool) {
    this.name = name;
    this.enabled = enabled;
  }
}

class PendingAdopt {
  diskName: string;
  realName: string;
  enabled: bool;
  size: u64;
  sha1: string;
  version: ModrinthVersion;
  constructor(diskName: string, realName: string, enabled: bool, size: u64, sha1: string, version: ModrinthVersion) {
    this.diskName = diskName;
    this.realName = realName;
    this.enabled = enabled;
    this.size = size;
    this.sha1 = sha1;
    this.version = version;
  }
}

// A matched jar plus the sha1 computed while matching it, so the caller does not
// re-read the file to record its hash.
class IdentifyResult {
  version: ModrinthVersion;
  sha1: string;
  constructor(version: ModrinthVersion, sha1: string) {
    this.version = version;
    this.sha1 = sha1;
  }
}

function negCacheKey(filename: string, size: u64): string {
  return "mcmod:idneg:v1:" + size.toString() + ":" + filename;
}

function pickGameVersion(versions: string[]): string {
  // Bias toward the newest listed version; order is not guaranteed but the last
  // entry is usually the highest, and this is only display metadata.
  return versions.length > 0 ? versions[versions.length - 1] : "";
}

export function handleInstalled(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const budget = new Budget();
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }
  const spec = resolveLoader(queryFirst(req, "loader"));
  if (spec === null || !spec.supported) {
    ErrBox.set(400, "INVALID_INPUT", "a supported loader is required");
    return null;
  }

  const installed = loadInstalled(ctx.serverId);
  const folderAbs = joinPath(ctx.rootAbs, spec.folder);
  const dir = readDir(ctx.nodeId, folderAbs);

  const present = new Set<string>();
  const sizeByName = new Map<string, u64>();
  let folderExists = false;
  if (dir !== null && dir.error.length == 0) {
    folderExists = true;
    for (let i = 0; i < dir.files.length; i++) {
      const f = dir.files[i];
      if (f.type == FileType.FILE_TYPE_FILE) {
        present.add(f.name);
        sizeByName.set(f.name, f.size);
      }
    }
  }

  // Names owned by KV entries, to separate managed files from unmanaged jars.
  const managed = new Set<string>();
  for (let i = 0; i < installed.length; i++) {
    if (installed[i].folder == spec.folder) {
      managed.add(installed[i].filename);
      managed.add(installed[i].filename + DISABLED_SUFFIX);
    }
  }

  // Identify and adopt unmanaged jars by content hash. Adopted files are appended to
  // `installed` so they are emitted in the mods array; the rest stay unmanaged.
  const stillUnmanaged = new Array<UnmanagedFile>();
  identifyUnmanaged(ctx, spec, installed, present, sizeByName, managed, folderAbs, budget, stillUnmanaged);

  const w = new JsonWriter();
  w.beginObj();
  w.key("folder");
  w.str(spec.folder);
  w.key("folder_exists");
  w.bool(folderExists);

  w.key("mods");
  w.beginArr();
  for (let i = 0; i < installed.length; i++) {
    const m = installed[i];
    if (m.folder != spec.folder) {
      continue;
    }
    const enabledPresent = present.has(m.filename);
    const disabledPresent = present.has(m.filename + DISABLED_SUFFIX);
    const missing = !enabledPresent && !disabledPresent;
    const enabled = enabledPresent ? true : disabledPresent ? false : m.enabled;
    writeMod(w, m, missing, enabled);
  }
  w.endArr();

  w.key("unmanaged");
  w.beginArr();
  for (let i = 0; i < stillUnmanaged.length; i++) {
    const u = stillUnmanaged[i];
    w.beginObj();
    w.key("filename");
    w.str(u.name);
    w.key("enabled");
    w.bool(u.enabled);
    w.endObj();
  }
  w.endArr();

  w.endObj();
  return jsonResponse(200, w.toBytes());
}

// For each on-disk jar without a managed record, hash it and look it up on Modrinth.
// Recognised files are adopted (appended to `installed` and persisted); the rest are
// pushed to `out` as unmanaged. Files too large to read, over the per-call cap, or
// out of time budget are left unmanaged without being hashed.
function identifyUnmanaged(
  ctx: ServerCtx,
  spec: LoaderSpec,
  installed: InstalledMod[],
  present: Set<string>,
  sizeByName: Map<string, u64>,
  managed: Set<string>,
  folderAbs: string,
  budget: Budget,
  out: UnmanagedFile[]
): void {
  const pending = new Array<PendingAdopt>();
  const pendingIds = new Set<string>();
  const names = present.values();
  let identified = 0;

  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (managed.has(name)) {
      continue;
    }
    const lower = name.toLowerCase();
    const isJar = lower.endsWith(".jar");
    const isDisabled = lower.endsWith(".jar" + DISABLED_SUFFIX);
    if (!isJar && !isDisabled) {
      continue;
    }
    const enabled = isJar;
    const realName = isDisabled ? name.substr(0, name.length - DISABLED_SUFFIX.length) : name;

    const found = tryIdentify(ctx, installed, pendingIds, name, realName, sizeByName, folderAbs, budget, identified);
    if (found !== null) {
      const size = sizeByName.has(name) ? sizeByName.get(name) : 0;
      pending.push(new PendingAdopt(name, realName, enabled, size, found.sha1, found.version));
      pendingIds.add(found.version.projectId);
      identified++;
    } else {
      out.push(new UnmanagedFile(name, enabled));
    }
  }

  adoptPending(ctx, spec, installed, pending, out);
}

// Returns the identified Modrinth version plus the file's sha1, or null to leave the
// file unmanaged. Skips (and negatively caches) files that cannot or should not be
// adopted.
function tryIdentify(
  ctx: ServerCtx,
  installed: InstalledMod[],
  pendingIds: Set<string>,
  diskName: string,
  realName: string,
  sizeByName: Map<string, u64>,
  folderAbs: string,
  budget: Budget,
  identified: i32
): IdentifyResult | null {
  if (identified >= MAX_ADOPT_PER_CALL || !budget.allow(IDENTIFY_RESERVE_MS)) {
    return null;
  }
  const size = sizeByName.has(diskName) ? sizeByName.get(diskName) : 0;
  if (size == 0 || size > MAX_IDENTIFY_SIZE) {
    return null;
  }
  const negKey = negCacheKey(realName, size);
  if (cacheGet(negKey) !== null) {
    return null;
  }

  const dl = download(ctx.nodeId, joinPath(folderAbs, diskName));
  if (dl === null || dl.error.length != 0 || <u64>dl.content.length != size) {
    // Transient (host truncated or errored): do not negative-cache, retry next load.
    return null;
  }
  const sha1 = sha1Hex(dl.content);
  const version = getVersionByHash(sha1);
  if (version === null || version.projectId.length == 0) {
    cacheSet(negKey, marker(), NEG_TTL_SECONDS);
    return null;
  }
  // Already tracked (under some other filename), or already queued this round —
  // don't create a duplicate or repoint the existing record at this file.
  if (findByProject(installed, version.projectId) >= 0 || pendingIds.has(version.projectId)) {
    return null;
  }
  return new IdentifyResult(version, sha1);
}

function adoptPending(
  ctx: ServerCtx,
  spec: LoaderSpec,
  installed: InstalledMod[],
  pending: PendingAdopt[],
  out: UnmanagedFile[]
): void {
  if (pending.length == 0) {
    return;
  }

  const ids = new Array<string>();
  const seen = new Set<string>();
  for (let i = 0; i < pending.length; i++) {
    const id = pending[i].version.projectId;
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  const summaries = getProjectSummaries(ids);
  const byId = new Map<string, ProjectSummary>();
  if (summaries !== null) {
    for (let i = 0; i < summaries.length; i++) {
      byId.set(summaries[i].id, summaries[i]);
    }
  }

  const now = Clock.unixSeconds();
  for (let i = 0; i < pending.length; i++) {
    const p = pending[i];
    const v = p.version;
    const sum = byId.has(v.projectId) ? byId.get(v.projectId) : null;

    const entry = new InstalledMod();
    entry.projectId = v.projectId;
    entry.projectType = sum !== null && sum.projectType.length != 0 ? sum.projectType : spec.projectType;
    entry.slug = sum !== null ? sum.slug : "";
    entry.name = sum !== null && sum.title.length != 0 ? sum.title : v.name;
    entry.iconUrl = sum !== null ? sum.iconUrl : "";
    entry.versionId = v.id;
    entry.versionNumber = v.versionNumber;
    entry.filename = p.realName;
    entry.folder = spec.folder;
    entry.loader = spec.loader;
    entry.gameVersion = pickGameVersion(v.gameVersions);
    entry.size = p.size;
    entry.sha1 = p.sha1;
    entry.enabled = p.enabled;
    entry.installedAt = now;
    entry.updatedAt = now;
    entry.installedAsDependency = false;

    if (addOrReplace(ctx.serverId, entry)) {
      installed.push(entry);
    } else {
      out.push(new UnmanagedFile(p.diskName, p.enabled));
    }
  }
}

function marker(): Uint8Array {
  const m = new Uint8Array(1);
  m[0] = 1;
  return m;
}

function writeMod(w: JsonWriter, m: InstalledMod, missing: bool, enabled: bool): void {
  w.beginObj();
  w.key("project_id");
  w.str(m.projectId);
  w.key("project_type");
  w.str(m.projectType);
  w.key("slug");
  w.str(m.slug);
  w.key("name");
  w.str(m.name);
  w.key("icon_url");
  w.str(m.iconUrl);
  w.key("version_id");
  w.str(m.versionId);
  w.key("version_number");
  w.str(m.versionNumber);
  w.key("filename");
  w.str(m.filename);
  w.key("loader");
  w.str(m.loader);
  w.key("game_version");
  w.str(m.gameVersion);
  w.key("size");
  w.uint(m.size);
  w.key("enabled");
  w.bool(enabled);
  w.key("missing");
  w.bool(missing);
  w.key("installed_as_dependency");
  w.bool(m.installedAsDependency);
  w.key("updated_at");
  w.int(m.updatedAt);
  w.endObj();
}
