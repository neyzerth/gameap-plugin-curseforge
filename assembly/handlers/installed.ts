// GET /servers/{id}/mods — the recorded mods for this loader's folder,
// reconciled with what is actually on disk: each entry reports whether its
// file is present and whether it is enabled (derived from the filename),
// plus any unmanaged jars found.
//
// Unmanaged jars are listed as-is in v1: identifying them against
// CurseForge needs file fingerprints (MurmurHash2 + POST /fingerprints),
// which is Fase 6 work. They still show up so the operator can see them.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { FileType } from "@gameap/proto-as/assembly/proto/gameap/plugin/sdk/nodefs/FileType";
import { ServerCtx } from "./ctx";
import { resolveSpec } from "./resolve";
import { pathParam, queryFirst } from "../http/request";
import { ErrBox, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { InstalledMod, loadInstalled } from "../store/installed_repo";
import { readDir } from "../host/nodefs";
import { joinPath, DISABLED_SUFFIX } from "../core/paths";

class UnmanagedFile {
  name: string;
  enabled: bool;
  constructor(name: string, enabled: bool) {
    this.name = name;
    this.enabled = enabled;
  }
}

export function handleInstalled(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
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
  let folderExists = false;
  if (dir !== null && dir.error.length == 0) {
    folderExists = true;
    for (let i = 0; i < dir.files.length; i++) {
      const f = dir.files[i];
      if (f.type == FileType.FILE_TYPE_FILE) {
        present.add(f.name);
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

  const stillUnmanaged = new Array<UnmanagedFile>();
  if (folderExists) {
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
