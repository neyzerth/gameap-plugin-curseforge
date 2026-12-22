// POST /servers/{id}/mods/preview-install — resolve a mod's required
// dependencies without installing anything, so the frontend can confirm the
// full set and total download size. Every file fetched here is cached,
// warming the follow-up install.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { parseModRequest, resolveTargetFile } from "./resolve";
import { pathParam, parseBodyObj } from "../http/request";
import { ApiError, errorResponse, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { loadInstalled, findByProject } from "../store/installed_repo";
import { resolveRequired } from "../core/deps";
import { CfMod } from "../curseforge/types";
import { getMod } from "../curseforge/client";
import { sanitizeFileName } from "../core/paths";
import { Budget } from "../core/budget";

export function handlePreviewInstall(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const budget = new Budget();
  const ctx = ServerCtx.resolve(pathParam(params, "id"), false);
  if (ctx === null) {
    return null;
  }
  const body = parseBodyObj(req);
  if (body === null) {
    return null;
  }
  const mr = parseModRequest(ctx.game, body);
  if (mr === null) {
    return null;
  }

  const file = resolveTargetFile(mr.projectId, mr.versionId, mr.spec, mr.gameVersion);
  if (file === null) {
    return null;
  }
  if (sanitizeFileName(file.fileName).length == 0) {
    return errorResponse(new ApiError(422, "UNSUPPORTED_FILE_TYPE", "mod file is not a valid file for this game"));
  }

  const installed = loadInstalled(ctx.serverId);
  const alreadyInstalled = findByProject(installed, file.modId) >= 0;
  const resolved = resolveRequired(file, mr.spec, mr.gameVersion, installed, budget);

  // Display names/icons for the root and every dependency, one lookup each
  // (CurseForge has no bulk endpoint; getMod is cached).
  const rootMod: CfMod | null = getMod(file.modId);
  const depMods = new Array<CfMod | null>();
  for (let i = 0; i < resolved.deps.length; i++) {
    depMods.push(getMod(resolved.deps[i].projectId));
  }

  let totalSize: u64 = file.fileLength;
  for (let i = 0; i < resolved.deps.length; i++) {
    if (!resolved.deps[i].alreadyInstalled) {
      totalSize += resolved.deps[i].size;
    }
  }

  const w = new JsonWriter();
  w.beginObj();

  w.key("root");
  w.beginObj();
  w.key("project_id");
  w.str(file.modId);
  w.key("version_id");
  w.str(file.id);
  w.key("version_number");
  w.str(file.displayName);
  w.key("name");
  w.str(rootMod !== null && rootMod.name.length != 0 ? rootMod.name : file.displayName);
  w.key("filename");
  w.str(file.fileName);
  w.key("size");
  w.uint(file.fileLength);
  w.key("sha1");
  w.str(file.sha1());
  w.key("already_installed");
  w.bool(alreadyInstalled);
  w.endObj();

  w.key("dependencies");
  w.beginArr();
  for (let i = 0; i < resolved.deps.length; i++) {
    const d = resolved.deps[i];
    const s = depMods[i];
    w.beginObj();
    w.key("project_id");
    w.str(d.projectId);
    w.key("version_id");
    w.str(d.versionId);
    w.key("version_number");
    w.str(d.versionNumber);
    w.key("name");
    w.str(s !== null ? s.name : d.projectId);
    w.key("icon_url");
    w.str(s !== null ? s.logoThumbnailUrl : "");
    w.key("filename");
    w.str(d.filename);
    w.key("size");
    w.uint(d.size);
    w.key("depth");
    w.int(d.depth);
    w.key("required_by");
    w.str(d.requiredBy);
    w.key("already_installed");
    w.bool(d.alreadyInstalled);
    w.endObj();
  }
  w.endArr();

  w.key("total_download_size");
  w.uint(totalSize);

  w.key("warnings");
  w.beginArr();
  for (let i = 0; i < resolved.warnings.length; i++) {
    const wn = resolved.warnings[i];
    w.beginObj();
    w.key("code");
    w.str(wn.code);
    w.key("project_id");
    w.str(wn.projectId);
    w.key("message");
    w.str(wn.message);
    w.endObj();
  }
  w.endArr();

  w.endObj();
  return jsonResponse(200, w.toBytes());
}
