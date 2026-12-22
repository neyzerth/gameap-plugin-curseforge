// GET /servers/{id}/mods — the recorded mods for this loader's folder,
// reconciled with what is actually on disk: each entry reports whether its
// file is present and whether it is enabled (derived from the filename),
// plus any unmanaged jars found.
//
// Unmanaged files (in mods/ but with no KV record) are adopted when
// CurseForge can identify them by content fingerprint (MurmurHash2 via
// POST /fingerprints/{gameId}, core/fingerprint.ts). Files larger than the
// host's single-read cap stay unmanaged (there is no ranged nodefs
// download); a negative cache (filename+size) keeps an unrecognised file
// from being re-read and re-hashed on every load.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { FileType } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/FileType";
import { ServerCtx } from "./ctx";
import { resolveSpec } from "./resolve";
import { pathParam, queryFirst } from "../http/request";
import { ErrBox, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { InstalledMod, loadInstalled, addOrReplace, findByProject } from "../store/installed_repo";
import { CfLoaderSpec } from "../curseforge/loaders";
import { CfFile, CfMod } from "../curseforge/types";
import { getMod, matchByFingerprint } from "../curseforge/client";
import { hasApiKey } from "../settings";
import { fingerprintOf } from "../core/fingerprint";
import { sha1Hex } from "../core/sha1";
import { readDir, download } from "../host/nodefs";
import { cacheGet, cacheSet } from "../host/cache";
import { Budget, Clock } from "../core/budget";
import { joinPath, DISABLED_SUFFIX } from "../core/paths";

// Only files small enough to be pulled back in one host read are hashed
// (the nodefs download has no ranged variant and the host caps the body).
const MAX_IDENTIFY_SIZE: u64 = 10 << 20;
// Cap the identification work per request so the list stays responsive;
// anything left over is identified on a later load (adopted files drop out).
const MAX_ADOPT_PER_CALL: i32 = 16;
const IDENTIFY_RESERVE_MS: i64 = 2500;
// An unrecognised file is remembered so we do not re-download and re-hash
// it on every load. Keyed by filename+size so a replaced file is re-checked.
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
  file: CfFile;
  constructor(diskName: string, realName: string, enabled: bool, size: u64, sha1: string, file: CfFile) {
    this.diskName = diskName;
    this.realName = realName;
    this.enabled = enabled;
    this.size = size;
    this.sha1 = sha1;
    this.file = file;
  }
}

class IdentifyResult {
  file: CfFile;
  sha1: string;
  constructor(file: CfFile, sha1: string) {
    this.file = file;
    this.sha1 = sha1;
  }
}

function negCacheKey(filename: string, size: u64): string {
  return "cf:idneg:v1:" + size.toString() + ":" + filename;
}

function marker(): Uint8Array {
  const m = new Uint8Array(1);
  m[0] = 1;
  return m;
}

function pickGameVersion(versions: string[]): string {
  // Display metadata only: prefer a numeric-looking version, else the last.
  for (let i = versions.length - 1; i >= 0; i--) {
    const v = versions[i];
    if (v.length > 0) {
      const c = v.charCodeAt(0);
      if (c >= 0x30 && c <= 0x39) {
        return v;
      }
    }
  }
  return versions.length > 0 ? versions[versions.length - 1] : "";
}

export function handleInstalled(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const budget = new Budget();
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }
  const spec = resolveSpec(ctx.game, queryFirst(req, "loader"));
  if (spec === null) {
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

  // Identify and adopt unmanaged jars by content fingerprint. Adopted files
  // are appended to `installed` so they are emitted in the mods array; the
  // rest stay unmanaged. Adoption needs the API key (fingerprint lookup);
  // without one everything simply stays unmanaged.
  const stillUnmanaged = new Array<UnmanagedFile>();
  if (folderExists && hasApiKey()) {
    identifyUnmanaged(ctx, spec, installed, present, sizeByName, managed, folderAbs, budget, stillUnmanaged);
  } else if (folderExists) {
    const names = present.values();
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      if (managed.has(name)) {
        continue;
      }
      const lower = name.toLowerCase();
      const isJar = lower.endsWith(".jar");
      const isZip = lower.endsWith(".zip");
      const isDisabled = lower.endsWith(".jar" + DISABLED_SUFFIX) || lower.endsWith(".zip" + DISABLED_SUFFIX);
      if (!isJar && !isZip && !isDisabled) {
        continue;
      }
      stillUnmanaged.push(new UnmanagedFile(name, isJar || isZip));
    }
  }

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

