// Per-server record of installed mods, persisted as a JSON array in the plugin's
// key/value store. Reconciliation with the real filesystem happens in the mods
// handler; this module only owns the codec and storage access.

import { JsonWriter } from "../json/writer";
import { JVal, parseJson, JKind } from "../json/parser";
import { storageGet, storageSet } from "../host/storage";

export function installedKey(serverId: u64): string {
  return "server:" + serverId.toString() + ":installed";
}

export class InstalledMod {
  projectId: string = "";
  projectType: string = "mod";
  slug: string = "";
  name: string = "";
  iconUrl: string = "";
  versionId: string = "";
  versionNumber: string = "";
  filename: string = "";
  folder: string = "mods";
  loader: string = "";
  gameVersion: string = "";
  size: u64 = 0;
  sha1: string = "";
  enabled: bool = true;
  installedAt: i64 = 0;
  updatedAt: i64 = 0;
  installedAsDependency: bool = false;
  dependencyOf: string[] = [];

  writeJson(w: JsonWriter): void {
    w.beginObj();
    w.key("project_id");
    w.str(this.projectId);
    w.key("project_type");
    w.str(this.projectType);
    w.key("slug");
    w.str(this.slug);
    w.key("name");
    w.str(this.name);
    w.key("icon_url");
    w.str(this.iconUrl);
    w.key("version_id");
    w.str(this.versionId);
    w.key("version_number");
    w.str(this.versionNumber);
    w.key("filename");
    w.str(this.filename);
    w.key("folder");
    w.str(this.folder);
    w.key("loader");
    w.str(this.loader);
    w.key("game_version");
    w.str(this.gameVersion);
    w.key("size");
    w.uint(this.size);
    w.key("sha1");
    w.str(this.sha1);
    w.key("enabled");
    w.bool(this.enabled);
    w.key("installed_at");
    w.int(this.installedAt);
    w.key("updated_at");
    w.int(this.updatedAt);
    w.key("installed_as_dependency");
    w.bool(this.installedAsDependency);
    w.key("dependency_of");
    w.beginArr();
    for (let i = 0; i < this.dependencyOf.length; i++) {
      w.str(this.dependencyOf[i]);
    }
    w.endArr();
    w.endObj();
  }

  static fromJson(v: JVal): InstalledMod | null {
    if (!v.isObj()) {
      return null;
    }
    const m = new InstalledMod();
    m.projectId = v.getStr("project_id", "");
    if (m.projectId.length == 0) {
      return null;
    }
    m.projectType = v.getStr("project_type", "mod");
    m.slug = v.getStr("slug", "");
    m.name = v.getStr("name", "");
    m.iconUrl = v.getStr("icon_url", "");
    m.versionId = v.getStr("version_id", "");
    m.versionNumber = v.getStr("version_number", "");
    m.filename = v.getStr("filename", "");
    if (m.filename.length == 0) {
      return null;
    }
    m.folder = v.getStr("folder", "mods");
    m.loader = v.getStr("loader", "");
    m.gameVersion = v.getStr("game_version", "");
    m.size = v.getU64("size", 0);
    m.sha1 = v.getStr("sha1", "");
    m.enabled = v.getBool("enabled", true);
    m.installedAt = <i64>v.getF64("installed_at", 0);
    m.updatedAt = <i64>v.getF64("updated_at", 0);
    m.installedAsDependency = v.getBool("installed_as_dependency", false);
    const deps = v.get("dependency_of");
    if (deps !== null && deps.kind == JKind.Arr) {
      for (let i = 0; i < deps.length(); i++) {
        const d = deps.at(i);
        if (d !== null && d.isStr()) {
          m.dependencyOf.push(d.str);
        }
      }
    }
    return m;
  }
}

export function loadInstalled(serverId: u64): InstalledMod[] {
  const bytes = storageGet(installedKey(serverId));
  const out = new Array<InstalledMod>();
  if (bytes === null || bytes.length == 0) {
    return out;
  }
  const v = parseJson(bytes);
  if (v === null || !v.isArr()) {
    return out;
  }
  for (let i = 0; i < v.length(); i++) {
    const entry = v.at(i);
    if (entry === null) {
      continue;
    }
    const m = InstalledMod.fromJson(entry);
    if (m !== null) {
      out.push(m);
    }
  }
  return out;
}

export function serializeInstalled(mods: InstalledMod[]): Uint8Array {
  const w = new JsonWriter();
  w.beginArr();
  for (let i = 0; i < mods.length; i++) {
    mods[i].writeJson(w);
  }
  w.endArr();
  return w.toBytes();
}

export function saveInstalled(serverId: u64, mods: InstalledMod[]): bool {
  return storageSet(installedKey(serverId), serializeInstalled(mods));
}

export function findByProject(mods: InstalledMod[], projectId: string): i32 {
  for (let i = 0; i < mods.length; i++) {
    if (mods[i].projectId == projectId) {
      return i;
    }
  }
  return -1;
}

// Add or replace a record by projectId, reloading the current list immediately
// before writing so a concurrent install/update does not clobber records added by
// another in-flight request. The host KV has no compare-and-set, so this reduces —
// not eliminates — the write window; it removes the "snapshot taken at handler
// start" overwrite that loses records when several installs run at once.
export function addOrReplace(serverId: u64, entry: InstalledMod): bool {
  const latest = loadInstalled(serverId);
  const out = new Array<InstalledMod>();
  for (let i = 0; i < latest.length; i++) {
    if (latest[i].projectId != entry.projectId) {
      out.push(latest[i]);
    }
  }
  out.push(entry);
  return saveInstalled(serverId, out);
}

// Remove a record by projectId, reloading the current list right before writing so
// the removal does not drop records another request added concurrently.
export function removeByProject(serverId: u64, projectId: string): bool {
  const latest = loadInstalled(serverId);
  const out = new Array<InstalledMod>();
  for (let i = 0; i < latest.length; i++) {
    if (latest[i].projectId != projectId) {
      out.push(latest[i]);
    }
  }
  return saveInstalled(serverId, out);
}
