// POST /servers/{id}/mods/{project}/toggle — enable or disable a mod by renaming
// its file between name.jar and name.jar.disabled. Minecraft loaders only load
// *.jar, so the disabled suffix keeps the file present but inert. Idempotent.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { ServerCtx } from "./ctx";
import { pathParam, parseBodyObj } from "../http/request";
import { ApiError, errorResponse, jsonResponse } from "../http/response";
import { JsonWriter } from "../json/writer";
import { loadInstalled, saveInstalled, findByProject } from "../store/installed_repo";
import { targetPaths, fileExists } from "../core/installer";
import { isValidProjectRef } from "../core/paths";
import { moveFile, remove } from "../host/nodefs";
import { Clock } from "../core/budget";

export function handleToggle(req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  const ctx = ServerCtx.resolve(pathParam(params, "id"), true);
  if (ctx === null) {
    return null;
  }
  const project = pathParam(params, "project");
  if (!isValidProjectRef(project)) {
    return errorResponse(new ApiError(400, "INVALID_INPUT", "invalid project id"));
  }
  const body = parseBodyObj(req);
  if (body === null) {
    return null;
  }
  const desired = body.getBool("enabled", true);

  const installed = loadInstalled(ctx.serverId);
  const idx = findByProject(installed, project);
  if (idx < 0) {
    return errorResponse(new ApiError(404, "NOT_INSTALLED", "mod is not installed"));
  }
  const entry = installed[idx];
  const paths = targetPaths(ctx, entry.folder, entry.filename);

  const enabledExists = fileExists(ctx.nodeId, paths.enabledAbs);
  const disabledExists = fileExists(ctx.nodeId, paths.disabledAbs);

  let changed = false;
  if (desired) {
    if (!enabledExists) {
      if (!disabledExists) {
        return errorResponse(new ApiError(409, "FILE_MISSING", "mod file is missing on disk"));
      }
      const mv = moveFile(ctx.nodeId, paths.disabledAbs, paths.enabledAbs);
      if (mv === null || !mv.success) {
        return errorResponse(new ApiError(502, "NODE_OPERATION_FAILED", "failed to enable the mod"));
      }
      changed = true;
    }
  } else {
    if (!disabledExists) {
      if (!enabledExists) {
        return errorResponse(new ApiError(409, "FILE_MISSING", "mod file is missing on disk"));
      }
      // Remove any stale disabled remnant before renaming onto it.
      if (disabledExists) {
        remove(ctx.nodeId, paths.disabledAbs, false);
      }
      const mv = moveFile(ctx.nodeId, paths.enabledAbs, paths.disabledAbs);
      if (mv === null || !mv.success) {
        return errorResponse(new ApiError(502, "NODE_OPERATION_FAILED", "failed to disable the mod"));
      }
      changed = true;
    }
  }

  if (entry.enabled != desired) {
    entry.enabled = desired;
    entry.updatedAt = Clock.unixSeconds();
    if (!saveInstalled(ctx.serverId, installed)) {
      // Compensate the rename so disk and record stay consistent.
      if (changed) {
        if (desired) {
          moveFile(ctx.nodeId, paths.enabledAbs, paths.disabledAbs);
        } else {
          moveFile(ctx.nodeId, paths.disabledAbs, paths.enabledAbs);
        }
      }
      return errorResponse(new ApiError(500, "STORAGE_WRITE_FAILED", "failed to persist the toggle"));
    }
  }

  const w = new JsonWriter();
  w.beginObj();
  w.key("project_id");
  w.str(entry.projectId);
  w.key("enabled");
  w.bool(entry.enabled);
  w.key("filename");
  w.str(entry.filename);
  w.endObj();
  return jsonResponse(200, w.toBytes());
}