// For each on-disk jar/zip without a managed record, hash it and look it up
// on CurseForge by fingerprint. Recognised files are adopted (persisted);
// the rest are pushed to `out` as unmanaged. Files too large to read, over
// the per-call cap, or out of time budget are left unmanaged without being
// hashed.
function identifyUnmanaged(
  ctx: ServerCtx,
  spec: CfLoaderSpec,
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
    const isZip = lower.endsWith(".zip");
    const isDisabled = lower.endsWith(".jar" + DISABLED_SUFFIX) || lower.endsWith(".zip" + DISABLED_SUFFIX);
    if (!isJar && !isZip && !isDisabled) {
      continue;
    }
    const enabled = isJar || isZip;
    const realName = isDisabled ? name.substr(0, name.length - DISABLED_SUFFIX.length) : name;

    const found = tryIdentify(ctx, installed, pendingIds, name, sizeByName, folderAbs, budget, identified);
    if (found !== null) {
      const size = sizeByName.has(name) ? sizeByName.get(name) : 0;
      pending.push(new PendingAdopt(name, realName, enabled, size, found.sha1, found.file));
      pendingIds.add(found.file.modId);
      identified++;
    } else {
      out.push(new UnmanagedFile(name, enabled));
    }
  }

  adoptPending(ctx, spec, installed, pending, out);
}

// Read one unmanaged file, fingerprint it and ask CurseForge. Returns null
// to leave the file unmanaged. Transient failures (truncated read, large
// file, no budget) are NOT negative-cached; a definitive no-match IS,
// keyed by filename+size.
function tryIdentify(
  ctx: ServerCtx,
  installed: InstalledMod[],
  pendingIds: Set<string>,
  diskName: string,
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
  const negKey = negCacheKey(diskName, size);
  if (cacheGet(negKey) !== null) {
    return null;
  }
  const game = ctx.game;
  if (game === null) {
    return null;
  }

  const dl = download(ctx.nodeId, joinPath(folderAbs, diskName));
  if (dl === null || dl.error.length != 0 || dl.content === null || <u64>dl.content.length != size) {
    // Transient (host truncated or errored): do not negative-cache.
    return null;
  }
  const bytes = dl.content;
  const fp = fingerprintOf(bytes);
  const match = matchByFingerprint(game.cfGameId, fp);
  if (match === null || match.file === null) {
    cacheSet(negKey, marker(), NEG_TTL_SECONDS);
    return null;
  }
  const file = match.file!;
  if (file.modId.length == 0) {
    return null;
  }
  // Already tracked (under some other filename), or already queued this
  // round — don't duplicate or repoint the existing record at this file.
  if (findByProject(installed, file.modId) >= 0 || pendingIds.has(file.modId)) {
    return null;
  }
  return new IdentifyResult(file, sha1Hex(bytes));
}

function adoptPending(
  ctx: ServerCtx,
  spec: CfLoaderSpec,
  installed: InstalledMod[],
  pending: PendingAdopt[],
  out: UnmanagedFile[]
): void {
  if (pending.length == 0) {
    return;
  }

  const now = Clock.unixSeconds();
  for (let i = 0; i < pending.length; i++) {
    const p = pending[i];
    const f = p.file;
    const mod: CfMod | null = getMod(f.modId);

    const entry = new InstalledMod();
    entry.projectId = f.modId;
    entry.projectType = spec.classId == 5 ? "plugin" : "mod";
    entry.slug = mod !== null ? mod.slug : "";
    entry.name = mod !== null && mod.name.length != 0 ? mod.name : f.displayName;
    entry.iconUrl = mod !== null ? mod.logoThumbnailUrl : "";
    entry.versionId = f.id;
    entry.versionNumber = f.displayName;
    entry.filename = p.realName;
    entry.folder = spec.folder;
    entry.loader = spec.loader;
    entry.gameVersion = pickGameVersion(f.gameVersions);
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
