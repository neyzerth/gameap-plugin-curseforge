// GET /servers/{id}/mods — the recorded mods for this loader's folder,
// reconciled with what is actually on disk: each entry reports whether its
// file is present and whether it is enabled (derived from the filename),
// plus any unmanaged jars found.
//
// Unmanaged files (in mods/ but with no KV record) are adopted when
// CurseForge can identify them by content fingerprint (MurmurHash2 via
// POST /fingerprints/{gameId}, core/fingerprint.ts). Large files are read
// window-by-window and fingerprinted in two passes (count, then hash);
// files past MAX_IDENTIFY_SIZE stay unmanaged. A negative cache
// (filename+size) keeps an unrecognised file from being re-read and
// re-hashed on every load.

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
import { Fingerprinter, countFiltered } from "../core/fingerprint";
import { sha1Hex } from "../core/sha1";
import { readDir, downloadWindow } from "../host/nodefs";
import { cacheGet, cacheSet } from "../host/cache";
import { Budget, Clock } from "../core/budget";
import { joinPath, DISABLED_SUFFIX } from "../core/paths";

// Files are read in windows of this size: comfortably under the host's
// inline cap (32M by default), so any file up to MAX_IDENTIFY_SIZE can be
// fingerprinted without a whole-file read.
const WINDOW_SIZE: u64 = 8 << 20;
// Hard ceiling on what adoption will read (two passes). Matches the
// install ceiling (64 MB); past it, stay unmanaged.
const MAX_IDENTIFY_SIZE: u64 = 64 << 20;
// The guest HTTP call is hard-killed at 30s by the host (pkg/plugin
// DefaultTimeout); past it the panel disables the plugin until reload.
// Adoption therefore works against a much smaller budget (see
// handleInstalled): a handful of files per request, the rest next load.
// NOTE: this counts ATTEMPTS (files actually hashed), not adoptions —
// counting only successes let 14 negative-cache misses blow the host
// deadline before the cap ever fired.
const MAX_ADOPT_PER_CALL: i32 = 4;
// Reserve kept after each unit of work: one window download plus the
// fingerprint POST (5s timeout, curseforge/client.ts) can each take
// seconds on a slow node/CurseForge. tryIdentify re-checks this before
// the POST as well, and adoptPending re-checks it before every getMod.
const IDENTIFY_RESERVE_MS: i64 = 6_000;
// Bytes processed before re-checking the budget inside a pass. Hashing is
// pure CPU on this side, so a single 8MB window of count/hash/sha1 must
// not be able to blow the deadline between checks (0.5.1 did: the checks
// sat between windows while countFiltered/update/sha1Hex ran unchecked
// over whole 8MB buffers, on top of a 16-file cap — 0.4.x was fine at
// ≤10MB single reads because the I/O waits dominated the CPU).
const CPU_CHECK_BYTES: i32 = 1 << 20;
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
  // Adoption is the slow part of this handler (window downloads + hashing
  // + a fingerprint POST per file). Cap it well under the host's 30s guest
  // deadline: the budget constructor defaults to 22s, too close when node
  // I/O and CurseForge each take seconds — a timeout disables the whole
  // plugin until reload, API key settings included.
  //
  // 0.5.4 narrows this further (12s -> 9s) and reserves more per unit of
  // work: a single host fetch can still consume the whole 20s API timeout
  // inside the budget window (tryIdentify only re-checked the budget
  // *before* the POST, and adoptPending's getMod calls were unchecked),
  // which is how /mods kept blowing the 30s guest deadline on server 10
  // even with the attempt cap. The reserve now covers the fingerprint
  // POST timeout (5s, see curseforge/client.ts) plus a window download.
  const budget = new Budget(9_000);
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

    // Count every attempt, not just adoptions: hashing is the expensive
    // part, and a run of no-matches must not be able to blow the deadline.
    identified++;
    const found = tryIdentify(ctx, installed, pendingIds, name, sizeByName, folderAbs, budget, identified - 1);
    if (found !== null) {
      const size = sizeByName.has(name) ? sizeByName.get(name) : 0;
      pending.push(new PendingAdopt(name, realName, enabled, size, found.sha1, found.file));
      pendingIds.add(found.file.modId);
    } else {
      out.push(new UnmanagedFile(name, enabled));
    }
  }

  adoptPending(ctx, spec, installed, pending, out, budget);
}

// Read one unmanaged file window-by-window, fingerprint it (two passes:
// count the filtered length, then hash — see core/fingerprint.ts) and ask
// CurseForge. Returns null to leave the file unmanaged. Transient failures
// (truncated read, too large, no budget) are NOT negative-cached; a
// definitive no-match IS, keyed by filename+size.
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

  const path = joinPath(folderAbs, diskName);
  const fpResult = fingerprintFileWindowed(ctx.nodeId, path, size, budget);
  if (fpResult === null) {
    // Transient (host truncated/errored, or no time budget): retry next load.
    return null;
  }
  const fp = fpResult.fingerprint;
  const sha1 = fpResult.sha1;
  // Re-check right before the network call: hashing above can take seconds
  // of pure guest CPU, and the POST itself may take up to its 5s timeout.
  // Spending the reserve inside this call is what let /mods reach the
  // host's 30s deadline while the budget still said "ok" at entry.
  if (!budget.allow(IDENTIFY_RESERVE_MS)) {
    return null;
  }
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
  return new IdentifyResult(file, sha1);
}

