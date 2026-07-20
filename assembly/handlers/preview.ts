// POST /servers/{id}/mods/preview-install — resolve a mod's required dependencies
// without installing anything, so the frontend can confirm the full set and total
// download size. Every version fetched here is cached, warming the follow-up install.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { pathParam, parseBodyObj } from "../http/request";
import { ApiError, errorResponse, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { parseModRequest } from "./common";
import { resolveTargetVersion } from "./resolve";
import { loadInstalled, findByProject } from "../store/installed_repo";
import { resolveRequired, ResolvedDep } from "../core/deps";
import { getProjectSummaries } from "../modrinth/client";
import { ProjectSummary } from "../modrinth/types";
import { sanitizeFileName } from "../core/paths";
import { Budget } from "../core/budget";

function findSummary(summaries: ProjectSummary[] | null, projectId: string): ProjectSummary | null {
  if (summaries === null) {
    return null;
  }
  for (let i = 0; i < summaries.length; i++) {
    if (summaries[i].id == projectId) {
      return summaries[i];
    }
  }
  return null;
}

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
  const mr = parseModRequest(body);
  if (mr === null) {
    return null;
  }

  const version = resolveTargetVersion(mr.projectId, mr.versionId, mr.spec, mr.gameVersion);
  if (version === null) {
    return null;
  }
  const rootFile = version.pickPrimaryFile();
  if (rootFile === null || rootFile.url.length == 0) {
    return errorResponse(new ApiError(422, "UNSUPPORTED_FILE_TYPE", "version has no downloadable file"));
  }
  if (sanitizeFileName(rootFile.filename).length == 0) {
    return errorResponse(new ApiError(422, "UNSUPPORTED_FILE_TYPE", "mod file is not a valid .jar"));
  }

  const installed = loadInstalled(ctx.serverId);
  const alreadyInstalled = findByProject(installed, version.projectId) >= 0;
  const resolved = resolveRequired(version, mr.spec, mr.gameVersion, installed, budget);

  // One bulk lookup for display names/icons of the root and every dependency.
  const ids = new Array<string>();
  ids.push(version.projectId);
  for (let i = 0; i < resolved.deps.length; i++) {
    ids.push(resolved.deps[i].projectId);
  }
  const summaries = getProjectSummaries(ids);

  let totalSize: u64 = rootFile.size;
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
  w.str(version.projectId);
  w.key("version_id");
  w.str(version.id);
  w.key("version_number");
  w.str(version.versionNumber);
  w.key("name");
  const rootSummary = findSummary(summaries, version.projectId);
  w.str(rootSummary !== null && rootSummary.title.length != 0 ? rootSummary.title : version.name);
  w.key("filename");
  w.str(rootFile.filename);
  w.key("size");
  w.uint(rootFile.size);
  w.key("sha1");
  w.str(rootFile.sha1);
  w.key("already_installed");
  w.bool(alreadyInstalled);
  w.endObj();

  w.key("dependencies");
  w.beginArr();
  for (let i = 0; i < resolved.deps.length; i++) {
    const d = resolved.deps[i];
    const s = findSummary(summaries, d.projectId);
    w.beginObj();
    w.key("project_id");
    w.str(d.projectId);
    w.key("version_id");
    w.str(d.versionId);
    w.key("version_number");
    w.str(d.versionNumber);
    w.key("name");
    w.str(s !== null ? s.title : d.projectId);
    w.key("icon_url");
    w.str(s !== null ? s.iconUrl : "");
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