class FingerprintResult {
  fingerprint: u32;
  sha1: string;
  constructor(fingerprint: u32, sha1: string) {
    this.fingerprint = fingerprint;
    this.sha1 = sha1;
  }
}

// Two windowed passes over the file: count the filtered length, then hash
// with the seed known (see core/fingerprint.ts for why one pass cannot
// work). Also accumulates the sha1 of the whole file for the KV record.
// Returns null on any host error, short read, or budget exhaustion — the
// caller treats all of these as transient (no negative cache).
//
// The budget is re-checked every CPU_CHECK_BYTES of hashing, not just
// between windows: count/hash/sha1 over an 8MB window is pure guest CPU
// and must not be able to run into the host's 30s deadline unchecked.
// (0.5.1 only checked between windows, with a 16-file cap and a 22s
// budget — one slow node read plus unchecked hashing of several large
// jars blew the deadline, the panel disabled the plugin, and every
// plugin route — settings included — answered errors until reload.)
function fingerprintFileWindowed(nodeId: u64, path: string, size: u64, budget: Budget): FingerprintResult | null {
  // Pass 1: filtered length.
  let filtered: u32 = 0;
  {
    let offset: u64 = 0;
    while (offset < size) {
      if (!budget.allow(IDENTIFY_RESERVE_MS)) {
        return null;
      }
      const win = downloadWindow(nodeId, path, offset, WINDOW_SIZE);
      if (win === null || win.error.length != 0 || win.content === null) {
        return null;
      }
      const got = <u64>win.content.length;
      if (got == 0) {
        return null;
      }
      // Count in CPU_CHECK_BYTES slices so a slow guest re-checks the
      // budget well inside the window.
      const data = win.content!;
      for (let at = 0; at < data.length; at += CPU_CHECK_BYTES) {
        const endAt = at + CPU_CHECK_BYTES < data.length ? at + CPU_CHECK_BYTES : data.length;
        filtered += countFiltered(data.subarray(at, endAt));
        if (!budget.allow(IDENTIFY_RESERVE_MS)) {
          return null;
        }
      }
      offset += got;
    }
  }

  // Pass 2: hash with the seed, plus whole-file sha1.
  const hasher = new Fingerprinter(filtered);
  let shaParts = new Array<Uint8Array>();
  {
    let offset: u64 = 0;
    while (offset < size) {
      if (!budget.allow(IDENTIFY_RESERVE_MS)) {
        return null;
      }
      const win = downloadWindow(nodeId, path, offset, WINDOW_SIZE);
      if (win === null || win.error.length != 0 || win.content === null) {
        return null;
      }
      const got = <u64>win.content.length;
      if (got == 0) {
        return null;
      }
      const data = win.content!;
      for (let at = 0; at < data.length; at += CPU_CHECK_BYTES) {
        const endAt = at + CPU_CHECK_BYTES < data.length ? at + CPU_CHECK_BYTES : data.length;
        hasher.update(data.subarray(at, endAt));
        if (!budget.allow(IDENTIFY_RESERVE_MS)) {
          return null;
        }
      }
      shaParts.push(data);
      offset += got;
    }
  }

  // sha1Hex takes one buffer; join the windows (bounded by MAX_IDENTIFY_SIZE).
  let total: usize = 0;
  for (let i = 0; i < shaParts.length; i++) {
    total += shaParts[i].length;
  }
  if (<u64>total != size) {
    return null;
  }
  const joined = new Uint8Array(total);
  let at: usize = 0;
  for (let i = 0; i < shaParts.length; i++) {
    joined.set(shaParts[i], at);
    at += shaParts[i].length;
  }
  return new FingerprintResult(hasher.finish(), sha1Hex(joined));
}

function adoptPending(
  ctx: ServerCtx,
  spec: CfLoaderSpec,
  installed: InstalledMod[],
  pending: PendingAdopt[],
  out: UnmanagedFile[],
  budget: Budget
): void {
  if (pending.length == 0) {
    return;
  }

  const now = Clock.unixSeconds();
  for (let i = 0; i < pending.length; i++) {
    const p = pending[i];
    const f = p.file;
    // getMod is a host fetch with the full API timeout behind it; never
    // start one without budget left, or this loop alone can blow the
    // guest deadline after identification already succeeded.
    if (!budget.allow(IDENTIFY_RESERVE_MS)) {
      out.push(new UnmanagedFile(p.diskName, p.enabled));
      continue;
    }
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
